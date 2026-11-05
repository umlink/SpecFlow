import { infiniteQueryOptions, queryOptions, type QueryClient } from '@tanstack/react-query';
import { retryReadFailure } from '@/lib/api/client';
import { getTask, listChildTasks, listTaskHistory, listTasks } from './api';
import type { TaskFilters } from './api';

export const taskScope = (tenantId: string, projectId: string) =>
  ['tenant', tenantId, 'project', projectId, 'tasks'] as const;
export const taskKeys = {
  list: (tenantId: string, projectId: string, filters: TaskFilters) =>
    [...taskScope(tenantId, projectId), 'list', filters] as const,
  detail: (tenantId: string, projectId: string, taskId: string) =>
    ['tenant', tenantId, 'project', projectId, 'task', taskId, 'detail'] as const,
  history: (tenantId: string, projectId: string, taskId: string) =>
    ['tenant', tenantId, 'project', projectId, 'task', taskId, 'history'] as const,
};
export const taskListQuery = (
  tenantId: string,
  projectId: string,
  filters: TaskFilters,
  limit = 30,
  view: 'list' | 'board' = 'list',
) =>
  infiniteQueryOptions({
    queryKey: [...taskScope(tenantId, projectId), view, filters] as const,
    queryFn: ({ signal, pageParam }) =>
      listTasks(tenantId, projectId, filters, pageParam, limit, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.pageInfo.nextCursor,
    staleTime: 15000,
    retry: retryReadFailure,
  });
export const taskDetailQuery = (tenantId: string, projectId: string, taskId: string) =>
  queryOptions({
    queryKey: taskKeys.detail(tenantId, projectId, taskId),
    queryFn: ({ signal }) => getTask(tenantId, projectId, taskId, signal),
    staleTime: 0,
    retry: retryReadFailure,
  });
export const taskChildrenQuery = (tenantId: string, projectId: string, parentId: string) =>
  queryOptions({
    queryKey: ['tenant', tenantId, 'project', projectId, 'task-children', parentId] as const,
    queryFn: ({ signal }) => listChildTasks(tenantId, projectId, parentId, signal),
    gcTime: 0,
  });
export const taskHistoryQuery = (tenantId: string, projectId: string, taskId: string) =>
  infiniteQueryOptions({
    queryKey: taskKeys.history(tenantId, projectId, taskId),
    queryFn: ({ signal, pageParam }) =>
      listTaskHistory(tenantId, projectId, taskId, signal, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) =>
      page.pageInfo.hasMore ? (page.pageInfo.nextCursor ?? undefined) : undefined,
    staleTime: 15000,
    retry: retryReadFailure,
  });
/** Task writes also touch the list and aggregate views such as the dashboard. */
export function invalidateTaskScope(
  queryClient: QueryClient,
  tenantId: string,
  projectId: string,
  taskId: string,
): Promise<void> {
  return Promise.all([
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'iterations'],
    }),
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'iteration'],
    }),
    queryClient.invalidateQueries({ queryKey: ['tenant', tenantId, 'time'] }),
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'requirement-task-summary'],
    }),
    queryClient.invalidateQueries({ queryKey: ['tenant', tenantId, 'workbench'] }),
    queryClient.invalidateQueries({ queryKey: ['tenant', tenantId, 'my-tasks'] }),
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'task-children'],
    }),
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'task', taskId],
    }),
    queryClient.invalidateQueries({ queryKey: taskScope(tenantId, projectId) }),
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'dashboard'],
    }),
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'risks'],
    }),
  ]).then(() => undefined);
}
