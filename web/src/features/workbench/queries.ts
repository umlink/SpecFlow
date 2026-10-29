import { queryOptions } from '@tanstack/react-query';
import { retryReadFailure } from '@/lib/api/client';
import { getMyTasks, getWorkbench, getWorkItemDetail } from './api';
import type { DetailTarget } from './schemas';
export const workbenchKeys = {
  summary: (tenantId: string) => ['tenant', tenantId, 'workbench'] as const,
  tasks: (tenantId: string, cursor: string | null, limit: number) =>
    ['tenant', tenantId, 'my-tasks', { cursor, limit }] as const,
  detail: (tenantId: string, target: DetailTarget) =>
    ['tenant', tenantId, 'project', target.project.id, target.type, 'detail', target.id] as const,
};
export const workbenchQuery = (tenantId: string) =>
  queryOptions({
    queryKey: workbenchKeys.summary(tenantId),
    queryFn: ({ signal }) => getWorkbench(tenantId, signal),
    gcTime: 0,
    staleTime: 15000,
    retry: retryReadFailure,
  });
export const myTasksQuery = (tenantId: string, cursor: string | null, limit: number) =>
  queryOptions({
    queryKey: workbenchKeys.tasks(tenantId, cursor, limit),
    queryFn: ({ signal }) => getMyTasks(tenantId, cursor, limit, signal),
    // Retain the mounted page only, rather than accumulating cursor pages.
    gcTime: 0,
    staleTime: 15000,
    retry: retryReadFailure,
  });
export const workItemDetailQuery = (tenantId: string, target: DetailTarget) =>
  queryOptions({
    queryKey: workbenchKeys.detail(tenantId, target),
    queryFn: ({ signal }) => getWorkItemDetail(tenantId, target, signal),
    gcTime: 0,
    staleTime: 0,
    retry: retryReadFailure,
  });
