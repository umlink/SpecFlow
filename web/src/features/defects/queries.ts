import { infiniteQueryOptions, queryOptions, type QueryClient } from '@tanstack/react-query';
import { retryReadFailure } from '@/lib/api/client';
import { getDefect, listDefectHistory, listDefects } from './api';
import type { DefectFilters } from './api';

export const defectScope = (tenantId: string, projectId: string) =>
  ['tenant', tenantId, 'project', projectId, 'defects'] as const;
export const defectKeys = {
  list: (tenantId: string, projectId: string, filters: DefectFilters) =>
    [...defectScope(tenantId, projectId), 'list', filters] as const,
  detail: (tenantId: string, projectId: string, defectId: string) =>
    [...defectScope(tenantId, projectId), 'detail', defectId] as const,
  history: (tenantId: string, projectId: string, defectId: string) =>
    [...defectScope(tenantId, projectId), 'history', defectId] as const,
};
export const defectListQuery = (
  tenantId: string,
  projectId: string,
  filters: DefectFilters,
  limit = 30,
  enabled = true,
) =>
  infiniteQueryOptions({
    queryKey: defectKeys.list(tenantId, projectId, filters),
    queryFn: ({ signal, pageParam }) =>
      listDefects(tenantId, projectId, filters, pageParam, limit, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.pageInfo.nextCursor,
    enabled,
    staleTime: 10000,
    retry: retryReadFailure,
  });
export const defectDetailQuery = (tenantId: string, projectId: string, defectId: string) =>
  queryOptions({
    queryKey: defectKeys.detail(tenantId, projectId, defectId),
    queryFn: ({ signal }) => getDefect(tenantId, projectId, defectId, signal),
    staleTime: 0,
    retry: retryReadFailure,
  });
export const defectHistoryQuery = (tenantId: string, projectId: string, defectId: string) =>
  infiniteQueryOptions({
    queryKey: defectKeys.history(tenantId, projectId, defectId),
    queryFn: ({ signal, pageParam }) =>
      listDefectHistory(tenantId, projectId, defectId, signal, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.pageInfo.nextCursor,
    staleTime: 5000,
    retry: retryReadFailure,
  });
export function invalidateDefectScope(
  queryClient: QueryClient,
  tenantId: string,
  projectId: string,
  defectId?: string,
): Promise<void> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: defectScope(tenantId, projectId) }),
    ...(defectId
      ? [
          queryClient.invalidateQueries({
            queryKey: defectKeys.detail(tenantId, projectId, defectId),
          }),
        ]
      : []),
  ]).then(() => undefined);
}
