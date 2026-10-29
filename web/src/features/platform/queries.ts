import { infiniteQueryOptions, queryOptions, type QueryClient } from '@tanstack/react-query';
import { retryReadFailure } from '@/lib/api/client';
import type { AuditFilters } from '@/features/audit/schemas';
import { listPlatformAuditLogs, listPlatformTenants } from './api';

export const platformKeys = {
  tenants: () => ['platform', 'tenants'] as const,
  audit: (filters: AuditFilters) => ['platform', 'audit-logs', filters] as const,
};

export const platformTenantsQuery = (page: number, limit = 20) =>
  queryOptions({
    queryKey: [...platformKeys.tenants(), { page, limit }] as const,
    queryFn: ({ signal }) => listPlatformTenants(page * limit, limit, signal),
    staleTime: 10000,
    retry: retryReadFailure,
  });

export const platformAuditQuery = (filters: AuditFilters, limit = 20) =>
  infiniteQueryOptions({
    queryKey: platformKeys.audit(filters),
    queryFn: ({ signal, pageParam }) => listPlatformAuditLogs(filters, pageParam, limit, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.pageInfo.hasMore ? (lastPage.pageInfo.nextCursor ?? undefined) : undefined,
    staleTime: 30000,
    retry: retryReadFailure,
  });

export function invalidatePlatformTenants(queryClient: QueryClient): Promise<void> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: platformKeys.tenants() }),
    queryClient.invalidateQueries({ queryKey: ['platform', 'audit-logs'] }),
  ]).then(() => undefined);
}
