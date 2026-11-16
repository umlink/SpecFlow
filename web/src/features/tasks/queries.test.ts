import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  invalidateTaskScope,
  refreshTaskDerivedViews,
  refreshTaskAssignment,
  taskDetailQuery,
  taskScope,
} from './queries';
import * as api from './api';
import { projectA, taskA, taskDetailFixture, tenantA } from './task-fixtures.test-support';

it('refreshes only the assigned task detail and marks affected active views stale without reading them', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const readOther = vi.fn(() => Promise.resolve('refetched'));
  const overviewKey = ['tenant', tenantA, 'project', projectA, 'overview'];
  const timeKey = ['tenant', tenantA, 'time'];
  const overview = new QueryObserver(client, {
    queryKey: overviewKey,
    initialData: 'cached',
    staleTime: Infinity,
    queryFn: readOther,
  });
  const unsubscribe = overview.subscribe(() => undefined);
  client.setQueryData(timeKey, 'unchanged');
  client.setQueryData([...taskScope(tenantA, projectA), 'list', {}], { items: [] });
  const latest = taskDetailFixture({ version: 1 });
  const read = vi.spyOn(api, 'getTask').mockResolvedValue(latest);
  try {
    await expect(refreshTaskAssignment(client, tenantA, projectA, taskA)).resolves.toEqual(latest);
    expect(read).toHaveBeenCalledTimes(1);
    expect(readOther).not.toHaveBeenCalled();
    expect(client.getQueryState(overviewKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(timeKey)?.isInvalidated).toBe(false);
    expect(client.getQueryData(taskDetailQuery(tenantA, projectA, taskA).queryKey)).toEqual(latest);
  } finally {
    read.mockRestore();
    unsubscribe();
    client.clear();
  }
});

it('reports a derived refresh failure and only resolves a retry after a successful read', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const failure = new Error('Dashboard unavailable');
  let failing = true;
  const observer = new QueryObserver(client, {
    queryKey: ['tenant', 'tenant-a', 'project', 'project-a', 'dashboard'],
    initialData: 'previous',
    staleTime: Infinity,
    queryFn: () => (failing ? Promise.reject(failure) : Promise.resolve('updated')),
  });
  const unsubscribe = observer.subscribe(() => undefined);
  try {
    await expect(refreshTaskDerivedViews(client, 'tenant-a', 'project-a')).rejects.toBe(failure);
    failing = false;
    await expect(refreshTaskDerivedViews(client, 'tenant-a', 'project-a')).resolves.toBeUndefined();
    expect(observer.getCurrentResult().data).toBe('updated');
  } finally {
    unsubscribe();
    client.clear();
  }
});

it('finishes authoritative invalidation without waiting for derived reads and reports their late failure', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let failRead: (error: Error) => void = () => {
    throw new Error('Read not started');
  };
  const pending = new Promise<string>((_resolve, reject) => {
    failRead = reject;
  });
  const observer = new QueryObserver(client, {
    queryKey: ['tenant', 'tenant-a', 'workbench'],
    initialData: 'previous',
    staleTime: Infinity,
    queryFn: () => pending,
  });
  const unsubscribe = observer.subscribe(() => undefined);
  const onDerivedError = vi.fn();
  try {
    await invalidateTaskScope(client, 'tenant-a', 'project-a', 'task-a', { onDerivedError });
    expect(onDerivedError).not.toHaveBeenCalled();
    failRead(new Error('Workbench unavailable'));
    await waitFor(() => expect(onDerivedError).toHaveBeenCalledOnce());
  } finally {
    unsubscribe();
    client.clear();
  }
});
