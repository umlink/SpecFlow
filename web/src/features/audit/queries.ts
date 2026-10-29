import { infiniteQueryOptions } from '@tanstack/react-query';
import { retryReadFailure } from '@/lib/api/client';
import { listTenantAuditLogs } from './api';
import type { AuditFilters } from './schemas';

export const auditKeys = {
  list: (tenantId: string, filters: AuditFilters) =>
    ['tenant', tenantId, 'audit-logs', filters] as const,
};
export const auditLogsQuery = (tenantId: string, filters: AuditFilters, limit = 20) =>
  infiniteQueryOptions({
    queryKey: auditKeys.list(tenantId, filters),
    queryFn: ({ signal, pageParam }) =>
      listTenantAuditLogs(tenantId, filters, pageParam, limit, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.pageInfo.hasMore ? (lastPage.pageInfo.nextCursor ?? undefined) : undefined,
    staleTime: 30000,
    retry: retryReadFailure,
  });
