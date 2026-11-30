import { z } from 'zod';
import { confirmedClarification } from './requirements.dto.js';

export const sourceEntrySchema = z.strictObject({
  resourceId: z.uuid(),
  kind: z.enum(['prd', 'prototype']),
  name: z.string().max(200),
  attachmentId: z.uuid().nullable(),
  contentRevision: z.number().int().nonnegative(),
  sha256: z.string().length(64).nullable(),
  mimeType: z.string().nullable().optional(),
  originalName: z.string().nullable().optional(),
});
export const snapshotSchema = z
  .object({
    schemaVersion: z.literal(1),
    contentChangeRevision: z.number().int().nonnegative(),
    requirement: z.strictObject({
      title: z.string(),
      descriptionMd: z.string().nullable(),
      acceptanceCriteriaMd: z.string().nullable(),
      confirmedClarifications: z.array(confirmedClarification).optional(),
    }),
    sources: z.array(sourceEntrySchema),
  })
  .passthrough();

export const contentChange = z.strictObject({
  id: z.uuid(),
  revision: z.number().int().nonnegative(),
  sourceKind: z.enum(['requirement', 'prd', 'prototype']),
  resourceId: z.uuid().nullable(),
  sourceName: z.string().nullable(),
  action: z.enum(['update', 'add', 'replace', 'delete']),
  changedFields: z.array(z.string()),
  createdAt: z.iso.datetime(),
});
export const contentChangeContext = z.strictObject({
  latestChangeRevision: z.number().int().nonnegative(),
  currentSourceSnapshotId: z.uuid().nullable(),
  changeNotice: z
    .strictObject({
      fromRevision: z.number().int().nonnegative(),
      toRevision: z.number().int().nonnegative(),
      changes: z.array(contentChange),
    })
    .nullable(),
});
export const contentChangeRead = z.strictObject({ revision: z.number().int().nonnegative() });
export const sourceSnapshotResponse = z.strictObject({
  snapshotId: z.uuid(),
  contentHash: z.string(),
  legacy: z.boolean(),
  contentChangeRevision: z.number().int().nonnegative().nullable(),
  requirement: snapshotSchema.shape.requirement.nullable(),
  sources: z.array(sourceEntrySchema),
});
export const sourceHistoryResponse = z.strictObject({
  latestChangeRevision: z.number().int().nonnegative(),
  fromRevision: z.number().int().nonnegative(),
  toRevision: z.number().int().nonnegative(),
  items: z.array(contentChange),
  pageInfo: z.strictObject({
    hasMore: z.boolean(),
    nextAfterRevision: z.number().int().nullable(),
  }),
});
