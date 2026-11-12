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
const scopeFilters = {
  iteration: z.union([z.uuid(), z.literal('unplanned')]).optional(),
  assignee: z.union([z.uuid(), z.literal('unassigned'), z.literal('me')]).optional(),
};
export const riskQuerySchema = z.strictObject({
  ...scopeFilters,
  type: riskTypeSchema.optional(),
  cursor: z.string().max(2000).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export const dashboardQuerySchema = z
  .strictObject({
    ...scopeFilters,
    period: z.enum(['week', 'month', 'last30', 'custom']).default('week'),
    startDate: z.iso.date().optional(),
    endDate: z.iso.date().optional(),
    loadOffset: z.coerce.number().int().nonnegative().default(0),
    loadLimit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .superRefine((value, ctx) => {
    if (value.period === 'custom') {
      if (
        !value.startDate ||
        !value.endDate ||
        value.startDate > value.endDate ||
        Date.parse(value.endDate) - Date.parse(value.startDate) > 365 * 86400000
      )
        ctx.addIssue({
          code: 'custom',
          path: ['endDate'],
          message: '请选择有效且不超过 366 天的日期范围。',
        });
    } else if (value.startDate || value.endDate) {
      ctx.addIssue({ code: 'custom', path: ['period'], message: '日期仅用于自定义时间范围。' });
    }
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
  scope: z.strictObject({
    iteration: z.strictObject({ id: z.uuid(), name: z.string() }).nullable(),
    unplanned: z.boolean(),
    assignee: z.strictObject({ id: z.uuid(), displayName: z.string() }).nullable(),
    unassigned: z.boolean(),
  }),
  timeTrend: z.array(z.strictObject({ date: z.iso.date(), hours: z.string() })).max(366),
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
