import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { retryReadFailure } from '@/lib/api/client';
import { getTenantSettings, listTenantInvitations, listTenantMembers } from './api';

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

export const membersScope = (tenantId: string) => ['tenant', tenantId, 'members'] as const;
export const invitationsScope = (tenantId: string) => ['tenant', tenantId, 'invitations'] as const;
export const membersQuery = (
  tenantId: string,
  offset: number,
  limit: number,
  filters: Pick<Parameters<typeof listTenantMembers>[1], 'role' | 'status'> = {},
) =>
  queryOptions({
    queryKey: [...membersScope(tenantId), { offset, limit, ...filters }] as const,
    queryFn: ({ signal }) => listTenantMembers(tenantId, { offset, limit, ...filters }, signal),
    staleTime: 10000,
    retry: retryReadFailure,
  });
export const invitationsQuery = (tenantId: string, offset: number, limit: number) =>
  queryOptions({
    queryKey: [...invitationsScope(tenantId), { offset, limit }] as const,
    queryFn: ({ signal }) => listTenantInvitations(tenantId, offset, limit, signal),
    staleTime: 10000,
    retry: retryReadFailure,
  });
export function invalidateMembers(queryClient: QueryClient, tenantId: string): Promise<void> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: membersScope(tenantId) }),
    queryClient.invalidateQueries({ queryKey: ['tenant', tenantId, 'member-directory'] }),
  ]).then(() => undefined);
}
export function invalidateInvitations(queryClient: QueryClient, tenantId: string): Promise<void> {
  return queryClient
    .invalidateQueries({ queryKey: invitationsScope(tenantId) })
    .then(() => undefined);
}
