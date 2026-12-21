import { z } from 'zod';
import { projectMemberRoles } from '../../access/project-permissions.js';
import { calendarDate } from '../../../common/utils/calendar.js';
const date = z.string().refine((value) => {
  try {
    calendarDate(value);
    return true;
  } catch {
    return false;
  }
}, 'Invalid calendar date');
const fields = {
  name: z.string().trim().min(1).max(120),
  description: z.string().max(20000).nullable().optional(),
  startDate: date.nullable().optional(),
  endDate: date.nullable().optional(),
};
export const projectCreateSchema = z.strictObject({
  ...fields,
  key: z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,15}$/),
});
export const projectPatchSchema = z.strictObject({
  name: fields.name.optional(),
  description: fields.description,
  startDate: fields.startDate,
  endDate: fields.endDate,
  version: z.number().int().nonnegative(),
});
export const versionSchema = z.strictObject({ version: z.number().int().nonnegative() });
export const transferSchema = versionSchema.extend({ targetUserId: z.uuid() });
export const addMemberSchema = z.strictObject({ userId: z.uuid() });
export const memberRoleSchema = versionSchema.extend({
  role: z.enum([projectMemberRoles.admin, projectMemberRoles.member]),
});
export const removeMemberSchema = z.strictObject({
  confirmUnassign: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});
export const listSchema = z.strictObject({
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['active', 'archived']).default('active'),
});
export const candidatesSchema = z.strictObject({
  q: z.string().max(100).default(''),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export const projectResponseSchema = z.strictObject({
  canManage: z.boolean().optional(),
  canGovern: z.boolean().optional(),
  canManageWebhook: z.boolean().optional(),
  id: z.uuid(),
  key: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  status: z.string(),
  leader: z.strictObject({
    id: z.uuid(),
    displayName: z.string(),
    avatarUrl: z.string().max(500).nullable().optional(),
  }),
  version: z.number().int(),
});
export const memberResponseSchema = z.strictObject({
  id: z.uuid(),
  userId: z.uuid(),
  displayName: z.string(),
  role: z.string(),
  status: z.string(),
  joinedAt: z.string(),
});
export const projectListSchema = z.strictObject({
  items: z.array(projectResponseSchema),
  total: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
});
export const memberListSchema = z.strictObject({
  items: z.array(memberResponseSchema),
  total: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
});
export const managedMemberResponseSchema = memberResponseSchema.extend({
  username: z.string(),
  avatarUrl: z.string().max(500).nullable(),
  accountStatus: z.string(),
});
export const managedMemberListSchema = memberListSchema.extend({
  items: z.array(managedMemberResponseSchema),
});
export const emptyResultSchema = z.strictObject({});
export type ProjectCreate = z.infer<typeof projectCreateSchema>;
export type ProjectPatch = z.infer<typeof projectPatchSchema>;
export type ProjectResponse = z.infer<typeof projectResponseSchema>;
