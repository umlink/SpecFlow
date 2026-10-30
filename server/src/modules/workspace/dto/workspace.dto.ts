import { notificationTypeSchema } from '../../notifications/notification-event.js';
export { notificationTypeSchema } from '../../notifications/notification-event.js';
import { z } from 'zod';
import { Prisma } from '@prisma/client';

export const uuidSchema = z.uuid();
export const versionSchema = z.number().int().min(0).max(4294967295);
export const versionBodySchema = z.strictObject({ version: versionSchema });
export const paginationSchema = z.strictObject({
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export const createTenantSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9][a-z0-9-]*$/),
  ownerEmail: z.string().trim().toLowerCase().email().max(255),
});
export const inviteSchema = z.strictObject({
  email: z.string().trim().toLowerCase().email().max(255),
});
export const ownerInvitationSchema = z.strictObject({
  ownerEmail: z.string().trim().toLowerCase().email().max(255),
  version: versionSchema,
});
export const tokenBodySchema = z.strictObject({ token: z.string().min(32).max(256) });
export const emptySchema = z.strictObject({});
export const roleSchema = z.strictObject({ role: z.enum(['admin', 'member']) });
export const memberActionSchema = z.strictObject({ confirmUnassign: z.boolean().optional() });
export const transferSchema = z.strictObject({ targetUserId: z.uuid(), version: versionSchema });
export const switchTenantSchema = z.strictObject({ tenantId: z.uuid() });
export const invitationQuerySchema = paginationSchema;
export const memberQuerySchema = z.strictObject({
  ...paginationSchema.shape,
  status: z.enum(['active', 'disabled', 'removed']).optional(),
  role: z.enum(['owner', 'admin', 'member']).optional(),
});
const amount = z
  .string()
  .regex(/^\d{1,4}(\.\d{1,2})?$/)
  .refine((value) => new Prisma.Decimal(value).gt(0));
const dayAmount = amount.refine((value) => new Prisma.Decimal(value).lte(24));
export const settingsPatchSchema = z.strictObject({
  developerAccessEnabled: z.boolean().optional(),
  version: versionSchema,
  name: z.string().trim().min(1).max(120).optional(),
  timezone: z
    .string()
    .min(1)
    .max(64)
    .refine((value) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: value });
        return true;
      } catch {
        return false;
      }
    })
    .optional(),
  riskOverloadTaskCount: z.number().int().min(1).max(1000000).optional(),
  riskOverloadHours: amount.optional(),
  riskDueSoonDays: z.number().int().min(0).max(3650).optional(),
  riskCompletionThreshold: z
    .string()
    .regex(/^(0(\.\d{1,4})?|1(\.0{1,4})?)$/)
    .optional(),
  riskOvertimeMultiplier: z
    .string()
    .regex(/^\d(\.\d{1,2})?$/)
    .refine((value) => new Prisma.Decimal(value).gt(1))
    .optional(),
  timesheetStepHours: dayAmount.optional(),
  timesheetDailyMaxHours: dayAmount.optional(),
  timesheetEditWindowDays: z.number().int().min(1).max(3650).optional(),
  workdays: z
    .array(z.number().int().min(1).max(7))
    .max(7)
    .refine((value) => new Set(value).size === value.length)
    .optional(),
  standardDailyHours: dayAmount.optional(),
  notificationDefaults: z.partialRecord(notificationTypeSchema, z.boolean()).optional(),
});
export const tenantSchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  status: z.enum(['pending', 'active', 'disabled']),
  ownerUserId: z.uuid().nullable(),
  activatedAt: z.string().nullable(),
  version: versionSchema,
});
export const invitationResponseSchema = z.strictObject({
  id: z.uuid(),
  invitationUrl: z.string(),
  expiresAt: z.string(),
});
export const invitationListItemSchema = z.strictObject({
  id: z.uuid(),
  email: z.string(),
  type: z.string(),
  status: z.string(),
  expiresAt: z.string(),
});
export const tenantCreatedSchema = z.strictObject({
  tenant: tenantSchema,
  invitation: invitationResponseSchema,
});
export const platformTenantListSchema = z.strictObject({
  items: z.array(
    tenantSchema.extend({ usage: z.strictObject({ month: z.string(), totalTokens: z.string() }) }),
  ),
  total: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
});
export const memberSchema = z.strictObject({
  id: z.uuid(),
  userId: z.uuid(),
  role: z.string(),
  status: z.string(),
  displayName: z.string(),
  email: z.string(),
  username: z.string(),
});
export const invitationInspectSchema = z.strictObject({
  type: z.string(),
  tenantName: z.string(),
  expiresAt: z.string(),
  availability: z.enum(['available', 'used', 'revoked', 'expired', 'tenant_unavailable']),
});
export const settingsResponseSchema = z.strictObject({
  developerAccessEnabled: z.boolean(),
  name: z.string(),
  timezone: z.string(),
  riskOverloadTaskCount: z.number().int(),
  riskOverloadHours: z.string(),
  riskDueSoonDays: z.number().int(),
  riskCompletionThreshold: z.string(),
  riskOvertimeMultiplier: z.string(),
  timesheetStepHours: z.string(),
  timesheetDailyMaxHours: z.string(),
  timesheetEditWindowDays: z.number().int(),
  workdays: z.array(z.number().int()),
  standardDailyHours: z.string(),
  notificationDefaults: z.record(z.string(), z.boolean()),
  version: versionSchema,
});
export const accessTokenSchema = z.strictObject({
  accessToken: z.string(),
  expiresIn: z.number().int(),
});
export type CreateTenant = z.infer<typeof createTenantSchema>;
export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

export const memberListSchema = z.strictObject({
  items: z.array(memberSchema),
  total: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
});
export const invitationListSchema = z.strictObject({
  items: z.array(invitationListItemSchema),
  total: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
});
export type MemberQuery = z.infer<typeof memberQuerySchema>;
export type InvitationQuery = z.infer<typeof invitationQuerySchema>;
