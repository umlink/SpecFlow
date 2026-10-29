import { z } from 'zod';
import type { operations } from '@/lib/api/schema';
import { auditItemSchema } from '@/features/audit/schemas';

const count = z.number().int().nonnegative();

export const platformTenantStatusSchema = z.enum(['pending', 'active', 'disabled']);
export const platformTenantSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  status: platformTenantStatusSchema,
  ownerUserId: z.uuid().nullable(),
  activatedAt: z.string().nullable(),
  version: z.number().int().nonnegative(),
}) satisfies z.ZodType<
  operations['enablePlatformTenant']['responses'][200]['content']['application/json']['data']
>;
export const platformTenantListItemSchema = platformTenantSchema.extend({
  usage: z.object({ month: z.string(), totalTokens: z.string() }),
}) satisfies z.ZodType<
  operations['listPlatformTenants']['responses'][200]['content']['application/json']['data']['items'][number]
>;
export const platformTenantListSchema = z.object({
  items: z.array(platformTenantListItemSchema),
  total: count,
  offset: count,
  limit: count,
}) satisfies z.ZodType<
  operations['listPlatformTenants']['responses'][200]['content']['application/json']['data']
>;
export const ownerInvitationSchema = z.object({
  id: z.uuid(),
  invitationUrl: z.string(),
  expiresAt: z.string(),
}) satisfies z.ZodType<
  operations['replaceOwnerInvitation']['responses'][200]['content']['application/json']['data']
>;
export const tenantCreatedSchema = z.object({
  tenant: platformTenantSchema,
  invitation: ownerInvitationSchema,
}) satisfies z.ZodType<
  operations['createPlatformTenant']['responses'][201]['content']['application/json']['data']
>;
export const platformAuditListSchema = z.object({
  items: z.array(auditItemSchema),
  total: count,
  pageInfo: z.object({ hasMore: z.boolean(), nextCursor: z.string().nullable() }),
}) satisfies z.ZodType<
  operations['listPlatformAuditLogs']['responses'][200]['content']['application/json']['data']
>;
export const resetLinkSchema = z.object({
  resetUrl: z.string(),
  expiresAt: z.string(),
}) satisfies z.ZodType<
  operations['issuePasswordReset']['responses'][201]['content']['application/json']['data']
>;

/** Snug to the server rule: lowercase letters, digits and dashes, 1–64 chars. */
export const createTenantSchema = z
  .object({
    name: z.string().trim().min(1, '请输入组织名称').max(120, '名称不能超过 120 个字符'),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .min(1, '请输入组织标识')
      .max(64, '标识不能超过 64 个字符')
      .regex(/^[a-z0-9][a-z0-9-]*$/, '只能使用小写字母、数字与短横线，且以字母或数字开头'),
    ownerEmail: z.email('请输入有效邮箱').max(255, '邮箱不能超过 255 个字符'),
  })
  .strict();
export const ownerInvitationInputSchema = z
  .object({
    ownerEmail: z.email('请输入有效邮箱').max(255, '邮箱不能超过 255 个字符'),
  })
  .strict();
export const recoveryRequestSchema = z
  .object({
    userIdentifier: z.string().trim().min(1, '请输入邮箱或用户名').max(255, '不能超过 255 个字符'),
    verifiedReason: z
      .string()
      .trim()
      .min(1, '请填写核验说明')
      .max(500, '核验说明不能超过 500 个字符'),
  })
  .strict();

export type PlatformTenant = z.infer<typeof platformTenantSchema>;
export type PlatformTenantListItem = z.infer<typeof platformTenantListItemSchema>;
export type PlatformTenantList = z.infer<typeof platformTenantListSchema>;
export type OwnerInvitation = z.infer<typeof ownerInvitationSchema>;
export type TenantCreated = z.infer<typeof tenantCreatedSchema>;
export type PlatformAuditList = z.infer<typeof platformAuditListSchema>;
export type ResetLink = z.infer<typeof resetLinkSchema>;
export type CreateTenantInput = z.infer<typeof createTenantSchema>;
export type RecoveryRequestInput = z.infer<typeof recoveryRequestSchema>;
export type PlatformTenantStatus = z.infer<typeof platformTenantStatusSchema>;

export const platformTenantStatusLabels: Record<PlatformTenantStatus, string> = {
  pending: '待领取',
  active: '已启用',
  disabled: '已停用',
};
