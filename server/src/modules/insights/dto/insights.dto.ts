import { z } from 'zod';
export const riskTypes = [
  'overdue',
  'blocked',
  'overload',
  'requirement_without_tasks',
  'project_due',
  'overtime',
] as const;
export const riskTypeSchema = z.enum(riskTypes);
export const riskQuerySchema = z.strictObject({
  type: riskTypeSchema.optional(),
  cursor: z.string().max(2000).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export const dashboardQuerySchema = z.strictObject({
  loadOffset: z.coerce.number().int().nonnegative().default(0),
  loadLimit: z.coerce.number().int().min(1).max(100).default(20),
});
const subject = z.strictObject({
  id: z.uuid(),
  title: z.string(),
  type: z.enum(['task', 'requirement', 'user', 'project']),
});
export const riskItemSchema = z.strictObject({
  type: riskTypeSchema,
  subject,
  assignee: z.strictObject({ id: z.uuid(), displayName: z.string() }).nullable(),
  dueDate: z.string().nullable(),
  blockedReason: z.string().nullable(),
  taskCount: z.number().int().nullable(),
  unestimatedTaskCount: z.number().int().nullable(),
  estimateHours: z.string().nullable(),
  actualHours: z.string().nullable(),
  deviationHours: z.string().nullable(),
});
export const thresholdsSchema = z.strictObject({
  overloadTaskCount: z.number().int(),
  overloadHours: z.string(),
  dueSoonDays: z.number().int(),
  completionThreshold: z.string(),
  overtimeMultiplier: z.string(),
});
export const riskResponseSchema = z.strictObject({
  projectId: z.uuid(),
  dataAsOf: z.string(),
  timezone: z.string(),
  thresholds: thresholdsSchema,
  items: z.array(riskItemSchema),
  total: z.number().int(),
  counts: z.record(riskTypeSchema, z.number().int()),
  pageInfo: z.strictObject({ hasMore: z.boolean(), nextCursor: z.string().nullable() }),
});
const cumulative = z.strictObject({
  taskCount: z.number().int(),
  estimateHours: z.string(),
  actualHours: z.string(),
  deviationHours: z.string(),
  deviationApplicable: z.boolean(),
});
export const dashboardResponseSchema = z.strictObject({
  projectId: z.uuid(),
  dataAsOf: z.string(),
  timezone: z.string(),
  statusDistribution: z.record(z.string(), z.number().int()),
  completion: z.strictObject({
    done: z.number().int(),
    effective: z.number().int(),
    cancelled: z.number().int(),
    rate: z.string(),
  }),
  load: z.strictObject({
    basis: z.literal('current_project_unfinished_tasks'),
    items: z.array(
      z.strictObject({
        userId: z.uuid().nullable(),
        displayName: z.string().nullable(),
        taskCount: z.number().int(),
        unestimatedTaskCount: z.number().int(),
        estimateHours: z.string(),
      }),
    ),
    total: z.number().int(),
    offset: z.number().int(),
    limit: z.number().int(),
  }),
  time: z.strictObject({
    dateRange: z.strictObject({ startDate: z.string(), endDate: z.string() }),
    totalHours: z.string(),
    taskHours: z.string(),
    nonTaskHours: z.string(),
    cancelledTaskHours: z.string(),
    cumulative: z.strictObject({
      label: z.literal('整个任务累计'),
      active: cumulative,
      cancelled: cumulative,
      unestimated: cumulative,
    }),
  }),
  recent: z.array(
    z.strictObject({
      type: z.enum(['task', 'requirement']),
      id: z.uuid(),
      title: z.string(),
      status: z.string(),
      updatedAt: z.string(),
    }),
  ),
  risks: z.strictObject({
    total: z.number().int(),
    counts: z.record(riskTypeSchema, z.number().int()),
    preview: z.array(riskItemSchema),
  }),
});
export type RiskQuery = z.infer<typeof riskQuerySchema>;
export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;
