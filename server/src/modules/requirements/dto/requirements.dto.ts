import {
  documentFieldsSchema,
  documentResponseSchema,
} from '../../../common/rich-text/rich-text.js';
import { z } from 'zod';
import {
  prioritySchema,
  markdownSchema,
  attachmentsSchema,
  commonResponse,
  pageQuery,
} from '../../work-items/work-item.dto.js';
import { requirementStatus } from '../../work-items/work-item-status.js';
import { businessCodeSchema } from '../../work-items/business-code.js';
export { requirementStatus } from '../../work-items/work-item-status.js';
export const clarification = z.strictObject({
  id: z.uuid(),
  question: z.string(),
  source: z.enum(['development', 'testing']),
  raisedBy: z.uuid(),
  raisedAt: z.iso.datetime(),
  decision: z.string().nullable(),
  confirmedBy: z.uuid().nullable(),
  confirmedAt: z.iso.datetime().nullable(),
  prdVersion: z.number().int().nonnegative().nullable(),
});
export const confirmedClarification = clarification
  .pick({ id: true, question: true })
  .extend({ decision: z.string() });

export function readConfirmedClarifications(value: unknown) {
  return z
    .array(clarification)
    .parse(value ?? [])
    .flatMap(({ id, question, decision }) =>
      decision === null ? [] : [{ id, question, decision }],
    );
}

export const changeEntry = z.strictObject({
  revision: z.number().int(),
  actor: z.string(),
  at: z.iso.datetime(),
  fields: z.array(z.string()),
  sourceName: z.string().nullable(),
  action: z.string(),
});
export const requirementCreate = z.strictObject({
  documents: documentFieldsSchema(['descriptionMd', 'acceptanceCriteriaMd']),
  title: z.string().trim().min(1).max(200),
  descriptionMd: markdownSchema.nullable().optional(),
  acceptanceCriteriaMd: markdownSchema.nullable().optional(),
  priority: prioritySchema.default('P2'),
  assigneeId: z.uuid().nullable().optional(),
  iterationId: z.uuid().nullable().optional(),
  attachments: attachmentsSchema.default({ mountIds: [] }),
});
export const requirementPatch = z.strictObject({
  clarification: z
    .discriminatedUnion('action', [
      z.strictObject({
        action: z.literal('raise'),
        question: z.string().trim().min(1).max(2000),
        source: z.enum(['development', 'testing']),
      }),
      z.strictObject({
        action: z.literal('confirm'),
        id: z.uuid(),
        decision: z.string().trim().min(1).max(2000),
        prdVersion: z.number().int().nonnegative(),
      }),
    ])
    .optional(),
  documents: documentFieldsSchema(['descriptionMd', 'acceptanceCriteriaMd']),
  version: z.number().int().nonnegative(),
  title: z.string().trim().min(1).max(200).optional(),
  descriptionMd: markdownSchema.nullable().optional(),
  acceptanceCriteriaMd: markdownSchema.nullable().optional(),
  priority: prioritySchema.optional(),
  assigneeId: z.uuid().nullable().optional(),
  attachments: attachmentsSchema.optional(),
});
export const requirementQuery = z
  .strictObject({
    ...pageQuery,
    q: z.string().trim().max(100).optional(),
    code: businessCodeSchema.optional(),
    status: requirementStatus.optional(),
    priority: prioritySchema.optional(),
    assigneeId: z.uuid().optional(),
    unassigned: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
    iterationId: z.uuid().optional(),
    unplanned: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
  })
  .refine(
    (value) => !(value.unplanned && value.iterationId) && !(value.unassigned && value.assigneeId),
    'Conflicting filters',
  );
export const requirementSummary = z.strictObject({
  ...commonResponse,
  status: requirementStatus,
});
export const requirementResponse = requirementSummary.extend({
  clarifications: z.array(clarification).optional(),
  recentChanges: z.array(changeEntry).optional(),
  documents: documentResponseSchema,
  descriptionMd: z.string().nullable(),
  acceptanceCriteriaMd: z.string().nullable().default(null),
});
/** Only fields written by this PATCH are present; null documents explicitly clear old JSON. */
export const requirementUpdateResult = requirementSummary
  .pick({ id: true, version: true, updatedAt: true })
  .extend({
    ...requirementResponse
      .pick({
        title: true,
        priority: true,
        assignee: true,
        descriptionMd: true,
        acceptanceCriteriaMd: true,
      })
      .partial().shape,
    acceptanceCriteriaMd: z.string().nullable().optional(),
    documents: documentFieldsSchema(['descriptionMd', 'acceptanceCriteriaMd']),
  });
export const requirementList = z.strictObject({
  items: z.array(requirementSummary),
  total: z.number().int().nonnegative(),
  pageInfo: z.strictObject({ nextCursor: z.string().nullable(), hasMore: z.boolean() }),
});
export const requirementTaskSummary = z.strictObject({
  counts: z.strictObject({
    todo: z.number().int().nonnegative(),
    in_progress: z.number().int().nonnegative(),
    blocked: z.number().int().nonnegative(),
    done: z.number().int().nonnegative(),
    cancelled: z.number().int().nonnegative(),
  }),
  dataAsOf: z.iso.datetime(),
});
