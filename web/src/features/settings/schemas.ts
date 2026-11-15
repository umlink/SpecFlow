import { z } from 'zod';
import type { operations } from '@/lib/api/schema';
import { tenantMemberSchema } from '@/features/projects/schemas';

const version = z.number().int().nonnegative();
const amount = z
  .string()
  .regex(/^\d{1,4}(\.\d{1,2})?$/, '请输入最多两位小数的正数')
  .refine((value) => Number(value) > 0, '必须大于 0');
const dayAmount = amount.refine((value) => Number(value) <= 24, '不能超过 24');
export const notificationDefaultKeys = [
  'task_assigned',
  'status_changed',
  'comment',
  'mention',
  'due_reminder',
  'requirement_content_changed',
] as const;
export const tenantSettingsSchema = z.object({
  developerAccessEnabled: z.boolean().default(false),
  name: z.string(),
  timezone: z.string(),
  timesheetStepHours: z.string(),
  timesheetDailyMaxHours: z.string(),
  timesheetEditWindowDays: z.number().int(),
  workdays: z.array(z.number().int()),
  standardDailyHours: z.string(),
  notificationDefaults: z.record(z.string(), z.boolean()),
  version,
}) satisfies z.ZodType<
  operations['getTenantSettings']['responses'][200]['content']['application/json']['data']
>;
export const isValidTimezone = (value: string): boolean => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
};
export const tenantSettingsFormSchema = z.object({
  developerAccessEnabled: z.boolean(),
  name: z.string().trim().min(1, '请输入组织名称').max(120, '组织名称不能超过 120 个字符'),
  timezone: z
    .string()
    .trim()
    .min(1, '请选择或填写时区')
    .max(64)
    .refine(isValidTimezone, '请输入有效的 IANA 时区，例如 Asia/Shanghai'),
  timesheetStepHours: dayAmount,
  timesheetDailyMaxHours: dayAmount,
  timesheetEditWindowDays: z.number().int('请输入整数').min(1).max(3650),
  workdays: z.array(z.number().int().min(1).max(7)).min(1, '至少选择一个工作日').max(7),
  standardDailyHours: dayAmount,
  notificationDefaults: z.record(z.string(), z.boolean()),
});
export type TenantSettings = z.infer<typeof tenantSettingsSchema>;
export type TenantSettingsForm = z.infer<typeof tenantSettingsFormSchema>;
export const workdayLabels: { value: number; label: string }[] = [
  { value: 1, label: '周一' },
  { value: 2, label: '周二' },
  { value: 3, label: '周三' },
  { value: 4, label: '周四' },
  { value: 5, label: '周五' },
  { value: 6, label: '周六' },
  { value: 7, label: '周日' },
];
export function settingsPatch(
  settings: TenantSettings,
  values: TenantSettingsForm,
): Omit<TenantSettings, 'version'> & { version: number } {
  return {
    developerAccessEnabled: values.developerAccessEnabled,
    version: settings.version,
    name: values.name.trim(),
    timezone: values.timezone.trim(),
    timesheetStepHours: values.timesheetStepHours,
    timesheetDailyMaxHours: values.timesheetDailyMaxHours,
    timesheetEditWindowDays: values.timesheetEditWindowDays,
    workdays: [...values.workdays].sort((a, b) => a - b),
    standardDailyHours: values.standardDailyHours,
    notificationDefaults: values.notificationDefaults,
  };
}

export const tenantMemberListSchema = z.object({
  items: z.array(tenantMemberSchema),
  total: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
}) satisfies z.ZodType<
  operations['listTenantMembers']['responses'][200]['content']['application/json']['data']
>;
export const memberRoleSchema = z.enum(['owner', 'admin', 'member']);
export const memberStatusSchema = z.enum(['active', 'disabled', 'removed']);
export const invitationListItemSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  type: z.string(),
  status: z.string(),
  expiresAt: z.string(),
}) satisfies z.ZodType<
  operations['listTenantInvitations']['responses'][200]['content']['application/json']['data']['items'][number]
>;
export const invitationListSchema = z.object({
  items: z.array(invitationListItemSchema),
  total: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
}) satisfies z.ZodType<
  operations['listTenantInvitations']['responses'][200]['content']['application/json']['data']
>;
export const invitationCreatedSchema = z.object({
  id: z.uuid(),
  invitationUrl: z.string(),
  expiresAt: z.string(),
}) satisfies z.ZodType<
  operations['createTenantInvitation']['responses'][200]['content']['application/json']['data']
>;
export const invitationEmailSchema = z.object({
  email: z.email('请输入有效邮箱').max(255, '邮箱不能超过 255 个字符'),
});
export type TenantMemberList = z.infer<typeof tenantMemberListSchema>;
export type InvitationListItem = z.infer<typeof invitationListItemSchema>;
export type InvitationList = z.infer<typeof invitationListSchema>;
export type InvitationCreated = z.infer<typeof invitationCreatedSchema>;
export type MemberRole = z.infer<typeof memberRoleSchema>;
export type MemberStatus = z.infer<typeof memberStatusSchema>;
