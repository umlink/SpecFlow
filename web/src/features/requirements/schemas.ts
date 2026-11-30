import { prioritySchema, requirementStatusSchema } from '@/lib/work-item-definitions';
import { documentsSchema, richDocumentSchema } from '@/lib/rich-text';
import { z } from 'zod';
import type { operations } from '@/lib/api/schema';

const instant = z.iso.datetime({ offset: true });
const count = z.number().int().nonnegative();
const userSummary = z.object({ id: z.uuid(), displayName: z.string() });

export const pageInfoSchema = z.object({
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
});
export const requirementSummarySchema = z.object({
  id: z.uuid(),
  code: z.string(),
  projectId: z.uuid(),
  title: z.string(),
  priority: prioritySchema,
  status: requirementStatusSchema,
  assignee: userSummary.nullable(),
  iterationId: z.uuid().nullable(),
  version: count,
  createdBy: userSummary,
  createdAt: instant,
  updatedAt: instant,
}) satisfies z.ZodType<
  operations['listRequirements']['responses'][200]['content']['application/json']['data']['items'][number]
>;
export const requirementListSchema = z.object({
  items: z.array(requirementSummarySchema),
  total: count,
  pageInfo: pageInfoSchema,
}) satisfies z.ZodType<
  operations['listRequirements']['responses'][200]['content']['application/json']['data']
>;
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
export const changeEntry = z.strictObject({
  revision: z.number().int(),
  actor: z.string(),
  at: z.iso.datetime(),
  fields: z.array(z.string()),
  sourceName: z.string().nullable(),
  action: z.string(),
});
export const requirementDetailSchema = requirementSummarySchema.extend({
  clarifications: z.array(clarification).optional(),
  recentChanges: z.array(changeEntry).optional(),
  documents: documentsSchema,
  descriptionMd: z.string().nullable(),
  acceptanceCriteriaMd: z.string().nullable().default(null),
}) satisfies z.ZodType<
  operations['getRequirement']['responses'][200]['content']['application/json']['data']
>;
export const requirementCommandResultSchema = requirementSummarySchema.pick({
  id: true,
  version: true,
  status: true,
  iterationId: true,
  updatedAt: true,
}) satisfies z.ZodType<
  operations['transitionRequirement']['responses'][200]['content']['application/json']['data']
>;
export const requirementHistorySchema = z.object({
  items: z.array(
    z.object({
      id: z.uuid(),
      fromStatus: z.string().nullable(),
      toStatus: z.string(),
      actor: userSummary,
      createdAt: instant,
    }),
  ),
  total: count,
  pageInfo: pageInfoSchema,
}) satisfies z.ZodType<
  operations['getRequirementHistory']['responses'][200]['content']['application/json']['data']
>;
const optionalReference = z.union([z.literal(''), z.uuid()]);
export const requirementFormSchema = z.object({
  documents: documentsSchema,
  title: z.string().trim().min(1, '请输入标题').max(200, '标题不能超过 200 个字符'),
  descriptionMd: z
    .string()
    .refine(
      (value) => new TextEncoder().encode(value).byteLength <= 100 * 1024,
      '描述不能超过100 KiB',
    ),
  acceptanceCriteriaMd: z
    .string()
    .refine(
      (value) => new TextEncoder().encode(value).byteLength <= 100 * 1024,
      '验收标准不能超过100 KiB',
    ),
  priority: prioritySchema,
  assigneeId: optionalReference,
  iterationId: optionalReference,
});
export const requirementTaskSummarySchema = z.object({
  counts: z.object({
    todo: count,
    in_progress: count,
    blocked: count,
    done: count,
    cancelled: count,
  }),
  dataAsOf: instant,
}) satisfies z.ZodType<
  operations['getRequirementTaskSummary']['responses'][200]['content']['application/json']['data']
>;
export type RequirementStatus = z.infer<typeof requirementStatusSchema>;
export type RequirementPriority = z.infer<typeof prioritySchema>;
export type RequirementTaskSummary = z.infer<typeof requirementTaskSummarySchema>;
export type RequirementSummary = z.infer<typeof requirementSummarySchema>;
export type RequirementList = z.infer<typeof requirementListSchema>;
export type RequirementDetail = z.infer<typeof requirementDetailSchema>;
export type RequirementCommandResult = z.infer<typeof requirementCommandResultSchema>;
export const requirementUpdateResultSchema = requirementSummarySchema
  .pick({
    id: true,
    version: true,
    updatedAt: true,
  })
  .extend({
    ...requirementDetailSchema
      .pick({
        title: true,
        priority: true,
        assignee: true,
        descriptionMd: true,
        acceptanceCriteriaMd: true,
      })
      .partial().shape,
    acceptanceCriteriaMd: z.string().nullable().optional(),
    documents: z.record(z.string(), richDocumentSchema.nullable()).optional(),
  }) satisfies z.ZodType<
  operations['updateRequirement']['responses'][200]['content']['application/json']['data']
>;
export type RequirementUpdateResult = z.infer<typeof requirementUpdateResultSchema>;
export type RequirementWriteResult =
  RequirementDetail | RequirementCommandResult | RequirementUpdateResult;
export type RequirementHistory = z.infer<typeof requirementHistorySchema>;
export type RequirementFormValues = z.infer<typeof requirementFormSchema>;

export { prioritySchema, requirementStatusSchema };
