import { notificationDocumentType } from '../notification-event.js';
import { z } from 'zod';
import { notificationTypeSchema } from '../notification-event.js';

export const notificationQuerySchema = z.strictObject({
  type: notificationTypeSchema.optional(),
  unread: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  cursor: z.string().max(2048).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export const notificationItemSchema = z.object({
  id: z.uuid(),
  type: notificationTypeSchema,
  available: z.boolean(),
  title: z.string().nullable(),
  body: z.string().nullable(),
  target: z
    .object({
      projectId: z.uuid(),
      documentType: notificationDocumentType,
      documentId: z.uuid(),
      parent: z
        .object({ documentType: z.enum(['requirement', 'task', 'defect']), documentId: z.uuid() })
        .optional(),
    })
    .nullable(),
  readAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export const notificationListSchema = z.object({
  items: z.array(notificationItemSchema),
  total: z.number().int().nonnegative(),
  pageInfo: z.object({ nextCursor: z.string().nullable(), hasMore: z.boolean() }),
});
export const unreadCountSchema = z.object({ count: z.number().int().nonnegative() });
export const notificationPreferencesSchema = z.strictObject({
  task_assigned: z.boolean(),
  defect_assigned: z.boolean(),
  status_changed: z.boolean(),
  defect_status_changed: z.boolean(),
  comment: z.boolean(),
  mention: z.boolean(),
  due_reminder: z.boolean(),
  requirement_content_changed: z.boolean(),
});
