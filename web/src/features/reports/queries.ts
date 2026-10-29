import { infiniteQueryOptions, queryOptions, type QueryClient } from '@tanstack/react-query';
import { retryReadFailure } from '@/lib/api/client';
import { getWeeklyReport, listWeeklyReports } from './api';

export const reportScope = (tenantId: string, projectId: string) =>
  ['tenant', tenantId, 'project', projectId, 'weekly-reports'] as const;
export const reportKeys = {
  list: (tenantId: string, projectId: string) =>
    [...reportScope(tenantId, projectId), 'list'] as const,
  detail: (tenantId: string, projectId: string, reportId: string) =>
    [...reportScope(tenantId, projectId), 'detail', reportId] as const,
};
export const reportsQuery = (tenantId: string, projectId: string, limit = 20) =>
  infiniteQueryOptions({
    queryKey: reportKeys.list(tenantId, projectId),
    queryFn: ({ signal, pageParam }) =>
      listWeeklyReports(tenantId, projectId, pageParam, limit, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.pageInfo.hasMore ? (lastPage.pageInfo.nextCursor ?? undefined) : undefined,
    staleTime: 15000,
    retry: retryReadFailure,
  });
export const reportQuery = (tenantId: string, projectId: string, reportId: string) =>
  queryOptions({
    queryKey: reportKeys.detail(tenantId, projectId, reportId),
    queryFn: ({ signal }) => getWeeklyReport(tenantId, projectId, reportId, signal),
    staleTime: Infinity,
    retry: retryReadFailure,
  });
export function invalidateReports(
  queryClient: QueryClient,
  tenantId: string,
  projectId: string,
): Promise<void> {
  return queryClient
    .invalidateQueries({ queryKey: reportScope(tenantId, projectId) })
    .then(() => undefined);
}
