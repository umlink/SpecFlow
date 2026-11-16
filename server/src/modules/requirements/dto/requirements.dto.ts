import {
  documentFieldsSchema,
  documentResponseSchema,
} from '../../../common/rich-text/rich-text.js';
import { labelIds, labelSummary } from '../../labels/labels.dto.js';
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
export const requirementCreate = z.strictObject({
  documents: documentFieldsSchema(['descriptionMd', 'acceptanceCriteriaMd']),
  labelIds: labelIds.optional(),
  title: z.string().trim().min(1).max(200),
  descriptionMd: markdownSchema.nullable().optional(),
  acceptanceCriteriaMd: markdownSchema.nullable().optional(),
  priority: prioritySchema.default('P2'),
  assigneeId: z.uuid().nullable().optional(),
  iterationId: z.uuid().nullable().optional(),
  attachments: attachmentsSchema.default({ mountIds: [] }),
});
export const requirementPatch = z.strictObject({
  documents: documentFieldsSchema(['descriptionMd', 'acceptanceCriteriaMd']),
  labelIds: labelIds.optional(),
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
    labelId: z.uuidv7().optional(),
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
  labels: z.array(labelSummary).optional(),
  status: requirementStatus,
});
export const requirementResponse = requirementSummary.extend({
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
        labels: true,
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
