import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/client';
import { testCaseSchema, testCaseSummarySchema } from './schemas';
import { testCaseQuery, testingScope } from './queries';
import { syncTestCaseListWrite, syncTestCaseWrite } from './test-case-list-cache';

const id = '01900000-0000-7000-8000-000000000001';
const person = { id, displayName: '维护者' };
const row = testCaseSchema.parse({
  id,
  projectId: id,
  requirementId: id,
  code: 'C-1',
  title: '提交表单',
  priority: 'P1',
  method: 'manual',
  state: 'active',
  executionStatus: 'passed',
  smokeStatus: 'pending',
  version: 2,
  businessModule: null,
  assignee: person,
  createdBy: person,
  updatedBy: person,
  createdAt: '2026-12-04T00:00:00Z',
  updatedAt: '2026-12-04T00:00:00Z',
  preconditionMd: null,
  basisText: null,
  smokeNote: null,
  steps: [],
  sourceRefs: [],
});
const detailKey = testCaseQuery(id, id, id).queryKey;
const listKey = [...testingScope(id, id), 'cases', {}];
const list = {
  items: [testCaseSummarySchema.parse(row)],
  total: 1,
  pageInfo: { nextCursor: null, hasMore: false },
};

describe('authoritative test case write synchronization', () => {
  it('keeps newer ordinary and infinite pages and details on an old replay', () => {
    const client = new QueryClient();
    client.setQueryData(detailKey, row);
    client.setQueryData(listKey, list);
    const infiniteKey = [...testingScope(id, id), 'cases-infinite', {}];
    const infinite = { pages: [list], pageParams: [null] };
    client.setQueryData(infiniteKey, infinite);
    syncTestCaseListWrite(client, id, id, { ...row, version: 1, title: '旧内容' });
    expect(client.getQueryData(detailKey)).toEqual(row);
    expect(client.getQueryData(listKey)).toEqual(list);
    expect(client.getQueryData(infiniteKey)).toEqual(infinite);
    client.clear();
  });

  it('does not seed a missing detail or restore a denied cache', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    syncTestCaseListWrite(client, id, id, row);
    expect(client.getQueryData(detailKey)).toBeUndefined();
    client.setQueryData(detailKey, row);
    await expect(
      client.fetchQuery({
        queryKey: detailKey,
        queryFn: () => {
          throw new ApiError(403, 1003, '无权访问');
        },
        staleTime: 0,
      }),
    ).rejects.toBeInstanceOf(ApiError);
    syncTestCaseListWrite(client, id, id, { ...row, version: 3, title: '不能恢复' });
    expect(client.getQueryData(detailKey)).toEqual(row);
    expect(client.getQueryState(detailKey)?.status).toBe('error');
    client.clear();
  });

  it('finishes while background reads are stalled and discards stale audit fields', async () => {
    const client = new QueryClient();
    client.setQueryData(detailKey, {
      ...row,
      latestExecution: {
        at: '2026-12-04T00:00:00Z',
        summaryMd: '旧证据',
      },
    });
    vi.spyOn(client, 'invalidateQueries').mockImplementation(() => new Promise(() => {}));
    await syncTestCaseWrite(client, id, id, { ...row, version: 3 });
    expect(client.getQueryData(detailKey)).toEqual({ ...row, version: 3 });
    client.clear();
  });
});
