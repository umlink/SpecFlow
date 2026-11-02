import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, isAbortError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { taskStatusLabels } from '@/features/projects';
import { canActOnTask, type BoardAction } from './board-policy';
import {
  cancelTask,
  completeTask,
  getTask,
  reopenTask,
  transitionTask,
  updateTaskFields,
} from './api';
import { invalidateTaskScope, taskScope } from './queries';
import { syncTaskListWrite } from './task-list-cache';
import type { TaskPriority, TaskSummary } from './schemas';

export type InlineRequest =
  | { kind: 'status'; task: TaskSummary; action: BoardAction; key: string }
  | { kind: 'priority'; task: TaskSummary; priority: TaskPriority; key: string };

function perform(tenantId: string, projectId: string, request: InlineRequest, reason?: string) {
  const args = [tenantId, projectId, request.task.id] as const;
  if (request.kind === 'priority')
    return updateTaskFields(...args, { priority: request.priority }, request.task.version);
  if (request.action === 'cancel') return cancelTask(...args, request.task.version, request.key);
  if (request.action === 'reopen') return reopenTask(...args, request.task.version, request.key);
  if (request.action === 'done') return completeTask(...args, request.task.version, request.key);
  return transitionTask(...args, request.action, request.task.version, {
    blockedReason: reason,
    idempotencyKey: request.key,
  });
}

function failureMessage(cause: unknown): string {
  if (!(cause instanceof ApiError) || cause.status === null || cause.status >= 500)
    return '提交结果暂时未知，请先回查任务状态；不会自动重复提交。';
  if (cause.code === serverErrorCodes.VERSION_CONFLICT)
    return '任务已被他人更新，选项和输入已保留；请加载最新任务核对后再提交。';
  if (cause.code === serverErrorCodes.STATE_CONFLICT)
    return '当前状态或关联需求不允许此操作，请核对需求与迭代归属。';
  if (cause.code === serverErrorCodes.PROJECT_ARCHIVED) return '项目已归档，不能修改任务。';
  return cause.message;
}

/** The owner is keyed by tenant/project, so late writes never update another scope's UI. */
export function useTaskInlineEdit(tenantId: string, projectId: string, canWrite: boolean) {
  const client = useQueryClient();
  const [request, setRequest] = useState<InlineRequest | null>(null);
  const [pending, setPending] = useState(false);
  const [reading, setReading] = useState(false);
  const [showDialog, setShowDialog] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const lock = useRef(false);
  const live = useRef(true);
  const lookup = useRef<AbortController | null>(null);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      lookup.current?.abort();
    };
  }, []);

  function refreshLists(taskId: string): void {
    // A completed write must remain completed even if a background read fails.
    void invalidateTaskScope(client, tenantId, projectId, taskId).catch(() => undefined);
  }

  async function save(current: InlineRequest, reason?: string): Promise<void> {
    if (!canWrite || lock.current || unknown || needsRefresh) return;
    if (current.kind === 'status' && !canActOnTask(current.task.status, current.action)) return;
    lock.current = true;
    setPending(true);
    setError(null);
    try {
      await client.cancelQueries({ queryKey: taskScope(tenantId, projectId) });
      if (!live.current) return;
      const updated = await perform(tenantId, projectId, current, reason);
      if (!live.current) {
        refreshLists(updated.id);
        return;
      }
      await client.cancelQueries({ queryKey: taskScope(tenantId, projectId) });
      if (!live.current) return;
      syncTaskListWrite(client, tenantId, projectId, updated);
      setRequest(null);
      setShowDialog(false);
      setNotice(
        current.kind === 'priority'
          ? `${updated.code} 优先级已更新为 ${updated.priority}。`
          : `${updated.code} 已更新为${taskStatusLabels[updated.status]}。`,
      );
      refreshLists(updated.id);
    } catch (cause: unknown) {
      if (!live.current || isAbortError(cause)) return;
      setUnknown(!(cause instanceof ApiError) || cause.status === null || cause.status >= 500);
      setNeedsRefresh(
        cause instanceof ApiError &&
          (cause.code === serverErrorCodes.VERSION_CONFLICT ||
            cause.code === serverErrorCodes.STATE_CONFLICT),
      );
      setError(failureMessage(cause));
      setShowDialog(true);
      if (
        cause instanceof ApiError &&
        (cause.status === 401 || cause.status === 403 || cause.status === 404)
      )
        refreshLists(current.task.id);
    } finally {
      lock.current = false;
      if (live.current) setPending(false);
    }
  }

  function start(next: InlineRequest): void {
    if (!canWrite || lock.current || request || unknown || reading) return;
    if (next.kind === 'status' && !canActOnTask(next.task.status, next.action)) return;
    if (next.kind === 'priority' && next.priority === next.task.priority) return;
    setRequest(next);
    setError(null);
    setNotice(null);
    setNeedsRefresh(false);
    if (next.kind === 'status' && ['blocked', 'cancel', 'reopen'].includes(next.action))
      setShowDialog(true);
    else void save(next);
  }

  async function refresh(): Promise<void> {
    if (!request || lock.current || reading) return;
    setReading(true);
    const controller = new AbortController();
    lookup.current = controller;
    try {
      const latest = await getTask(tenantId, projectId, request.task.id, controller.signal);
      if (!live.current) return;
      await client.cancelQueries({ queryKey: taskScope(tenantId, projectId) });
      if (!live.current) return;
      syncTaskListWrite(client, tenantId, projectId, latest);
      refreshLists(latest.id);
      setNeedsRefresh(false);
      if (unknown) {
        setUnknown(false);
        setRequest(null);
        setShowDialog(false);
        setError(null);
        setNotice(
          `已回查 ${latest.code}：${taskStatusLabels[latest.status]}，优先级 ${latest.priority}；请核对后再操作。`,
        );
      } else {
        setRequest({ ...request, task: latest, key: crypto.randomUUID() });
        setError('已加载最新任务，请核对当前值和保留的输入，再明确提交。');
      }
    } catch (cause: unknown) {
      if (live.current && !isAbortError(cause))
        setError('回查未完成，请确认项目访问资格或稍后重试。');
    } finally {
      if (live.current) setReading(false);
    }
  }

  function close(): void {
    if (lock.current || reading) return;
    setShowDialog(false);
    if (!unknown) {
      setRequest(null);
      setError(null);
      setNeedsRefresh(false);
    }
  }

  return {
    request,
    pending,
    reading,
    showDialog,
    unknown,
    needsRefresh,
    error,
    notice,
    disabled: !canWrite || Boolean(request) || reading,
    startStatus: (task: TaskSummary, action: BoardAction) =>
      start({ kind: 'status', task, action, key: crypto.randomUUID() }),
    startPriority: (task: TaskSummary, priority: TaskPriority) =>
      start({ kind: 'priority', task, priority, key: crypto.randomUUID() }),
    submit: (reason?: string) => {
      if (request) void save(request, reason);
    },
    refresh,
    close,
    reopenDialog: () => setShowDialog(true),
  };
}

export type TaskInlineEdit = ReturnType<typeof useTaskInlineEdit>;
