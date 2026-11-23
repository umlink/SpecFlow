import {
  documentFieldsSchema,
  documentResponseSchema,
} from '../../../common/rich-text/rich-text.js';
import { labelIds, labelSummary } from '../../labels/labels.dto.js';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import {
  prioritySchema,
  markdownSchema,
  dateSchema,
  attachmentsSchema,
  commonResponse,
  pageQuery,
} from '../../work-items/work-item.dto.js';
import { taskStatus } from '../../work-items/work-item-status.js';
import { businessCodeSchema } from '../../work-items/business-code.js';
export { taskStatus } from '../../work-items/work-item-status.js';
const estimate = z
  .string()
  .regex(/^(0|[1-9]\d{0,3})(\.\d{1,2})?$/)
  .refine((value) => new Prisma.Decimal(value).greaterThan(0), 'Estimate must be positive');
export const taskCreate = z.strictObject({
  documents: documentFieldsSchema(['descriptionMd']),
  parentTaskId: z.uuidv7().optional(),
  labelIds: labelIds.optional(),
  title: z.string().trim().min(1).max(200),
  descriptionMd: markdownSchema.nullable().optional(),
  priority: prioritySchema.default('P2'),
  assigneeId: z.uuid().nullable().optional(),
  requirementId: z.uuid().nullable().optional(),
  iterationId: z.uuid().nullable().optional(),
  estimateHours: estimate.nullable().optional(),
  dueDate: dateSchema.nullable().optional(),
  attachments: attachmentsSchema.default({ mountIds: [] }),
  confirmCompletedRequirement: z.boolean().optional(),
});
export const taskPatch = z.strictObject({
  documents: documentFieldsSchema(['descriptionMd']),
  labelIds: labelIds.optional(),
  version: z.number().int().nonnegative(),
  title: z.string().trim().min(1).max(200).optional(),
  descriptionMd: markdownSchema.nullable().optional(),
  priority: prioritySchema.optional(),
  assigneeId: z.uuid().nullable().optional(),
  requirementId: z.uuid().nullable().optional(),
  iterationId: z.uuid().nullable().optional(),
  estimateHours: estimate.nullable().optional(),
  dueDate: dateSchema.nullable().optional(),
  attachments: attachmentsSchema.optional(),
  confirmCompletedRequirement: z.boolean().optional(),
});
export const taskQuery = z
  .strictObject({
    ...pageQuery,
    labelId: z.uuidv7().optional(),
    parentTaskId: z.uuidv7().optional(),
    code: businessCodeSchema.optional(),
    status: taskStatus.optional(),
    priority: prioritySchema.optional(),
    assigneeId: z.uuid().optional(),
    unassigned: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
    requirementId: z.uuid().optional(),
    unlinked: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
    iterationId: z.uuid().optional(),
    unplanned: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
    dueFrom: dateSchema.optional(),
    dueTo: dateSchema.optional(),
  })
  .refine(
    (value) =>
      !(value.unplanned && value.iterationId) &&
      !(value.unassigned && value.assigneeId) &&
      !(value.unlinked && value.requirementId) &&
      (!value.dueFrom || !value.dueTo || value.dueFrom <= value.dueTo),
    'Conflicting filters',
  );
export const taskSummary = z.strictObject({
  ...commonResponse,
  assignee: commonResponse.assignee
    .unwrap()
    .extend({ avatarUrl: z.string().max(500).nullable().optional() })
    .nullable(),
  parentTaskId: z.uuid().nullable().optional(),
  labels: z.array(labelSummary).optional(),
  status: taskStatus,
  requirementId: z.uuid().nullable(),
  estimateHours: z.string().nullable(),
  dueDate: z.string().nullable(),
});
export const taskResponse = taskSummary.extend({
  documents: documentResponseSchema,
  descriptionMd: z.string().nullable(),
  blockedReason: z.string().nullable(),
});
/** Writes return only the fields needed to reconcile the caller's existing task. */
export const taskWriteResult = taskResponse
  .pick({
    title: true,
    priority: true,
    assignee: true,
    requirementId: true,
    iterationId: true,
    estimateHours: true,
    dueDate: true,
    labels: true,
    documents: true,
    descriptionMd: true,
    status: true,
    blockedReason: true,
  })
  .partial()
  .extend(taskResponse.pick({ id: true, version: true, updatedAt: true }).shape);
export type TaskWriteResult = z.infer<typeof taskWriteResult>;
export const taskStateResult = taskWriteResult
  .pick({
    id: true,
    version: true,
    updatedAt: true,
    status: true,
    iterationId: true,
    blockedReason: true,
  })
  .required();
export const taskList = z.strictObject({
  items: z.array(
    taskSummary.extend({
      requirement: z
        .strictObject({ code: businessCodeSchema, title: z.string() })
        .nullable()
        .optional(),
    }),
  ),
  total: z.number().int().nonnegative(),
  pageInfo: z.strictObject({ nextCursor: z.string().nullable(), hasMore: z.boolean() }),
});
export type TaskCreate = z.infer<typeof taskCreate>;
export type TaskResponse = z.infer<typeof taskResponse>;

export const childTasksResponse = z.strictObject({
  items: z.array(taskSummary).max(100),
  total: z.number().int(),
  completed: z.number().int(),
  cancelled: z.number().int(),
  estimateHours: z.string(),
  actualHours: z.string(),
  cancelledActualHours: z.string(),
  parentActualHours: z.string(),
});
