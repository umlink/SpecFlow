import { infiniteQueryOptions } from '@tanstack/react-query';
import { retryReadFailure } from '@/lib/api/client';
import { listProjectRisks } from './api';
import type { RiskFilters } from './api';

/** Kept under the project scope so broad project invalidations also refresh risks. */
export const riskKeys = {
  list: (tenantId: string, projectId: string, filters: RiskFilters) =>
    ['tenant', tenantId, 'project', projectId, 'risks', filters] as const,
};
export const projectRisksQuery = (
  tenantId: string,
  projectId: string,
  filters: RiskFilters,
  limit = 20,
) =>
  infiniteQueryOptions({
    queryKey: riskKeys.list(tenantId, projectId, filters),
    queryFn: ({ signal, pageParam }) =>
      listProjectRisks(tenantId, projectId, filters, pageParam, limit, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.pageInfo.hasMore ? (lastPage.pageInfo.nextCursor ?? undefined) : undefined,
    staleTime: 15000,
    retry: retryReadFailure,
  });
