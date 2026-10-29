import { z } from 'zod';
import type { operations } from '@/lib/api/schema';

const instant = z.iso.datetime({ offset: true });
const count = z.number().int().nonnegative();
const userSummary = z.object({ id: z.uuid(), displayName: z.string() });
export const requirementStatusSchema = z.enum([
  'draft',
  'confirmed',
  'in_progress',
  'done',
  'cancelled',
]);
export const prioritySchema = z.enum(['P0', 'P1', 'P2', 'P3']);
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
  hasCloseSnapshot: z.boolean(),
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
export const requirementDetailSchema = requirementSummarySchema.extend({
  descriptionMd: z.string().nullable(),
}) satisfies z.ZodType<
  operations['getRequirement']['responses'][200]['content']['application/json']['data']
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
export const iterationOptionSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  status: z.enum(['planned', 'active', 'completed']),
  plannedStartDate: z.string(),
  plannedEndDate: z.string(),
  actualStartedAt: instant.nullable(),
  actualEndedAt: instant.nullable(),
  version: count,
  currentExecution: z
    .object({
      startedAt: instant,
      endedAt: instant.nullable(),
      closeSeq: z.number().int().nullable(),
    })
    .nullable(),
  requirementCount: count,
  taskCount: count,
}) satisfies z.ZodType<
  operations['listIterations']['responses'][200]['content']['application/json']['data']['items'][number]
>;
export const iterationListSchema = z.object({
  items: z.array(iterationOptionSchema),
  total: count,
  offset: count,
  limit: count,
}) satisfies z.ZodType<
  operations['listIterations']['responses'][200]['content']['application/json']['data']
>;
const optionalReference = z.union([z.literal(''), z.uuid()]);
export const requirementFormSchema = z.object({
  title: z.string().trim().min(1, '请输入标题').max(200, '标题不能超过 200 个字符'),
  descriptionMd: z.string().max(100 * 1024, '描述超出长度限制'),
  priority: prioritySchema,
  assigneeId: optionalReference,
  iterationId: optionalReference,
});
export type RequirementStatus = z.infer<typeof requirementStatusSchema>;
export type RequirementPriority = z.infer<typeof prioritySchema>;
export type RequirementSummary = z.infer<typeof requirementSummarySchema>;
export type RequirementList = z.infer<typeof requirementListSchema>;
export type RequirementDetail = z.infer<typeof requirementDetailSchema>;
export type RequirementHistory = z.infer<typeof requirementHistorySchema>;
export type IterationOption = z.infer<typeof iterationOptionSchema>;
export type RequirementFormValues = z.infer<typeof requirementFormSchema>;
