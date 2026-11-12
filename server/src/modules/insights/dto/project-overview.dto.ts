import { z } from 'zod';

const count = z.number().int().nonnegative();
const person = z.strictObject({ id: z.uuid(), displayName: z.string() });
const scopeFields = {
  iteration: z.union([z.uuid(), z.literal('unplanned')]).optional(),
  assignee: z.union([z.uuid(), z.literal('unassigned'), z.literal('me')]).optional(),
};
export const overviewQuerySchema = z.strictObject(scopeFields);
export const overviewPageQuerySchema = z.strictObject({
  ...scopeFields,
  offset: z.coerce.number().int().nonnegative().default(0),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});
export const overviewDelayQuerySchema = overviewPageQuerySchema
  .extend({
    period: z.enum(['all', 'week', 'month', 'last30', 'custom']).default('all'),
    startDate: z.iso.date().optional(),
    endDate: z.iso.date().optional(),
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
          message: '请选择有效且最多 366 天的时间范围。',
        });
    } else if (value.startDate || value.endDate)
      ctx.addIssue({ code: 'custom', path: ['period'], message: '日期仅用于自定义时间范围。' });
  });
const alertTask = z.strictObject({
  id: z.uuid(),
  code: z.string(),
  title: z.string(),
  status: z.string(),
  priority: z.string(),
  assignee: person.nullable(),
  iteration: z.strictObject({ id: z.uuid(), name: z.string() }).nullable(),
  dueDate: z.iso.date().nullable(),
  blockedReason: z.string().nullable(),
});
const page = <T extends z.ZodType>(item: T) =>
  z.strictObject({ items: z.array(item).max(50), total: count, offset: count, limit: count });
const compositeSchema = z.strictObject({
  projectId: z.uuid(),
  dataAsOf: z.string(),
  timezone: z.string(),
  project: z.strictObject({
    id: z.uuid(),
    key: z.string(),
    name: z.string(),
    status: z.string(),
    description: z.string().nullable(),
    leader: person,
    startDate: z.iso.date().nullable(),
    endDate: z.iso.date().nullable(),
  }),
  scope: z.strictObject({
    iteration: z.strictObject({ id: z.uuid(), name: z.string() }).nullable(),
    unplanned: z.boolean(),
    assignee: person.nullable(),
    unassigned: z.boolean(),
  }),
  dateRange: z.strictObject({ startDate: z.iso.date(), endDate: z.iso.date() }).nullable(),
  totals: z.strictObject({
    requirements: count,
    iterations: count,
    tasks: count,
    members: count,
    cumulativeHours: z.string(),
  }),
  load: page(
    z.strictObject({
      userId: z.uuid().nullable(),
      displayName: z.string(),
      activeMember: z.boolean(),
      taskCount: count,
      inProgress: count,
      blocked: count,
      overdue: count,
    }),
  ),
  iterations: page(
    z.strictObject({
      id: z.uuid().nullable(),
      name: z.string(),
      status: z.string(),
      taskCount: count,
      done: count,
      due: count,
      late: count,
      unknown: count,
      delayRate: z.string().nullable(),
    }),
  ),
  blocked: page(alertTask),
  overdue: page(alertTask),
});

export const overviewResponseSchema = compositeSchema.pick({
  projectId: true,
  dataAsOf: true,
  timezone: true,
  project: true,
  scope: true,
  totals: true,
});
export const overviewWorkloadSchema = compositeSchema.shape.load;
export const overviewDelaysSchema = compositeSchema.shape.iterations.extend({
  dateRange: compositeSchema.shape.dateRange,
});
export const overviewTasksSchema = compositeSchema.shape.blocked;
export type OverviewQuery = z.infer<typeof overviewQuerySchema>;
export type OverviewSelection = z.infer<typeof overviewResponseSchema>['scope'];
export type OverviewPageQuery = z.infer<typeof overviewPageQuerySchema>;
export type OverviewDelayQuery = z.infer<typeof overviewDelayQuerySchema>;
