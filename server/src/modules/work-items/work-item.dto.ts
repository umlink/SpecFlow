import { z } from 'zod';
import { calendarDate } from '../../common/utils/calendar.js';
import { businessCodeSchema } from './business-code.js';
export const prioritySchema = z.enum(['P0', 'P1', 'P2', 'P3']);
export const markdownSchema = z
  .string()
  .refine((value) => Buffer.byteLength(value, 'utf8') <= 100 * 1024, 'Markdown is too large.');
export const dateSchema = z.string().refine((value) => {
  try {
    calendarDate(value);
    return true;
  } catch {
    return false;
  }
}, 'Invalid calendar date');
export const attachmentsSchema = z.strictObject({ mountIds: z.array(z.uuid()).max(100) });
export const userSummary = z.strictObject({ id: z.uuid(), displayName: z.string() });
export const commonResponse = {
  id: z.uuid(),
  code: businessCodeSchema,
  projectId: z.uuid(),
  title: z.string(),
  priority: prioritySchema,
  assignee: userSummary.nullable(),
  iterationId: z.uuid().nullable(),
  hasCloseSnapshot: z.boolean(),
  version: z.number().int().nonnegative(),
  createdBy: userSummary,
  createdAt: z.string(),
  updatedAt: z.string(),
};
export const pageQuery = {
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().max(2048).optional(),
};
export const historyQuery = z.strictObject(pageQuery);
export const historyItem = z.strictObject({
  id: z.uuid(),
  fromStatus: z.string().nullable(),
  toStatus: z.string(),
  actor: userSummary,
  createdAt: z.string(),
});
export const historyResponse = z.strictObject({
  items: z.array(historyItem),
  total: z.number().int().nonnegative(),
  pageInfo: z.strictObject({ nextCursor: z.string().nullable(), hasMore: z.boolean() }),
});
export const versionBody = z.strictObject({ version: z.number().int().nonnegative() });
export const deleteQuery = z.strictObject({ version: z.coerce.number().int().nonnegative() });
