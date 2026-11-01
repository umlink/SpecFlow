import { z } from 'zod';
import type { operations } from '@/lib/api/schema';

const instant = z.iso.datetime({ offset: true });
const count = z.number().int().nonnegative();
const userSummary = z.object({ id: z.uuid(), displayName: z.string() });
export const documentTypeSchema = z.enum(['requirement', 'task', 'defect']);
/** Attachments also mount on iterations; comments do not (server contract). */
export const attachmentDocumentTypeSchema = z.enum(['requirement', 'task', 'iteration']);
export const pageInfoSchema = z.object({
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
});
export const commentSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  documentType: documentTypeSchema,
  documentId: z.uuid(),
  author: userSummary,
  bodyMd: z.string(),
  mentions: z.array(userSummary),
  attachments: z.object({ mountIds: z.array(z.uuid()) }),
  version: count,
  createdAt: instant,
  updatedAt: instant,
}) satisfies z.ZodType<
  operations['listComments']['responses'][200]['content']['application/json']['data']['items'][number]
>;
export const commentListSchema = z.object({
  items: z.array(commentSchema),
  total: count,
  pageInfo: pageInfoSchema,
}) satisfies z.ZodType<
  operations['listComments']['responses'][200]['content']['application/json']['data']
>;
export const attachmentSchema = z.object({
  id: z.uuid(),
  originalName: z.string(),
  mimeType: z.string(),
  sizeBytes: count,
  uploaderId: z.string(),
  status: z.enum(['temp', 'active']),
  expiresAt: instant.nullable(),
  createdAt: instant,
  contentPath: z.string(),
  stableReference: z.string(),
});
export const attachmentReferenceSchema = attachmentSchema.extend({
  referenceId: z.uuid(),
  referenceType: z.enum(['mount', 'inline']),
}) satisfies z.ZodType<
  operations['listAttachments']['responses'][200]['content']['application/json']['data']['items'][number]
>;
export const attachmentListSchema = z.object({
  items: z.array(attachmentReferenceSchema),
}) satisfies z.ZodType<
  operations['listAttachments']['responses'][200]['content']['application/json']['data']
>;
export type DocumentType = z.infer<typeof documentTypeSchema>;
export type AttachmentDocumentType = z.infer<typeof attachmentDocumentTypeSchema>;
export type DocumentComment = z.infer<typeof commentSchema>;
export type DocumentCommentList = z.infer<typeof commentListSchema>;
export type DocumentAttachment = z.infer<typeof attachmentReferenceSchema>;
