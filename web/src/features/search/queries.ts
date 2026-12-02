import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { retryReadFailure } from '@/lib/api/client';
import { previewWorkspaceSearch, searchWorkspace } from './api';
import type { SearchType } from './schemas';

export const searchKeys = {
  results: (tenantId: string, q: string, type: SearchType | undefined, limit: number) =>
    ['tenant', tenantId, 'search', { q, type: type ?? null, limit }] as const,
};
/** Cursor paging: the server returns a stable nextCursor for a given query and filter set. */
export const searchResultsQuery = (
  tenantId: string,
  q: string,
  type: SearchType | undefined,
  limit = 20,
) =>
  infiniteQueryOptions({
    queryKey: searchKeys.results(tenantId, q, type, limit),
    queryFn: ({ signal, pageParam }) =>
      searchWorkspace(tenantId, { q, type, cursor: pageParam, limit }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.pageInfo.hasMore ? (lastPage.pageInfo.nextCursor ?? undefined) : undefined,
    enabled: q.trim().length > 0 && q.trim().length <= 100,
    staleTime: 10000,
    retry: retryReadFailure,
  });
/** The command palette only ever needs the first page. */
export const searchPreviewQuery = (tenantId: string, q: string, enabled: boolean) =>
  queryOptions({
    queryKey: ['tenant', tenantId, 'search-preview', q],
    queryFn: ({ signal }) => previewWorkspaceSearch(tenantId, q, signal),
    enabled: enabled && q.trim().length > 0 && q.trim().length <= 100,
    staleTime: 10000,
    retry: retryReadFailure,
  });
