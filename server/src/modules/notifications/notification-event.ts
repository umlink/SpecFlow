import { z } from 'zod';

export const notificationTypeSchema = z.enum([
  'task_assigned',
  'defect_assigned',
  'status_changed',
  'defect_status_changed',
  'comment',
  'mention',
  'due_reminder',
  'weekly_report',
  'requirement_content_changed',
]);
export type NotificationType = z.infer<typeof notificationTypeSchema>;
export const notificationDocumentType = z.enum([
  'requirement',
  'task',
  'defect',
  'comment',
  'weekly_report',
]);
export const notificationEventSchema = z.strictObject({
  eventId: z.string().min(1).max(160),
  tenantId: z.uuid(),
  projectId: z.uuid(),
  type: notificationTypeSchema,
  documentType: notificationDocumentType,
  documentId: z.uuid(),
  title: z.string().max(200),
  body: z.string().max(500).optional(),
  actorId: z.uuid().nullable(),
  recipientIds: z.array(z.uuid()).max(300),
  mentionIds: z.array(z.uuid()).max(300).optional(),
});
export type NotificationEvent = z.infer<typeof notificationEventSchema>;
