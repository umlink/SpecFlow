import { apiClient, apiError, expectApi, readApi } from '@/lib/api/client';
import {
  invitationCreatedSchema,
  invitationListSchema,
  invitationListItemSchema,
  settingsPatch,
  tenantMemberListSchema,
  tenantSettingsSchema,
} from './schemas';
import { tenantMemberSchema } from '@/features/projects/schemas';
import type {
  InvitationCreated,
  InvitationList,
  InvitationListItem,
  MemberRole,
  MemberStatus,
  TenantMemberList,
  TenantSettings,
  TenantSettingsForm,
} from './schemas';
import type { TenantMember } from '@/features/projects/schemas';

const settingsPath = '/api/tenants/{tenantId}/settings' as const;
export function getTenantSettings(tenantId: string, signal: AbortSignal): Promise<TenantSettings> {
  return readApi(
    () => apiClient.GET(settingsPath, { params: { path: { tenantId } }, signal }),
    tenantSettingsSchema,
  );
}
export async function updateTenantSettings(
  tenantId: string,
  settings: TenantSettings,
  values: TenantSettingsForm,
): Promise<TenantSettings> {
  const result = await apiClient.PATCH(settingsPath, {
    params: { path: { tenantId } },
    body: settingsPatch(settings, values),
  });
  return expectApi(result, tenantSettingsSchema);
}

export function listTenantMembers(
  tenantId: string,
  query: { status?: MemberStatus; role?: MemberRole; offset: number; limit: number },
  signal: AbortSignal,
): Promise<TenantMemberList> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/members', {
        params: { path: { tenantId }, query },
        signal,
      }),
    tenantMemberListSchema,
  );
}
export async function changeMemberRole(
  tenantId: string,
  userId: string,
  role: Exclude<MemberRole, 'owner'>,
): Promise<TenantMember> {
  const result = await apiClient.POST('/api/tenants/{tenantId}/members/{userId}/role', {
    params: { path: { tenantId, userId } },
    body: { role },
  });
  return expectApi(result, tenantMemberSchema);
}
async function memberState(
  tenantId: string,
  userId: string,
  action: 'disable' | 'restore' | 'remove',
  confirmUnassign: boolean,
): Promise<TenantMember> {
  if (action === 'disable') {
    const result = await apiClient.POST('/api/tenants/{tenantId}/members/{userId}/disable', {
      params: { path: { tenantId, userId } },
      body: { confirmUnassign },
    });
    return expectApi(result, tenantMemberSchema);
  }
  if (action === 'restore') {
    const result = await apiClient.POST('/api/tenants/{tenantId}/members/{userId}/restore', {
      params: { path: { tenantId, userId } },
      body: { confirmUnassign },
    });
    return expectApi(result, tenantMemberSchema);
  }
  const result = await apiClient.POST('/api/tenants/{tenantId}/members/{userId}/remove', {
    params: { path: { tenantId, userId } },
    body: { confirmUnassign },
  });
  return expectApi(result, tenantMemberSchema);
}
export const disableMember = (tenantId: string, userId: string, confirmUnassign = false) =>
  memberState(tenantId, userId, 'disable', confirmUnassign);
export const restoreMember = (tenantId: string, userId: string, confirmUnassign = false) =>
  memberState(tenantId, userId, 'restore', confirmUnassign);
export const removeMember = (tenantId: string, userId: string, confirmUnassign = false) =>
  memberState(tenantId, userId, 'remove', confirmUnassign);
/** Transferring ownership moves the current owner to admin; the server bumps the tenant version. */
export async function transferTenantOwner(
  tenantId: string,
  targetUserId: string,
  version: number,
): Promise<void> {
  const result = await apiClient.POST('/api/tenants/{tenantId}/owner-transfer', {
    params: { path: { tenantId } },
    body: { targetUserId, version },
  });
  if (!result.response.ok) throw apiError(result.response.status, result.error);
}

export function listTenantInvitations(
  tenantId: string,
  offset: number,
  limit: number,
  signal: AbortSignal,
): Promise<InvitationList> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/invitations', {
        params: { path: { tenantId }, query: { offset, limit } },
        signal,
      }),
    invitationListSchema,
  );
}
export async function createTenantInvitation(
  tenantId: string,
  email: string,
): Promise<InvitationCreated> {
  const result = await apiClient.POST('/api/tenants/{tenantId}/invitations', {
    params: { path: { tenantId } },
    body: { email },
  });
  return expectApi(result, invitationCreatedSchema);
}
export async function revokeTenantInvitation(
  tenantId: string,
  id: string,
): Promise<InvitationListItem> {
  const result = await apiClient.POST('/api/tenants/{tenantId}/invitations/{id}/revoke', {
    params: { path: { tenantId, id } },
    body: {},
  });
  return expectApi(result, invitationListItemSchema);
}
export async function regenerateTenantInvitation(
  tenantId: string,
  id: string,
): Promise<InvitationCreated> {
  const result = await apiClient.POST('/api/tenants/{tenantId}/invitations/{id}/regenerate', {
    params: { path: { tenantId, id } },
    body: {},
  });
  return expectApi(result, invitationCreatedSchema);
}
