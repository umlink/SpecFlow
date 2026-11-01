import { z } from 'zod';
import { projectDocumentTypeSchema } from '../../../common/dto/document-types.js';
import {
  markdownSchema,
  attachmentsSchema,
  pageQuery,
  userSummary,
} from '../../work-items/work-item.dto.js';

export const commentSourceSchema = projectDocumentTypeSchema;
export const commentsQuery = z.strictObject({
  documentType: commentSourceSchema,
  documentId: z.uuid(),
  ...pageQuery,
});
export const commentCreate = z.strictObject({
  documentType: commentSourceSchema,
  documentId: z.uuid(),
  bodyMd: markdownSchema.default(''),
  mentions: z.array(z.uuid()).max(100).default([]),
  attachments: attachmentsSchema.default({ mountIds: [] }),
});
export const commentPatch = z
  .strictObject({
    version: z.number().int().nonnegative(),
    bodyMd: markdownSchema.optional(),
    mentions: z.array(z.uuid()).max(100).optional(),
    attachments: attachmentsSchema.optional(),
  })
  .refine(
    (input) => input.bodyMd !== undefined || input.attachments !== undefined,
    'A content change is required.',
  );
export const commentDelete = z.strictObject({ version: z.coerce.number().int().nonnegative() });
export const commentResponse = z.strictObject({
  id: z.uuid(),
  projectId: z.uuid(),
  documentType: commentSourceSchema,
  documentId: z.uuid(),
  author: userSummary,
  bodyMd: z.string(),
  mentions: z.array(userSummary),
  attachments: attachmentsSchema,
  version: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export const commentsResponse = z.strictObject({
  items: z.array(commentResponse),
  total: z.number().int().nonnegative(),
  pageInfo: z.strictObject({ nextCursor: z.string().nullable(), hasMore: z.boolean() }),
});
