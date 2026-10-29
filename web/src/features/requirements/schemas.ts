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
export const commentSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  documentType: z.enum(['requirement', 'task']),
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
export type RequirementComment = z.infer<typeof commentSchema>;
export type RequirementCommentList = z.infer<typeof commentListSchema>;
export type RequirementAttachment = z.infer<typeof attachmentReferenceSchema>;
export type IterationOption = z.infer<typeof iterationOptionSchema>;
export type RequirementFormValues = z.infer<typeof requirementFormSchema>;
