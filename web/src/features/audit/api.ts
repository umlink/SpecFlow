import { apiClient, readApi } from '@/lib/api/client';
import type { operations } from '@/lib/api/schema';
import { auditListSchema } from './schemas';
import type { AuditFilters, AuditList } from './schemas';

type AuditQuery = NonNullable<
  NonNullable<operations['listTenantAuditLogs']['parameters']>['query']
>;
export function auditQuery(
  filters: AuditFilters,
  cursor: string | undefined,
  limit: number,
): AuditQuery {
  return {
    limit,
    ...(filters.action.trim() ? { action: filters.action.trim() } : {}),
    ...(filters.startAt ? { startAt: filters.startAt } : {}),
    ...(filters.endAt ? { endAt: filters.endAt } : {}),
    ...(cursor ? { cursor } : {}),
  };
}
export function listTenantAuditLogs(
  tenantId: string,
  filters: AuditFilters,
  cursor: string | undefined,
  limit: number,
  signal: AbortSignal,
): Promise<AuditList> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/audit-logs', {
        params: { path: { tenantId }, query: auditQuery(filters, cursor, limit) },
        signal,
      }),
    auditListSchema,
  );
}
