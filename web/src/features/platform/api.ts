import { apiClient, expectApi, readApi } from '@/lib/api/client';
import type { operations } from '@/lib/api/schema';
import type { AuditFilters } from '@/features/audit/schemas';
import {
  ownerInvitationSchema,
  platformAuditListSchema,
  platformTenantListSchema,
  platformTenantSchema,
  resetLinkSchema,
  tenantCreatedSchema,
} from './schemas';
import type {
  CreateTenantInput,
  OwnerInvitation,
  PlatformAuditList,
  PlatformTenant,
  PlatformTenantList,
  RecoveryRequestInput,
  ResetLink,
  TenantCreated,
} from './schemas';

type PlatformAuditQuery = NonNullable<
  NonNullable<operations['listPlatformAuditLogs']['parameters']>['query']
>;

export function listPlatformTenants(
  offset: number,
  limit: number,
  signal: AbortSignal,
): Promise<PlatformTenantList> {
  return readApi(
    () =>
      apiClient.GET('/api/platform/tenants', {
        params: { query: { offset, limit } },
        signal,
      }),
    platformTenantListSchema,
  );
}

export async function createPlatformTenant(input: CreateTenantInput): Promise<TenantCreated> {
  const result = await apiClient.POST('/api/platform/tenants', {
    body: {
      name: input.name.trim(),
      slug: input.slug.trim().toLowerCase(),
      ownerEmail: input.ownerEmail.trim().toLowerCase(),
    },
  });
  return expectApi(result, tenantCreatedSchema);
}

async function lifecycle(
  id: string,
  version: number,
  action: 'disable' | 'enable',
): Promise<PlatformTenant> {
  if (action === 'disable') {
    const result = await apiClient.POST('/api/platform/tenants/{id}/disable', {
      params: { path: { id } },
      body: { version },
    });
    return expectApi(result, platformTenantSchema);
  }
  const result = await apiClient.POST('/api/platform/tenants/{id}/enable', {
    params: { path: { id } },
    body: { version },
  });
  return expectApi(result, platformTenantSchema);
}
export const disablePlatformTenant = (id: string, version: number) =>
  lifecycle(id, version, 'disable');
export const enablePlatformTenant = (id: string, version: number) =>
  lifecycle(id, version, 'enable');

/** Re-issuing replaces the previous owner link, so the caller must show the new one. */
export async function replaceOwnerInvitation(
  id: string,
  ownerEmail: string,
  version: number,
): Promise<OwnerInvitation> {
  const result = await apiClient.POST('/api/platform/tenants/{id}/owner-invitations', {
    params: { path: { id } },
    body: { ownerEmail: ownerEmail.trim().toLowerCase(), version },
  });
  return expectApi(result, ownerInvitationSchema);
}

export async function issuePasswordReset(input: RecoveryRequestInput): Promise<ResetLink> {
  const result = await apiClient.POST('/api/platform/password-resets', {
    body: {
      userIdentifier: input.userIdentifier.trim(),
      verifiedReason: input.verifiedReason.trim(),
    },
  });
  return expectApi(result, resetLinkSchema);
}

export function platformAuditQuery(
  filters: AuditFilters,
  cursor: string | undefined,
  limit: number,
): PlatformAuditQuery {
  return {
    limit,
    ...(filters.action.trim() ? { action: filters.action.trim() } : {}),
    ...(filters.startAt ? { startAt: filters.startAt } : {}),
    ...(filters.endAt ? { endAt: filters.endAt } : {}),
    ...(cursor ? { cursor } : {}),
  };
}

export function listPlatformAuditLogs(
  filters: AuditFilters,
  cursor: string | undefined,
  limit: number,
  signal: AbortSignal,
): Promise<PlatformAuditList> {
  return readApi(
    () =>
      apiClient.GET('/api/platform/audit-logs', {
        params: { query: platformAuditQuery(filters, cursor, limit) },
        signal,
      }),
    platformAuditListSchema,
  );
}
