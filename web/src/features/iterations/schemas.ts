import { z } from 'zod';
import type { operations } from '@/lib/api/schema';

const instant = z.iso.datetime({ offset: true });
const count = z.number().int().nonnegative();
export const iterationStatusSchema = z.enum(['planned', 'active', 'completed']);
/** The contract distinguishes a measured segment (with date range) from no execution. */
const summaryBase = {
  taskCount: count,
  completedCount: count,
  cancelledCount: count,
  remainingCount: count,
  unestimatedCount: count,
  requirementCount: count,
  completedRequirementCount: count,
  cancelledRequirementCount: count,
  remainingRequirementCount: count,
  requirementCompletionRate: z.string().nullable(),
  estimateHours: z.string(),
  statsAsOf: instant,
  nonExclusive: z.literal(true),
  timezone: z.string(),
};
const measuredSummarySchema = z.object({
  ...summaryBase,
  actualHours: z.string(),
  cancelledActualHours: z.string(),
  timeBasis: z.literal('task_work_date_range'),
  dateRange: z.object({ startDate: z.string(), endDate: z.string() }),
});
export const iterationSummarySchema = z.union([
  measuredSummarySchema,
  z.object({
    ...summaryBase,
    actualHours: z.null(),
    cancelledActualHours: z.null(),
    timeBasis: z.null(),
    dateRange: z.null(),
  }),
]) satisfies z.ZodType<
  NonNullable<
    operations['getIteration']['responses'][200]['content']['application/json']['data']['summary']
  >
>;
export const iterationExecutionSchema = z.object({
  startedAt: instant,
  endedAt: instant.nullable(),
  closeSeq: count.nullable(),
});
export const iterationOptionSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  status: iterationStatusSchema,
  plannedStartDate: z.string(),
  plannedEndDate: z.string(),
  actualStartedAt: instant.nullable(),
  actualEndedAt: instant.nullable(),
  version: count,
  currentExecution: iterationExecutionSchema.nullable(),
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
export const iterationDetailSchema = iterationOptionSchema.extend({
  goalMd: z.string().nullable(),
  summary: iterationSummarySchema.nullable().default(null),
}) satisfies z.ZodType<
  operations['getIteration']['responses'][200]['content']['application/json']['data']
>;
/** Status actions additionally return the fresh close snapshot id. */
export const iterationClosedSchema = iterationDetailSchema.extend({
  closeSnapshotId: z.uuid(),
}) satisfies z.ZodType<
  operations['closeIteration']['responses'][200]['content']['application/json']['data']
>;
export const closePreviewSchema = z.object({
  version: count,
  summaryHash: z.string(),
  summary: measuredSummarySchema,
}) satisfies z.ZodType<
  operations['previewIteration']['responses'][200]['content']['application/json']['data']
>;
export const closeRecordSchema = z.object({
  id: z.uuid(),
  closeSeq: count,
  executionStartedAt: instant,
  executionEndedAt: instant,
  completedCount: count,
  cancelledCount: count,
  remainingCount: count,
  requirementCount: count,
  completedRequirementCount: count,
  cancelledRequirementCount: count,
  remainingRequirementCount: count,
  estimateHours: z.string(),
  actualHours: z.string(),
}) satisfies z.ZodType<
  operations['closesIteration']['responses'][200]['content']['application/json']['data']['items'][number]
>;
export const closeListSchema = z.object({
  items: z.array(closeRecordSchema),
  total: count,
  offset: count,
  limit: count,
}) satisfies z.ZodType<
  operations['closesIteration']['responses'][200]['content']['application/json']['data']
>;
export const burndownSchema = z.object({
  unit: z.enum(['tasks']),
  historyInsufficient: z.boolean(),
  plannedOverdue: z.boolean(),
  points: z.array(z.object({ date: z.string(), remaining: z.number().nullable() })),
  idealPoints: z.array(z.object({ date: z.string(), remaining: z.number() })),
}) satisfies z.ZodType<
  operations['burndownIteration']['responses'][200]['content']['application/json']['data']
>;
export const closeSnapshotSchema = z.object({
  id: z.uuid(),
  closeSeq: count,
  executionStartedAt: instant,
  executionEndedAt: instant,
  completedCount: count,
  cancelledCount: count,
  remainingCount: count,
  requirementCount: count,
  completedRequirementCount: count,
  cancelledRequirementCount: count,
  remainingRequirementCount: count,
  estimateHours: z.string(),
  actualHours: z.string(),
  snapshot: z.object({
    schemaVersion: z.literal(1),
    iteration: z.object({
      id: z.uuid(),
      name: z.string(),
      plannedStartDate: z.string(),
      plannedEndDate: z.string(),
    }),
    summary: measuredSummarySchema,
    tasks: z.array(
      z.object({
        id: z.uuid(),
        title: z.string(),
        status: z.string(),
        version: count,
        estimateHours: z.string().nullable(),
        actualHours: z.string(),
      }),
    ),
    requirements: z.array(
      z.object({
        id: z.uuid(),
        title: z.string(),
        status: z.string(),
        version: count,
      }),
    ),
    burndown: burndownSchema,
  }),
}) satisfies z.ZodType<
  operations['closeDetailIteration']['responses'][200]['content']['application/json']['data']
>;
const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '请选择日期');
export const iterationFormSchema = z
  .object({
    name: z.string().trim().min(1, '请输入迭代名称').max(120, '名称不能超过 120 个字符'),
    goalMd: z.string().max(100 * 1024, '目标超出长度限制'),
    plannedStartDate: calendarDate,
    plannedEndDate: calendarDate,
  })
  .refine((values) => values.plannedEndDate >= values.plannedStartDate, {
    message: '计划结束不能早于计划开始',
    path: ['plannedEndDate'],
  });
export type IterationStatus = z.infer<typeof iterationStatusSchema>;
export type IterationSummaryMeasured = z.infer<typeof measuredSummarySchema>;
export type IterationSummary = z.infer<typeof iterationSummarySchema>;
export type IterationOption = z.infer<typeof iterationOptionSchema>;
export type IterationList = z.infer<typeof iterationListSchema>;
export type IterationDetail = z.infer<typeof iterationDetailSchema>;
export type ClosePreview = z.infer<typeof closePreviewSchema>;
export type CloseRecord = z.infer<typeof closeRecordSchema>;
export type CloseList = z.infer<typeof closeListSchema>;
export type Burndown = z.infer<typeof burndownSchema>;
export type CloseSnapshot = z.infer<typeof closeSnapshotSchema>;
export type IterationFormValues = z.infer<typeof iterationFormSchema>;

export const velocitySchema = z.object({
  unit: z.literal('tasks'),
  basis: z.literal('latest_close_snapshot_per_iteration'),
  items: z.array(
    z.object({
      iterationId: z.uuid(),
      code: z.string(),
      name: z.string(),
      closeSeq: z.number().int(),
      closedAt: z.string(),
      completedCount: z.number().int(),
    }),
  ),
});
