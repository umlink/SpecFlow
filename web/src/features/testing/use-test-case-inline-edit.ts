import { useCallback, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { testCaseQuery, testingScope } from './queries';
import { syncTestCaseListWrite } from './test-case-list-cache';
import type { TestCase, TestCaseSummary } from './schemas';

export type TestCaseInlineFailure = {
  caseId: string;
  message: string;
  needsRefresh: boolean;
  /** The write may have committed; only an explicit read can settle it. */
  unknown: boolean;
};

export type TestCaseInlineEdit = {
  save: (
    row: TestCaseSummary,
    run: (key: string) => Promise<TestCase>,
  ) => Promise<TestCase | undefined>;
  refresh: (caseId: string) => Promise<void>;
  pendingCaseId: string | null;
  failure: TestCaseInlineFailure | null;
  disabled: boolean;
};

function describeFailure(cause: unknown): {
  message: string;
  needsRefresh: boolean;
  unknown: boolean;
} {
  if (cause instanceof ApiError) {
    if (cause.code === serverErrorCodes.VERSION_CONFLICT)
      return {
        message: '该用例已被他人更新，请回查最新内容后重新提交。',
        needsRefresh: true,
        unknown: false,
      };
    if (cause.code === serverErrorCodes.STATE_CONFLICT)
      return {
        message: '当前状态不允许该操作，请回查后核对。',
        needsRefresh: true,
        unknown: false,
      };
    if (cause.code === serverErrorCodes.PROJECT_ARCHIVED)
      return { message: '项目已归档，无法修改用例。', needsRefresh: true, unknown: false };
    if (cause.status === null || cause.status >= 500)
      return {
        message: '结果未知：请求可能已生效，请回查该用例后再操作。',
        needsRefresh: true,
        unknown: true,
      };
    return { message: cause.message || '保存失败，请重试。', needsRefresh: false, unknown: false };
  }
  return { message: '网络异常，结果未知，请回查该用例。', needsRefresh: true, unknown: true };
}

/**
 * 列表内快捷更新的共享状态机（对齐任务列表）：
 * 串行锁避免重复提交，成功后精确写回缓存，失败区分冲突与结果未知。
 */
export function useTestCaseInlineEdit({
  tenantId,
  projectId,
  canWrite,
}: {
  tenantId: string;
  projectId: string;
  canWrite: boolean;
}): TestCaseInlineEdit {
  const client = useQueryClient();
  const [pendingCaseId, setPendingCaseId] = useState<string | null>(null);
  const [failure, setFailure] = useState<TestCaseInlineFailure | null>(null);
  const lock = useRef<string | null>(null);

  const save = useCallback<TestCaseInlineEdit['save']>(
    async (row, run) => {
      if (!canWrite || lock.current) return;
      lock.current = row.id;
      setPendingCaseId(row.id);
      setFailure(null);
      try {
        await client.cancelQueries({ queryKey: testingScope(tenantId, projectId) });
        const updated = await run(crypto.randomUUID());
        await client.cancelQueries({ queryKey: testingScope(tenantId, projectId) });
        syncTestCaseListWrite(client, tenantId, projectId, updated);
        void client.invalidateQueries({ queryKey: testingScope(tenantId, projectId) });
        return updated;
      } catch (cause) {
        setFailure({ caseId: row.id, ...describeFailure(cause) });
      } finally {
        lock.current = null;
        setPendingCaseId(null);
      }
    },
    [canWrite, client, tenantId, projectId],
  );

  const refresh = useCallback(
    async (caseId: string) => {
      try {
        await client.cancelQueries({ queryKey: testingScope(tenantId, projectId) });
        const fresh = await client.fetchQuery(testCaseQuery(tenantId, projectId, caseId));
        syncTestCaseListWrite(client, tenantId, projectId, fresh);
        setFailure(null);
      } catch {
        setFailure({
          caseId,
          message: '回查失败，请稍后重试。',
          needsRefresh: true,
          unknown: false,
        });
      }
    },
    [client, tenantId, projectId],
  );

  return { save, refresh, pendingCaseId, failure, disabled: !canWrite };
}
