import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import { isReadAccessFailure } from '@/lib/api/client';
import { testCaseQuery, testingScope } from './queries';
import type { TestCase, TestCaseList, TestCaseSummary } from './schemas';

const scopeOf = (tenantId: string, projectId: string) =>
  ['tenant', tenantId, 'project', projectId, 'testing'] as const;

/** 只同步列表摘要字段，避免把详情正文写进列表缓存。 */
function patchSummary(row: TestCaseSummary, updated: TestCase): TestCaseSummary {
  return {
    ...row,
    businessModule: updated.businessModule,
    assignee: updated.assignee,
    title: updated.title,
    priority: updated.priority,
    method: updated.method,
    state: updated.state,
    executionStatus: updated.executionStatus,
    smokeStatus: updated.smokeStatus,
    version: updated.version,
    updatedAt: updated.updatedAt,
  };
}

function patchList(list: TestCaseList, updated: TestCase): TestCaseList {
  let changed = false;
  const items = list.items.map((row) => {
    if (row.id !== updated.id || row.version > updated.version) return row;
    changed = true;
    return patchSummary(row, updated);
  });
  return changed ? { ...list, items } : list;
}

/**
 * 把服务端返回的用例写回所有已加载分页与详情缓存。
 * 与任务列表 `syncTaskListWrite` 同一思路：先精确写回，再让调用方失效查询。
 */
export function syncTestCaseListWrite(
  client: QueryClient,
  tenantId: string,
  projectId: string,
  updated: TestCase,
): void {
  const scope = scopeOf(tenantId, projectId);
  client.setQueriesData<InfiniteData<TestCaseList, string | null>>(
    {
      queryKey: [...scope, 'cases-infinite'],
      predicate: (query) => !isReadAccessFailure(query.state.error),
    },
    (old) => {
      if (!old) return old;
      let changed = false;
      const pages = old.pages.map((page) => {
        const next = patchList(page, updated);
        if (next !== page) changed = true;
        return next;
      });
      return changed ? { ...old, pages } : old;
    },
  );
  client.setQueriesData<TestCaseList>(
    {
      queryKey: [...scope, 'cases'],
      predicate: (query) => !isReadAccessFailure(query.state.error),
    },
    (old) => (old ? patchList(old, updated) : old),
  );
  const detailKey = testCaseQuery(tenantId, projectId, updated.id).queryKey;
  if (!isReadAccessFailure(client.getQueryState(detailKey)?.error)) {
    client.setQueryData<TestCase>(detailKey, (old) =>
      old && old.version <= updated.version ? updated : old,
    );
  }
}

/** Apply the authoritative write, then reconcile filtered pages and restricted audit fields. */
export async function syncTestCaseWrite(
  client: QueryClient,
  tenantId: string,
  projectId: string,
  updated: TestCase,
): Promise<void> {
  const scope = testingScope(tenantId, projectId);
  await client.cancelQueries({ queryKey: scope });
  syncTestCaseListWrite(client, tenantId, projectId, updated);
  void client.invalidateQueries({
    queryKey: scope,
    predicate: (query) => {
      if (query.queryKey[5] === 'case') return query.queryKey[6] === updated.id;
      if (query.queryKey[5] === 'content-changes')
        return query.queryKey[6] === updated.requirementId;
      return true;
    },
  });
}
