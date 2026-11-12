import { apiClient, readApi } from '@/lib/api/client';
import type { operations } from '@/lib/api/schema';
import { riskListSchema } from './schemas';
import type { RiskList, RiskType } from './schemas';

const risksPath = '/api/tenants/{tenantId}/projects/{projectId}/risks' as const;
type RiskQuery = NonNullable<NonNullable<operations['listProjectRisks']['parameters']>['query']>;
export type RiskFilters = { type?: RiskType; iteration?: string; assignee?: string };
function riskQuery(filters: RiskFilters, cursor: string | undefined, limit: number): RiskQuery {
  return {
    limit,
    ...(filters.type ? { type: filters.type } : {}),
    ...(filters.iteration ? { iteration: filters.iteration } : {}),
    ...(filters.assignee ? { assignee: filters.assignee } : {}),
    ...(cursor ? { cursor } : {}),
  };
}
/** Risks are computed per request; there is no stored risk state to close. */
export function listProjectRisks(
  tenantId: string,
  projectId: string,
  filters: RiskFilters,
  cursor: string | undefined,
  limit: number,
  signal: AbortSignal,
): Promise<RiskList> {
  return readApi(
    () =>
      apiClient.GET(risksPath, {
        params: {
          path: { tenantId, projectId },
          query: riskQuery(filters, cursor, limit),
        },
        signal,
      }),
    riskListSchema,
  );
}
