import { describe, expect, it } from 'vitest';
import { QueryClient, type InfiniteData } from '@tanstack/react-query';
import { syncTaskListWrite } from './task-list-cache';
import { taskKeys, taskListQuery } from './queries';
import { projectA, taskDetailFixture, taskSummary, tenantA } from './task-fixtures.test-support';
import type { TaskList } from './schemas';

function pages(): InfiniteData<TaskList, string | null> {
  return {
    pages: [
      { items: [taskSummary()], total: 31, pageInfo: { nextCursor: 'next', hasMore: true } },
      {
        items: [taskSummary({ id: '00000000-0000-4000-8000-000000000081', title: '第二页任务' })],
        total: 31,
        pageInfo: { nextCursor: null, hasMore: false },
      },
    ],
    pageParams: [null, 'next'],
  };
}

describe('confirmed task list cache synchronization', () => {
  it('merges minimal writes, preserves newer detail, and never creates an incomplete detail', () => {
    const client = new QueryClient();
    const original = taskDetailFixture();
    const key = taskKeys.detail(tenantA, projectA, original.id);
    const patch = {
      id: original.id,
      version: original.version + 1,
      updatedAt: original.updatedAt,
      priority: 'P0' as const,
    };
    syncTaskListWrite(client, tenantA, projectA, patch);
    expect(client.getQueryData(key)).toBeUndefined();
    client.setQueryData(key, original);
    syncTaskListWrite(client, tenantA, projectA, patch);
    expect(client.getQueryData(key)).toEqual({ ...original, ...patch });
    syncTaskListWrite(client, tenantA, projectA, {
      ...patch,
      version: original.version,
      priority: 'P3',
    });
    expect(client.getQueryData(key)).toEqual({ ...original, ...patch });
    client.clear();
  });
  it('requires a detail refresh when a partial result skips cached versions', () => {
    const client = new QueryClient();
    const original = taskDetailFixture();
    const key = taskKeys.detail(tenantA, projectA, original.id);
    client.setQueryData(key, original);
    expect(
      syncTaskListWrite(client, tenantA, projectA, {
        id: original.id,
        version: 3,
        updatedAt: original.updatedAt,
        priority: 'P0',
      }),
    ).toBe(false);
    expect(client.getQueryData(key)).toEqual(original);
    client.clear();
  });
  it('updates loaded rows, removes mismatched filtered rows, and keeps cursors and other scopes', () => {
    const client = new QueryClient();
    const all = taskListQuery(tenantA, projectA, {}).queryKey;
    const status = taskListQuery(tenantA, projectA, { status: 'todo' }).queryKey;
    const priority = taskListQuery(tenantA, projectA, { priority: 'P1' }).queryKey;
    const combined = taskListQuery(
      tenantA,
      projectA,
      { status: 'todo', priority: 'P1' },
      30,
      'board',
    ).queryKey;
    const other = taskListQuery('other-tenant', projectA, {}).queryKey;
    for (const key of [all, status, priority, combined, other]) client.setQueryData(key, pages());
    const updated = taskDetailFixture({ status: 'in_progress', priority: 'P0', version: 1 });
    client.setQueryData(taskKeys.detail(tenantA, projectA, updated.id), taskDetailFixture());
    syncTaskListWrite(client, tenantA, projectA, updated);
    const unfiltered = client.getQueryData<InfiniteData<TaskList, string | null>>(all);
    expect(unfiltered?.pages[0]?.items[0]).toMatchObject({
      status: 'in_progress',
      priority: 'P0',
      version: 1,
    });
    expect(unfiltered?.pages[0]?.total).toBe(31);
    for (const key of [status, priority, combined]) {
      const cached = client.getQueryData<InfiniteData<TaskList, string | null>>(key);
      expect(cached?.pages[0]?.items).toEqual([]);
      expect(cached?.pages.map((page) => page.total)).toEqual([30, 30]);
      expect(cached?.pages[1]?.items[0]?.title).toBe('第二页任务');
      expect(cached?.pageParams).toEqual([null, 'next']);
      expect(cached?.pages[0]?.pageInfo.nextCursor).toBe('next');
    }
    expect(client.getQueryData(other)).toEqual(pages());
    expect(client.getQueryData(taskKeys.detail(tenantA, projectA, updated.id))).toEqual(updated);
    client.clear();
  });

  it('removes a task that gains a requirement from the unlinked-only list', () => {
    const client = new QueryClient();
    const requirementA = '00000000-0000-4000-8000-000000000020';
    const key = taskListQuery(tenantA, projectA, { unlinked: true }).queryKey;
    client.setQueryData(key, pages());
    syncTaskListWrite(
      client,
      tenantA,
      projectA,
      taskDetailFixture({ requirementId: requirementA, version: 1 }),
    );
    expect(
      client.getQueryData<InfiniteData<TaskList, string | null>>(key)?.pages[0]?.items,
    ).toEqual([]);
    client.clear();
  });

  it('clears the previous requirement summary when the linked requirement changes', () => {
    const client = new QueryClient();
    const key = taskListQuery(tenantA, projectA, {}).queryKey;
    const original = taskSummary({
      requirementId: '00000000-0000-4000-8000-000000000020',
    });
    const data: InfiniteData<TaskList, string | null> = {
      pages: [
        {
          items: [{ ...original, requirement: { code: 'FLOW-R-1', title: '旧需求' } }],
          total: 1,
          pageInfo: { nextCursor: null, hasMore: false },
        },
      ],
      pageParams: [null],
    };
    client.setQueryData(key, data);
    syncTaskListWrite(client, tenantA, projectA, {
      id: original.id,
      requirementId: '00000000-0000-4000-8000-000000000021',
      version: 1,
      updatedAt: original.updatedAt,
    });
    const updated = client.getQueryData<typeof data>(key)?.pages[0]?.items[0];
    expect(updated?.requirementId).toBe('00000000-0000-4000-8000-000000000021');
    expect(updated?.requirement).toBeUndefined();
    client.clear();
  });

  it('removes a reopened task when its returned iteration no longer matches', () => {
    const client = new QueryClient();
    const key = taskListQuery(tenantA, projectA, {
      iterationId: taskSummary().iterationId ?? '',
    }).queryKey;
    client.setQueryData(key, pages());
    syncTaskListWrite(
      client,
      tenantA,
      projectA,
      taskDetailFixture({ iterationId: null, version: 1 }),
    );
    expect(
      client.getQueryData<InfiniteData<TaskList, string | null>>(key)?.pages[0]?.items,
    ).toEqual([]);
    client.clear();
  });
});
