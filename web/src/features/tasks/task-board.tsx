import { useEffect, useRef, useState } from 'react';
import type { FeedbackType } from '@/components/common/error-dialog';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyHeader, EmptyDescription, EmptyTitle } from '@/components/ui/empty';
import { projectQuery, taskStatusLabels } from '@/features/projects';
import { ApiError, isAbortError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { cancelTaskReads, invalidateTaskScope, taskListQuery } from './queries';
import { syncTaskListWrite } from './task-list-cache';
import { taskSummarySchema } from './schemas';
import type { TaskSummary } from './schemas';
import { getTask, completeTask, transitionTask, cancelTask, reopenTask } from './api';
import type { TaskFilters } from './api';
import { boardStatuses, canActOnTask } from './board-policy';
import type { BoardAction } from './board-policy';
import { BoardColumn } from './task-board-column';
import type { PendingMove } from './task-board-column';
import { TaskBoardActionDialog } from './task-board-action-dialog';
import type { BoardRequest } from './task-board-action-dialog';
function boardFailure(cause: unknown): string {
  if (!(cause instanceof ApiError) || cause.status === null || cause.status >= 500)
    return '提交结果暂时未知，请先回查任务状态；不会自动重复提交。';
  if (cause.code === serverErrorCodes.VERSION_CONFLICT)
    return '任务已被他人更新，已恢复服务端状态；输入已保留，请加载最新任务并核对后重试。';
  if (cause.code === serverErrorCodes.STATE_CONFLICT)
    return '当前状态或关联需求不允许此操作；请核对任务及需求的迭代归属。';
  if (cause.code === serverErrorCodes.PROJECT_ARCHIVED) return '项目已归档，不能修改任务。';
  return cause.message;
}
function performRequest(
  tenantId: string,
  projectId: string,
  current: BoardRequest,
  reason?: string,
) {
  const args = [tenantId, projectId, current.task.id] as const;
  if (current.action === 'cancel') return cancelTask(...args, current.task.version, current.key);
  if (current.action === 'reopen') return reopenTask(...args, current.task.version, current.key);
  if (current.action === 'done') return completeTask(...args, current.task.version, current.key);
  return transitionTask(...args, current.action, current.task.version, {
    blockedReason: reason,
    idempotencyKey: current.key,
  });
}
export function TaskBoard({
  tenantId,
  projectId,
  filters,
  iterationNames,
  iterationStates,
  selectedTaskId,
  onSelectTask,
  onShowList,
}: {
  tenantId: string;
  projectId: string;
  filters: TaskFilters;
  iterationNames: Map<string, string>;
  iterationStates: Map<string, string>;
  selectedTaskId: string | null;
  onSelectTask: (id: string | null) => void;
  onShowList: () => void;
}) {
  const client = useQueryClient();
  const project = useQuery(projectQuery(tenantId, projectId));
  const [active, setActive] = useState<TaskSummary | null>(null);
  const [request, setRequest] = useState<BoardRequest | null>(null);
  const [move, setMove] = useState<PendingMove | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedbackType, setFeedbackType] = useState<FeedbackType>('error');
  const [unknown, setUnknown] = useState(false);
  const live = useRef(true);
  const lock = useRef(false);
  const lookup = useRef<AbortController | null>(null);
  const boardElement = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const positions = useRef<{ element: HTMLElement; top: number }[]>([]);
  useEffect(() => {
    if (selectedTaskId || !positions.current.length) return;
    const saved = positions.current;
    positions.current = [];
    const frame = requestAnimationFrame(() => {
      for (const entry of saved) if (entry.element.isConnected) entry.element.scrollTop = entry.top;
      if (returnFocus.current?.isConnected) returnFocus.current.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedTaskId]);
  function openDetail(id: string) {
    returnFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    positions.current = [
      ...(boardElement.current?.querySelectorAll<HTMLElement>('[data-board-scroll]') ?? []),
    ].map((element) => ({ element, top: element.scrollTop }));
    onSelectTask(id);
  }
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      lookup.current?.abort();
    };
  }, []);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));
  const readonly = !project.data || project.data.status === 'archived' || project.isError;
  const busy = Boolean(move) || unknown;
  function start(task: TaskSummary, action: BoardAction) {
    if (readonly || lock.current || unknown) return;
    if (!canActOnTask(task.status, action)) return;
    const next = { task, action, key: crypto.randomUUID() };
    setRequest(next);
    setError(null);
    if (action !== 'blocked' && action !== 'cancel' && action !== 'reopen') void save(next);
  }
  async function save(current: BoardRequest, reason?: string) {
    if (lock.current || readonly || !canActOnTask(current.task.status, current.action)) return;
    lock.current = true;
    setError(null);
    setMove({ task: current.task, to: current.action });
    try {
      const updated = await performRequest(tenantId, projectId, current, reason);
      await cancelTaskReads(client, tenantId, projectId, updated.id);
      const target = boardStatuses.find(
        (status) => status === current.action && status === updated.status,
      );
      const targetKey =
        target && (!filters.status || filters.status === target)
          ? taskListQuery(tenantId, projectId, { ...filters, status: target }, 30, 'board').queryKey
          : undefined;
      const detailIsCurrent = syncTaskListWrite(
        client,
        tenantId,
        projectId,
        updated,
        target ? current.task : undefined,
      );
      const refresh = invalidateTaskScope(client, tenantId, projectId, updated.id, {
        detailIsCurrent,
        preserveBoardWindow: Boolean(target),
      });
      // When the destination is still loading, leave the card in place until its first page arrives.
      if (targetKey && !client.getQueryData(targetKey)) await refresh.catch(() => undefined);
      else void refresh.catch(() => undefined);
      if (!live.current) return;
      setRequest(null);
      setUnknown(false);
    } catch (cause: unknown) {
      if (!live.current || isAbortError(cause)) return;
      const unresolved =
        !(cause instanceof ApiError) || cause.status === null || cause.status >= 500;
      setMove(null);
      setUnknown(unresolved);
      setFeedbackType(unresolved ? 'warning' : 'error');
      setError(boardFailure(cause));
      if (!unresolved)
        void invalidateTaskScope(client, tenantId, projectId, current.task.id).catch(
          () => undefined,
        );
    } finally {
      lock.current = false;
      if (live.current) setMove(null);
    }
  }
  async function refreshRequest() {
    if (!request) return;
    const controller = new AbortController();
    lookup.current = controller;
    try {
      const latest = await getTask(tenantId, projectId, request.task.id, controller.signal);
      if (!live.current) return;
      await invalidateTaskScope(client, tenantId, projectId, latest.id);
      if (!live.current) return;
      if (unknown) {
        setRequest(null);
        setUnknown(false);
        setError(null);
      } else {
        setRequest({ ...request, task: latest, key: crypto.randomUUID() });
        setFeedbackType('info');
        setError('已加载最新任务；请核对当前状态和保留的输入，再明确提交。');
      }
    } catch (cause: unknown) {
      if (live.current && !isAbortError(cause)) {
        setFeedbackType('error');
        setError('回查未完成，请重新确认项目访问权限或稍后重试。');
      }
    }
  }
  if (filters.status === 'cancelled')
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>已取消任务在列表中查看</EmptyTitle>
          <EmptyDescription>看板固定四列，取消任务保留历史。</EmptyDescription>
        </EmptyHeader>
        <Button type="button" variant="secondary" onClick={onShowList}>
          切换到列表
        </Button>
      </Empty>
    );
  const visible = boardStatuses.filter((s) => !filters.status || filters.status === s);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
      <DndContext
        sensors={sensors}
        collisionDetection={pointerWithin}
        onDragStart={({ active: drag }) => {
          const parsed = taskSummarySchema.safeParse(drag.data.current?.task);
          if (parsed.success) setActive(parsed.data);
        }}
        onDragCancel={() => setActive(null)}
        onDragEnd={({ over }) => {
          const target = boardStatuses.find((s) => s === over?.id);
          if (active && target) start(active, target);
          setActive(null);
        }}
        accessibility={{
          screenReaderInstructions: {
            draggable: '拖动手柄可移动任务；也可用任务操作菜单选择目标状态。',
          },
          announcements: {
            onDragStart: () => '已拿起任务。',
            onDragOver: ({ over }) =>
              over
                ? `当前目标：${taskStatusLabels[String(over.id)] ?? '任务列'}。`
                : '未选择目标列。',
            onDragEnd: () => '拖动结束，状态以服务端保存结果为准。',
            onDragCancel: () => '已取消拖动。',
          },
        }}
      >
        <ScrollArea
          ref={boardElement}
          className="flex-1"
          orientation="horizontal"
          contentClassName="h-full"
          aria-label="任务看板"
        >
          <div
            className="grid h-full min-h-0 gap-4 p-1"
            style={{ gridTemplateColumns: `repeat(${visible.length}, minmax(280px, 1fr))` }}
          >
            {visible.map((status) => (
              <BoardColumn
                key={status}
                tenantId={tenantId}
                projectId={projectId}
                filters={filters}
                status={status}
                iterationNames={iterationNames}
                disabled={readonly || busy}
                move={move}
                onOpen={openDetail}
                onAction={start}
              />
            ))}
          </div>
        </ScrollArea>
        <DragOverlay dropAnimation={null}>
          {active && (
            <Card size="sm" className="w-64">
              <CardHeader>
                <CardTitle>
                  {active.code} · {active.title}
                </CardTitle>
              </CardHeader>
            </Card>
          )}
        </DragOverlay>
      </DndContext>
      {request &&
        (error ||
          request.action === 'blocked' ||
          request.action === 'cancel' ||
          request.action === 'reopen') && (
          <TaskBoardActionDialog
            request={request}
            tenantId={tenantId}
            projectId={projectId}
            iterationNames={iterationNames}
            iterationStates={iterationStates}
            pending={Boolean(move)}
            error={error}
            unknown={unknown}
            feedbackType={feedbackType}
            allowDeferUnknown={false}
            onSubmit={(reason) => {
              if (canActOnTask(request.task.status, request.action)) void save(request, reason);
            }}
            onClose={() => {
              if (unknown) return;
              setRequest(null);
              setError(null);
            }}
            onRefresh={refreshRequest}
          />
        )}
    </div>
  );
}
