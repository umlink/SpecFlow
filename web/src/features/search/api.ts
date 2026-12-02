import { apiClient, readApi } from '@/lib/api/client';
import { searchResultSchema } from './schemas';
import type { SearchResult, SearchType } from './schemas';

export function searchWorkspace(
  tenantId: string,
  query: { q: string; type?: SearchType; cursor?: string; limit: number },
  signal: AbortSignal,
): Promise<SearchResult> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/search', {
        params: {
          path: { tenantId },
          query: {
            q: query.q,
            limit: query.limit,
            ...(query.type ? { type: query.type } : {}),
            ...(query.cursor ? { cursor: query.cursor } : {}),
          },
        },
        signal,
      }),
    searchResultSchema,
  );
}

export function previewWorkspaceSearch(tenantId: string, q: string, signal: AbortSignal) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/search/preview', {
        params: { path: { tenantId }, query: { q } },
        signal,
      }),
    searchResultSchema.pick({ items: true }),
  );
}
