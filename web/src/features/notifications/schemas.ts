import { z } from 'zod';
import type { operations } from '@/lib/api/schema';

const count = z.number().int().nonnegative();
const instant = z.iso.datetime({ offset: true });
export const notificationTypeSchema = z.enum([
  'task_assigned',
  'defect_assigned',
  'status_changed',
  'defect_status_changed',
  'comment',
  'mention',
  'due_reminder',
  'requirement_content_changed',
]);
export const notificationDocumentTypeSchema = z.enum(['requirement', 'task', 'defect', 'comment']);
export const notificationItemSchema = z.object({
  id: z.uuid(),
  type: notificationTypeSchema,
  available: z.boolean(),
  title: z.string().nullable(),
  body: z.string().nullable(),
  target: z
    .object({
      projectId: z.uuid(),
      documentType: notificationDocumentTypeSchema,
      documentId: z.uuid(),
      parent: z
        .object({ documentType: z.enum(['requirement', 'task', 'defect']), documentId: z.uuid() })
        .optional(),
    })
    .nullable(),
  readAt: instant.nullable(),
  createdAt: instant,
}) satisfies z.ZodType<
  operations['listNotifications']['responses'][200]['content']['application/json']['data']['items'][number]
>;
export const notificationListSchema = z.object({
  items: z.array(notificationItemSchema),
  total: count,
  pageInfo: z.object({ nextCursor: z.string().nullable(), hasMore: z.boolean() }),
}) satisfies z.ZodType<
  operations['listNotifications']['responses'][200]['content']['application/json']['data']
>;
export const unreadCountSchema = z.object({
  count,
}) satisfies z.ZodType<
  operations['getNotificationUnreadCount']['responses'][200]['content']['application/json']['data']
>;
export const notificationPreferencesSchema = z.object({
  task_assigned: z.boolean(),
  defect_assigned: z.boolean(),
  status_changed: z.boolean(),
  defect_status_changed: z.boolean(),
  comment: z.boolean(),
  mention: z.boolean(),
  due_reminder: z.boolean(),
  requirement_content_changed: z.boolean(),
}) satisfies z.ZodType<
  operations['getNotificationPreferences']['responses'][200]['content']['application/json']['data']
>;
export type NotificationItem = z.infer<typeof notificationItemSchema>;
export type NotificationList = z.infer<typeof notificationListSchema>;
export type NotificationType = z.infer<typeof notificationTypeSchema>;
export type NotificationPreferences = z.infer<typeof notificationPreferencesSchema>;
