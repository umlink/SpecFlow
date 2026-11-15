import { prototypeBundleInfo } from '../prototype-bundle.js';
import { MAX_FILE_BYTES } from '../attachment-limits.js';
import { z } from 'zod';

export const documentTypeSchema = z.enum([
  'requirement',
  'task',
  'defect',
  'iteration',
  'comment',
  'requirement_resource',
]);
export const attachmentListQuerySchema = z
  .object({
    documentType: documentTypeSchema,
    documentId: z.uuidv7(),
  })
  .strict();
export const attachmentVersionSchema = z
  .object({ version: z.coerce.number().int().nonnegative().max(4294967295) })
  .strict();
export const attachmentSchema = z.object({
  prototypeBundle: prototypeBundleInfo.nullable().optional(),
  id: z.uuidv7(),
  originalName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative().max(MAX_FILE_BYTES),
  uploaderId: z.uuidv7(),
  status: z.enum(['temp', 'active']),
  expiresAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  contentPath: z.string(),
  stableReference: z.string(),
});
export const attachmentReferenceSchema = attachmentSchema.extend({
  referenceId: z.uuidv7(),
  referenceType: z.enum(['mount', 'inline']),
});
export const attachmentListSchema = z.object({ items: z.array(attachmentReferenceSchema) });
export const referenceInputSchema = z
  .object({ mountIds: z.array(z.uuidv7()).max(100), markdown: z.string().max(256 * 1024) })
  .strict();
