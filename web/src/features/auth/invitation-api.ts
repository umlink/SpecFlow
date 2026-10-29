import { z } from 'zod';
import { apiClient, expectApi, readApi } from '@/lib/api/client';
import type { operations } from '@/lib/api/schema';

export const registerInputSchema = z
  .object({
    email: z.email('请输入有效邮箱').max(255, '邮箱不能超过 255 个字符'),
    username: z
      .string()
      .trim()
      .min(1, '请输入用户名')
      .max(64, '用户名不能超过 64 个字符')
      .regex(/^[^@\s]+$/u, '用户名不能包含 @ 或空格'),
    displayName: z.string().trim().min(1, '请输入显示名称').max(60, '显示名称不能超过 60 个字符'),
    password: z.string().min(8, '密码至少 8 个字符').max(128, '密码不能超过 128 个字符'),
  })
  .strict();
export type RegisterInput = z.infer<typeof registerInputSchema>;
export const invitationInspectSchema = z.object({
  type: z.string(),
  tenantName: z.string(),
  expiresAt: z.string(),
  availability: z.enum(['available', 'used', 'revoked', 'expired', 'tenant_unavailable']),
}) satisfies z.ZodType<
  operations['inspectInvitation']['responses'][200]['content']['application/json']['data']
>;
export const acceptedMemberSchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  role: z.string(),
  status: z.string(),
  displayName: z.string(),
  email: z.string(),
  username: z.string(),
}) satisfies z.ZodType<
  operations['acceptInvitation']['responses'][200]['content']['application/json']['data']
>;
export type InvitationInspect = z.infer<typeof invitationInspectSchema>;
/** Registration happens before a session exists, so both headers are passed explicitly. */
export async function registerAccount(input: RegisterInput, csrfToken: string): Promise<void> {
  const result = await apiClient.POST('/api/auth/register', {
    body: {
      email: input.email,
      username: input.username,
      displayName: input.displayName,
      password: input.password,
    },
    params: { header: { Origin: window.location.origin, 'X-CSRF-Token': csrfToken } },
  });
  expectApi(result, z.object({ id: z.uuid() }));
}
export function inspectInvitation(token: string, signal: AbortSignal): Promise<InvitationInspect> {
  return readApi(
    () => apiClient.POST('/api/invitations/inspect', { body: { token }, signal }),
    invitationInspectSchema,
  );
}
/** Bearer-authenticated, so the contract declares no CSRF header for this call. */
export async function acceptInvitation(token: string): Promise<void> {
  const result = await apiClient.POST('/api/invitations/accept', { body: { token } });
  expectApi(result, acceptedMemberSchema);
}
