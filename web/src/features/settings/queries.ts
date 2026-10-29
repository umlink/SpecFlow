import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { retryReadFailure } from '@/lib/api/client';
import { getTenantSettings } from './api';

export const settingsScope = (tenantId: string) => ['tenant', tenantId, 'settings'] as const;
export const settingsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: settingsScope(tenantId),
    queryFn: ({ signal }) => getTenantSettings(tenantId, signal),
    staleTime: 0,
    retry: retryReadFailure,
  });
export function invalidateSettings(queryClient: QueryClient, tenantId: string): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: settingsScope(tenantId) }).then(() => undefined);
}
