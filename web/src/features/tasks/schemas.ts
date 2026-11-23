import {
  prioritySchema as taskPrioritySchema,
  taskStatusSchema,
} from '@/lib/work-item-definitions';
import { documentsSchema } from '@/lib/rich-text';
import { labelSummarySchema } from '@/features/labels';
import { z } from 'zod';
import type { operations } from '@/lib/api/schema';

const instant = z.iso.datetime({ offset: true });
const count = z.number().int().nonnegative();
const userSummary = z.object({ id: z.uuid(), displayName: z.string() });
const pageInfo = z.object({
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
});

export const taskSummarySchema = z.object({
  parentTaskId: z.uuid().nullable().optional(),
  labels: z.array(labelSummarySchema).optional(),
  id: z.uuid(),
  code: z.string(),
  projectId: z.uuid(),
  title: z.string(),
  priority: taskPrioritySchema,
  assignee: userSummary.extend({ avatarUrl: z.string().nullable().optional() }).nullable(),
  iterationId: z.uuid().nullable(),
  version: count,
  createdBy: userSummary,
  createdAt: instant,
  updatedAt: instant,
  status: taskStatusSchema,
  requirementId: z.uuid().nullable(),
  estimateHours: z.string().nullable(),
  dueDate: z.iso.date().nullable(),
}) satisfies z.ZodType<
  operations['listTasks']['responses'][200]['content']['application/json']['data']['items'][number]
>;
const taskListItemSchema = taskSummarySchema.extend({
  requirement: z.object({ code: z.string(), title: z.string() }).nullable().optional(),
}) satisfies z.ZodType<
  operations['listTasks']['responses'][200]['content']['application/json']['data']['items'][number]
>;
export const taskListSchema = z.object({
  items: z.array(taskListItemSchema),
  total: count,
  pageInfo,
}) satisfies z.ZodType<
  operations['listTasks']['responses'][200]['content']['application/json']['data']
>;
export const taskDetailSchema = taskSummarySchema.extend({
  documents: documentsSchema,
  descriptionMd: z.string().nullable(),
  blockedReason: z.string().nullable(),
}) satisfies z.ZodType<
  operations['getTask']['responses'][200]['content']['application/json']['data']
>;
export const taskWriteResultSchema = taskDetailSchema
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
  .extend(taskDetailSchema.pick({ id: true, version: true, updatedAt: true }).shape);
export type TaskWriteResult = z.infer<typeof taskWriteResultSchema>;
export const taskHistorySchema = z.object({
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
  pageInfo,
}) satisfies z.ZodType<
  operations['getTaskHistory']['responses'][200]['content']['application/json']['data']
>;
const optionalReference = z.union([z.literal(''), z.uuid()]);
const optionalDate = z.union([z.literal(''), z.iso.date()]);
const optionalEstimate = z
  .string()
  .trim()
  .regex(/^\d+(\.\d+)?$/, '估算工时必须是数字')
  .refine((value) => Number(value) > 0, '估算工时必须大于 0');
export const taskFormSchema = z.object({
  documents: documentsSchema,
  title: z.string().trim().min(1, '请输入标题').max(200, '标题不能超过 200 个字符'),
  descriptionMd: z.string().max(100 * 1024, '描述超出长度限制'),
  priority: taskPrioritySchema,
  assigneeId: optionalReference,
  requirementId: optionalReference,
  iterationId: optionalReference,
  estimateHours: z.union([z.literal(''), optionalEstimate]),
  dueDate: optionalDate,
});
export const taskEstimateSchema = z.union([z.literal(''), optionalEstimate]);
export const taskPropertiesSchema = z.object({
  estimateHours: taskEstimateSchema,
  dueDate: optionalDate,
});
export type TaskStatus = z.infer<typeof taskStatusSchema>;
export type TaskPriority = z.infer<typeof taskPrioritySchema>;
export type TaskSummary = z.infer<typeof taskSummarySchema>;
export type TaskListItem = z.infer<typeof taskListItemSchema>;
export type TaskList = z.infer<typeof taskListSchema>;
export type TaskDetail = z.infer<typeof taskDetailSchema>;
export type TaskHistory = z.infer<typeof taskHistorySchema>;
export type TaskFormValues = z.infer<typeof taskFormSchema>;
export type TaskPropertiesValues = z.infer<typeof taskPropertiesSchema>;

export const childTasksSchema = z.object({
  items: z.array(taskSummarySchema).max(100),
  total: z.number().int(),
  completed: z.number().int(),
  cancelled: z.number().int(),
  estimateHours: z.string(),
  actualHours: z.string(),
  cancelledActualHours: z.string(),
  parentActualHours: z.string(),
});

export { taskPrioritySchema, taskStatusSchema };
