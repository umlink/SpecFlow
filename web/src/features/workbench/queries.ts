import { queryOptions } from '@tanstack/react-query';
import { ApiError } from '@/lib/api/client';
import { clientErrorCodes } from '@/lib/api/error-codes';
import { getMyTasks, getWorkbench, getWorkItemDetail } from './api';
import type { DetailTarget } from './schemas';
export const workbenchKeys = {
  summary: (tenantId: string) => ['tenant', tenantId, 'workbench'] as const,
  tasks: (tenantId: string, cursor: string | null, limit: number) =>
    ['tenant', tenantId, 'my-tasks', { cursor, limit }] as const,
  detail: (tenantId: string, target: DetailTarget) =>
    ['tenant', tenantId, 'project', target.project.id, target.type, 'detail', target.id] as const,
};
function retryRead(failureCount: number, error: unknown): boolean {
  return (
    failureCount < 1 &&
    error instanceof ApiError &&
    (error.code === clientErrorCodes.NETWORK_ERROR ||
      (error.status !== null && error.status >= 500))
  );
}
export const workbenchQuery = (tenantId: string) =>
  queryOptions({
    queryKey: workbenchKeys.summary(tenantId),
    queryFn: ({ signal }) => getWorkbench(tenantId, signal),
    gcTime: 0,
    staleTime: 15000,
    retry: retryRead,
  });
export const myTasksQuery = (tenantId: string, cursor: string | null, limit: number) =>
  queryOptions({
    queryKey: workbenchKeys.tasks(tenantId, cursor, limit),
    queryFn: ({ signal }) => getMyTasks(tenantId, cursor, limit, signal),
    // Retain the mounted page only, rather than accumulating cursor pages.
    gcTime: 0,
    staleTime: 15000,
    retry: retryRead,
  });
export const workItemDetailQuery = (tenantId: string, target: DetailTarget) =>
  queryOptions({
    queryKey: workbenchKeys.detail(tenantId, target),
    queryFn: ({ signal }) => getWorkItemDetail(tenantId, target, signal),
    gcTime: 0,
    staleTime: 0,
    retry: retryRead,
  });
