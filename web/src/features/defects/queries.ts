import {
  infiniteQueryOptions,
  queryOptions,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import { isReadAccessFailure, retryReadFailure } from '@/lib/api/client';
import { getDefect, listDefectHistory, listDefects } from './api';
import type { DefectFilters } from './api';
import { defectSummarySchema, type DefectDetail } from './schemas';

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
export async function syncDefectRecord(
  cache: QueryClient,
  tenantId: string,
  projectId: string,
  saved: DefectDetail,
): Promise<void> {
  const scope = defectScope(tenantId, projectId);
  await cache.cancelQueries({ queryKey: scope });
  const summary = defectSummarySchema.parse(saved);
  cache.setQueriesData<InfiniteData<Awaited<ReturnType<typeof listDefects>>>>(
    {
      queryKey: [...scope, 'list'],
      predicate: (query) => !isReadAccessFailure(query.state.error),
    },
    (old) =>
      old && {
        ...old,
        pages: old.pages.map((page) => ({
          ...page,
          items: page.items.map((row) =>
            row.id === summary.id && row.version <= summary.version ? summary : row,
          ),
        })),
      },
  );
  const detailKey = defectKeys.detail(tenantId, projectId, saved.id);
  if (!isReadAccessFailure(cache.getQueryState(detailKey)?.error)) {
    cache.setQueryData<DefectDetail>(detailKey, (old) =>
      old && old.version <= saved.version ? saved : old,
    );
  }
  void cache.invalidateQueries({ queryKey: [...scope, 'list'] });
  void cache.invalidateQueries({ queryKey: defectKeys.history(tenantId, projectId, saved.id) });
  // Related counters and source-case links remain server-derived.
  void cache.invalidateQueries({
    queryKey: ['tenant', tenantId, 'project', projectId],
    predicate: (query) =>
      ['testing', 'overview', 'dashboard', 'iterations'].includes(String(query.queryKey[4])) ||
      (query.queryKey[4] === 'iteration' && query.queryKey[6] === 'release-preview'),
  });
}

export async function recheckDefectRecord(
  cache: QueryClient,
  tenantId: string,
  projectId: string,
  defectId: string,
): Promise<void> {
  const query = defectDetailQuery(tenantId, projectId, defectId);
  await cache.cancelQueries({ queryKey: query.queryKey, exact: true });
  const latest = await cache.fetchQuery(query);
  await syncDefectRecord(cache, tenantId, projectId, latest);
}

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
