import { queryOptions } from '@tanstack/react-query';
import { retryReadFailure } from '@/lib/api/client';
import {
  getMyTasks,
  getWorkbench,
  getWorkbenchDefects,
  getWorkbenchOverview,
  getWorkbenchRecent,
  getWorkbenchRecentRequirements,
  getWorkbenchRecentTasks,
  getWorkbenchRequirements,
  getWorkItemDetail,
} from './api';
import type { DetailTarget, MyTaskGroup } from './schemas';
export const workbenchKeys = {
  summary: (tenantId: string) => ['tenant', tenantId, 'workbench'] as const,
  overview: (tenantId: string) => ['tenant', tenantId, 'workbench', 'overview'] as const,
  requirements: (tenantId: string) => ['tenant', tenantId, 'workbench', 'requirements'] as const,
  defects: (tenantId: string) => ['tenant', tenantId, 'workbench', 'defects'] as const,
  recent: (tenantId: string) => ['tenant', tenantId, 'workbench', 'recent'] as const,
  recentTasks: (tenantId: string) => ['tenant', tenantId, 'workbench', 'recent', 'tasks'] as const,
  recentRequirements: (tenantId: string) =>
    ['tenant', tenantId, 'workbench', 'recent', 'requirements'] as const,
  tasks: (tenantId: string, cursor: string | null, limit: number, group: MyTaskGroup | null) =>
    ['tenant', tenantId, 'my-tasks', { cursor, limit, group: group ?? null }] as const,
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
const splitWorkbenchQuery = <TData>(
  queryKey: readonly unknown[],
  queryFn: (signal: AbortSignal) => Promise<TData>,
) =>
  queryOptions({
    queryKey,
    queryFn: ({ signal }) => queryFn(signal),
    gcTime: 15000,
    staleTime: 15000,
    retry: retryReadFailure,
  });
export const workbenchOverviewQuery = (tenantId: string) =>
  splitWorkbenchQuery(workbenchKeys.overview(tenantId), (signal) =>
    getWorkbenchOverview(tenantId, signal),
  );
export const workbenchRequirementsQuery = (tenantId: string, offset = 0) =>
  splitWorkbenchQuery([...workbenchKeys.requirements(tenantId), offset], (signal) =>
    getWorkbenchRequirements(tenantId, signal, offset),
  );
export const workbenchDefectsQuery = (tenantId: string, offset = 0) =>
  splitWorkbenchQuery([...workbenchKeys.defects(tenantId), offset], (signal) =>
    getWorkbenchDefects(tenantId, signal, offset),
  );
export const workbenchRecentQuery = (tenantId: string) =>
  splitWorkbenchQuery(workbenchKeys.recent(tenantId), (signal) =>
    getWorkbenchRecent(tenantId, signal),
  );
export const myTasksQuery = (
  tenantId: string,
  cursor: string | null,
  limit: number,
  group: MyTaskGroup | null,
) =>
  queryOptions({
    queryKey: workbenchKeys.tasks(tenantId, cursor, limit, group),
    queryFn: ({ signal }) => getMyTasks(tenantId, cursor, limit, group, signal),
    // Retain the mounted page only, rather than accumulating cursor pages.
    gcTime: 0,
    staleTime: 15000,
    retry: retryReadFailure,
  });
export const workbenchRecentTasksQuery = (tenantId: string) =>
  splitWorkbenchQuery(workbenchKeys.recentTasks(tenantId), (signal) =>
    getWorkbenchRecentTasks(tenantId, signal),
  );
export const workbenchRecentRequirementsQuery = (tenantId: string) =>
  splitWorkbenchQuery(workbenchKeys.recentRequirements(tenantId), (signal) =>
    getWorkbenchRecentRequirements(tenantId, signal),
  );
export const workItemDetailQuery = (tenantId: string, target: DetailTarget) =>
  queryOptions({
    queryKey: workbenchKeys.detail(tenantId, target),
    queryFn: ({ signal }) => getWorkItemDetail(tenantId, target, signal),
    gcTime: 0,
    staleTime: 0,
    retry: retryReadFailure,
  });
