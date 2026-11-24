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
export function cancelTaskReads(
  client: QueryClient,
  tenantId: string,
  projectId: string,
  taskId: string,
) {
  return Promise.all([
    client.cancelQueries({ queryKey: taskScope(tenantId, projectId) }),
    client.cancelQueries({ queryKey: taskKeys.detail(tenantId, projectId, taskId) }),
  ]);
}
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
/** Assignment changes invalidate affected views without starting a project-wide refetch. */
export async function refreshTaskAssignment(
  client: QueryClient,
  tenantId: string,
  projectId: string,
  taskId: string,
  parentTaskId?: string | null,
) {
  await cancelTaskReads(client, tenantId, projectId, taskId);
  const affectedKeys: readonly unknown[][] = [
    [...taskScope(tenantId, projectId)],
    ['tenant', tenantId, 'my-tasks'],
    ['tenant', tenantId, 'workbench'],
    ['tenant', tenantId, 'project', projectId, 'overview'],
    ['tenant', tenantId, 'project', projectId, 'dashboard'],
    ...(parentTaskId
      ? [['tenant', tenantId, 'project', projectId, 'task-children', parentTaskId]]
      : []),
  ];
  await Promise.all(
    affectedKeys.map((queryKey) => client.invalidateQueries({ queryKey, refetchType: 'none' })),
  );
  return client.fetchQuery({ ...taskDetailQuery(tenantId, projectId, taskId), retry: false });
}
/** Derived read models: they settle behind the write instead of holding it open. */
const derivedTaskKeys = (tenantId: string, projectId: string) => [
  ['tenant', tenantId, 'project', projectId, 'overview'],
  ['tenant', tenantId, 'workbench'],
  ['tenant', tenantId, 'project', projectId, 'dashboard'],
];
export function refreshTaskDerivedViews(
  queryClient: QueryClient,
  tenantId: string,
  projectId: string,
): Promise<void> {
  return Promise.all(
    derivedTaskKeys(tenantId, projectId).map((queryKey) =>
      queryClient.invalidateQueries({ queryKey }, { throwOnError: true }),
    ),
  ).then(() => undefined);
}
/** Task writes also touch the list and aggregate views such as the dashboard.
 * Callers await only the views the user is acting on, so a slow or failing dashboard cannot leave
 * a completed write looking unfinished; derived failures surface through `onDerivedError`.
 */
export function invalidateTaskScope(
  queryClient: QueryClient,
  tenantId: string,
  projectId: string,
  taskId: string,
  options: {
    onDerivedError?: () => void;
    detailIsCurrent?: boolean;
    preserveBoardWindow?: boolean;
  } = {},
): Promise<void> {
  void refreshTaskDerivedViews(queryClient, tenantId, projectId).catch(() =>
    options.onDerivedError?.(),
  );
  const lists = taskScope(tenantId, projectId);
  const preserveWindow = (query: { queryKey: readonly unknown[] }) =>
    Boolean(
      options.preserveBoardWindow &&
      query.queryKey[5] === 'board' &&
      queryClient.getQueryData<{ pageParams: (string | null)[] }>(query.queryKey)?.pageParams[0] !=
        null,
    );
  return Promise.all([
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'requirement-task-plans'],
    }),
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
    queryClient.invalidateQueries({ queryKey: ['tenant', tenantId, 'my-tasks'] }),
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'task-children'],
    }),
    queryClient.invalidateQueries({
      queryKey: taskKeys.detail(tenantId, projectId, taskId),
      refetchType: options.detailIsCurrent ? 'none' : 'active',
    }),
    queryClient.invalidateQueries({ queryKey: taskKeys.history(tenantId, projectId, taskId) }),
    queryClient.invalidateQueries({
      queryKey: lists,
      predicate: (query) => !preserveWindow(query),
    }),
    ...(options.preserveBoardWindow
      ? [
          queryClient.invalidateQueries({
            queryKey: lists,
            predicate: preserveWindow,
            refetchType: 'none',
          }),
        ]
      : []),
  ]).then(() => undefined);
}
