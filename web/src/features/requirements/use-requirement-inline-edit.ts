import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, isAbortError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import {
  cancelRequirement,
  reopenRequirement,
  transitionRequirement,
  updateRequirementFields,
} from './api';
import {
  invalidateRequirementScope,
  requirementScope,
  requirementKeys,
  requirementTaskSummaryQuery,
} from './queries';
import { syncRequirementListWrite } from './requirement-list-cache';
import type {
  RequirementWriteResult,
  RequirementPriority,
  RequirementStatus,
  RequirementSummary,
  RequirementTaskSummary,
} from './schemas';

export type RequirementReopenTarget = 'draft' | 'confirmed' | 'in_progress';
export type RequirementTransitionTarget = Exclude<RequirementStatus, 'cancelled'>;

export type RequirementConfirmRequest =
  | {
      kind: 'complete';
      requirement: RequirementSummary;
      summary?: RequirementTaskSummary;
    }
  | { kind: 'cancel'; requirement: RequirementSummary };

function failureMessage(cause: unknown): string {
  if (!(cause instanceof ApiError) || cause.status === null || cause.status >= 500)
    return '提交结果暂时未知，请刷新列表核对；不会自动重复提交。';
  if (cause.code === serverErrorCodes.VERSION_CONFLICT)
    return '需求已被他人更新，请刷新列表核对后再操作。';
  if (cause.code === serverErrorCodes.STATE_CONFLICT)
    return '当前状态或关联迭代不允许此操作，请刷新列表核对。';
  if (cause.code === serverErrorCodes.REQUIREMENT_NOT_PLANNED)
    return '需求尚未排入迭代，不能进入实现中。';
  if (cause.code === serverErrorCodes.PROJECT_ARCHIVED) return '项目已归档，不能修改需求。';
  return cause.message;
}

/** Writes stay scoped to this tenant/project; late results never update another scope's UI. */
export function useRequirementInlineEdit(tenantId: string, projectId: string, canWrite: boolean) {
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [confirm, setConfirm] = useState<RequirementConfirmRequest | null>(null);
  const lock = useRef(false);
  const live = useRef(true);
  const activeId = useRef<string | null>(null);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  function refreshLists(requirementId: string): void {
    // A completed write must remain completed even if a background read fails.
    void invalidateRequirementScope(client, tenantId, projectId, requirementId).catch(
      () => undefined,
    );
  }

  async function run({
    requirement,
    operation,
    onConfirmationRequired,
  }: {
    requirement: RequirementSummary;
    operation: () => Promise<RequirementWriteResult>;
    onConfirmationRequired?: () => Promise<void>;
  }): Promise<void> {
    if (!canWrite || lock.current || needsRefresh) return;
    activeId.current = requirement.id;
    lock.current = true;
    setPending(true);
    setError(null);
    try {
      await Promise.all([
        client.cancelQueries({ queryKey: requirementScope(tenantId, projectId) }),
        client.cancelQueries({
          queryKey: requirementKeys.detail(tenantId, projectId, requirement.id),
        }),
      ]);
      if (!live.current) return;
      const updated = await operation();
      if (!live.current) {
        refreshLists(updated.id);
        return;
      }
      await Promise.all([
        client.cancelQueries({ queryKey: requirementScope(tenantId, projectId) }),
        client.cancelQueries({
          queryKey: requirementKeys.detail(tenantId, projectId, requirement.id),
        }),
      ]);
      if (!live.current) return;
      syncRequirementListWrite(client, tenantId, projectId, updated);
      setConfirm(null);
      refreshLists(updated.id);
    } catch (cause: unknown) {
      if (!live.current || isAbortError(cause)) return;
      if (
        cause instanceof ApiError &&
        cause.code === serverErrorCodes.CONFIRMATION_REQUIRED &&
        onConfirmationRequired
      ) {
        await onConfirmationRequired();
        return;
      }
      setError(failureMessage(cause));
      setNeedsRefresh(
        cause instanceof ApiError &&
          (cause.code === serverErrorCodes.VERSION_CONFLICT ||
            cause.code === serverErrorCodes.STATE_CONFLICT),
      );
      if (
        cause instanceof ApiError &&
        (cause.status === 401 || cause.status === 403 || cause.status === 404)
      )
        refreshLists(requirement.id);
    } finally {
      lock.current = false;
      if (live.current) setPending(false);
    }
  }

  const disabled = !canWrite || pending || Boolean(confirm) || needsRefresh;

  async function startPriority(
    requirement: RequirementSummary,
    priority: RequirementPriority,
  ): Promise<void> {
    if (disabled || priority === requirement.priority) return;
    await run({
      requirement,
      operation: () =>
        updateRequirementFields(
          tenantId,
          projectId,
          requirement.id,
          { priority },
          requirement.version,
        ),
    });
  }

  async function startAssignee(
    requirement: RequirementSummary,
    assigneeId: string | null,
  ): Promise<void> {
    if (disabled || (requirement.assignee?.id ?? null) === assigneeId) return;
    await run({
      requirement,
      operation: () =>
        updateRequirementFields(
          tenantId,
          projectId,
          requirement.id,
          { assigneeId },
          requirement.version,
        ),
    });
  }

  async function startStatus(
    requirement: RequirementSummary,
    target: RequirementTransitionTarget,
  ): Promise<void> {
    if (disabled || requirement.status === target) return;
    if (requirement.status === 'done' || requirement.status === 'cancelled') return;
    if (target === 'in_progress' && !requirement.iterationId) return;
    await run({
      requirement,
      operation: () =>
        transitionRequirement(tenantId, projectId, requirement.id, target, requirement.version, {
          idempotencyKey: crypto.randomUUID(),
        }),
      onConfirmationRequired:
        target === 'done'
          ? async () => {
              const summary = await client
                .fetchQuery(requirementTaskSummaryQuery(tenantId, projectId, requirement.id))
                .catch(() => undefined);
              if (live.current) setConfirm({ kind: 'complete', requirement, summary });
            }
          : undefined,
    });
  }

  async function startReopen(
    requirement: RequirementSummary,
    target: RequirementReopenTarget,
  ): Promise<void> {
    if (disabled) return;
    await run({
      requirement,
      operation: () =>
        reopenRequirement(
          tenantId,
          projectId,
          requirement.id,
          target,
          requirement.version,
          crypto.randomUUID(),
        ),
    });
  }

  function startCancel(requirement: RequirementSummary): void {
    if (disabled) return;
    activeId.current = requirement.id;
    setError(null);
    setConfirm({ kind: 'cancel', requirement });
  }

  async function confirmComplete(): Promise<void> {
    if (!confirm || confirm.kind !== 'complete' || pending || !canWrite) return;
    const { requirement } = confirm;
    await run({
      requirement,
      operation: () =>
        transitionRequirement(tenantId, projectId, requirement.id, 'done', requirement.version, {
          confirmCompletion: true,
          idempotencyKey: crypto.randomUUID(),
        }),
    });
  }

  async function confirmCancel(): Promise<void> {
    if (!confirm || confirm.kind !== 'cancel' || pending || !canWrite) return;
    const { requirement } = confirm;
    await run({
      requirement,
      operation: () =>
        cancelRequirement(
          tenantId,
          projectId,
          requirement.id,
          requirement.version,
          crypto.randomUUID(),
        ),
    });
  }

  function closeConfirm(): void {
    if (lock.current) return;
    setConfirm(null);
  }

  async function refresh(): Promise<void> {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    try {
      await invalidateRequirementScope(client, tenantId, projectId, activeId.current ?? '');
      if (!live.current) return;
      setError(null);
      setNeedsRefresh(false);
    } catch {
      if (live.current) setError('刷新未完成，请确认项目访问资格或稍后重试。');
    } finally {
      lock.current = false;
      if (live.current) setPending(false);
    }
  }

  function dismissError(): void {
    // Conflict/state errors require a fresh read; never let the dialog hide the only recovery path.
    if (needsRefresh) return;
    setError(null);
  }

  return {
    pending,
    error,
    needsRefresh,
    confirm,
    disabled,
    startPriority,
    startAssignee,
    startStatus,
    startReopen,
    startCancel,
    confirmComplete,
    confirmCancel,
    closeConfirm,
    refresh,
    dismissError,
  };
}

export type RequirementInlineEdit = ReturnType<typeof useRequirementInlineEdit>;
