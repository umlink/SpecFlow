import { z } from 'zod';
import type { operations } from '@/lib/api/schema';

const count = z.number().int().nonnegative();
const date = z.iso.date();
const instant = z.iso.datetime({ offset: true });
const person = z.object({ id: z.uuid(), displayName: z.string() });
const amount = z.string();
export const projectStatusSchema = z.enum(['active', 'archived']);
export const projectSchema = z.object({
  canManage: z.boolean().optional(),
  id: z.uuid(),
  key: z.string().min(1).max(16),
  name: z.string().min(1).max(120),
  description: z.string().nullable(),
  startDate: date.nullable(),
  endDate: date.nullable(),
  status: projectStatusSchema,
  leader: person.extend({ avatarUrl: z.string().max(500).nullable().optional() }),
  version: count,
}) satisfies z.ZodType<
  operations['getProject']['responses'][200]['content']['application/json']['data']
>;
export const projectListSchema = z.object({
  items: z.array(projectSchema).max(100),
  total: count,
  offset: count,
  limit: count,
}) satisfies z.ZodType<
  operations['listProjects']['responses'][200]['content']['application/json']['data']
>;
const cumulativeSchema = z.object({
  taskCount: count,
  estimateHours: amount,
  actualHours: amount,
  deviationHours: amount,
  deviationApplicable: z.boolean(),
});
export const riskTypeSchema = z.enum([
  'overdue',
  'blocked',
  'overload',
  'requirement_without_tasks',
  'project_due',
  'overtime',
]);
export const riskItemSchema = z.object({
  type: riskTypeSchema,
  subject: z.object({
    id: z.uuid(),
    title: z.string(),
    type: z.enum(['task', 'requirement', 'user', 'project']),
  }),
  assignee: person.nullable(),
  dueDate: date.nullable(),
  blockedReason: z.string().nullable(),
  taskCount: count.nullable(),
  unestimatedTaskCount: count.nullable(),
  estimateHours: amount.nullable(),
  actualHours: amount.nullable(),
  deviationHours: amount.nullable(),
});
export const dashboardSchema = z.object({
  projectId: z.uuid(),
  dataAsOf: instant,
  timezone: z.string(),
  scope: z.object({
    iteration: z.object({ id: z.uuid(), name: z.string() }).nullable(),
    unplanned: z.boolean(),
    assignee: person.nullable(),
    unassigned: z.boolean(),
  }),
  timeTrend: z.array(z.object({ date, hours: amount })).max(366),
  statusDistribution: z.record(z.string(), count),
  completion: z.object({
    done: count,
    effective: count,
    cancelled: count,
    rate: z.string().regex(/^\d+(\.\d+)?$/),
  }),
  load: z.object({
    basis: z.literal('current_project_unfinished_tasks'),
    items: z.array(
      z.object({
        userId: z.uuid().nullable(),
        displayName: z.string().nullable(),
        taskCount: count,
        unestimatedTaskCount: count,
        estimateHours: amount,
      }),
    ),
    total: count,
    offset: count,
    limit: count,
  }),
  time: z.object({
    dateRange: z.object({ startDate: date, endDate: date }),
    totalHours: amount,
    taskHours: amount,
    nonTaskHours: amount,
    cancelledTaskHours: amount,
    cumulative: z.object({
      label: z.literal('整个任务累计'),
      active: cumulativeSchema,
      cancelled: cumulativeSchema,
      unestimated: cumulativeSchema,
    }),
  }),
  recent: z.array(
    z.object({
      type: z.enum(['task', 'requirement']),
      id: z.uuid(),
      title: z.string(),
      status: z.string(),
      updatedAt: instant,
    }),
  ),
  risks: z.object({
    total: count,
    counts: z.record(z.string(), count),
    preview: z.array(riskItemSchema),
  }),
}) satisfies z.ZodType<
  operations['getProjectDashboard']['responses'][200]['content']['application/json']['data']
>;
const optionalDate = z.union([z.literal(''), z.iso.date()]);
const projectInfoFields = {
  name: z.string().trim().min(1, '请输入项目名称').max(120, '项目名称不能超过 120 个字符'),
  description: z.string().max(20000, '项目描述不能超过 20000 个字符'),
  startDate: optionalDate,
  endDate: optionalDate,
};
const dateOrder = {
  message: '结束日期不能早于开始日期',
} as const;
export const projectFormSchema = z
  .object({
    ...projectInfoFields,
    key: z
      .string()
      .trim()
      .min(1, '请输入项目标识')
      .max(16, '项目标识不能超过 16 个字符')
      .regex(/^[A-Za-z][A-Za-z0-9_-]*$/, '以字母开头，只能包含字母、数字、下划线和短横线'),
  })
  .refine((value) => !value.startDate || !value.endDate || value.endDate >= value.startDate, {
    path: ['endDate'],
    ...dateOrder,
  });
export const projectSettingsFormSchema = z
  .object({ ...projectInfoFields })
  .refine((value) => !value.startDate || !value.endDate || value.endDate >= value.startDate, {
    path: ['endDate'],
    ...dateOrder,
  });
export const memberSchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  displayName: z.string(),
  role: z.string(),
  status: z.string(),
  joinedAt: instant,
}) satisfies z.ZodType<
  operations['listProjectMembers']['responses'][200]['content']['application/json']['data']['items'][number]
>;
export const memberListSchema = z.object({
  items: z.array(memberSchema).max(100),
  total: count,
  offset: count,
  limit: count,
}) satisfies z.ZodType<
  operations['listProjectMembers']['responses'][200]['content']['application/json']['data']
>;
export const tenantMemberSchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  role: z.string(),
  status: z.string(),
  displayName: z.string(),
  email: z.string(),
  username: z.string(),
}) satisfies z.ZodType<
  operations['listTenantMembers']['responses'][200]['content']['application/json']['data']['items'][number]
>;
export const tenantMemberListSchema = z.object({
  items: z.array(tenantMemberSchema),
  total: count,
  offset: count,
  limit: count,
}) satisfies z.ZodType<
  operations['listTenantMembers']['responses'][200]['content']['application/json']['data']
>;
export type Project = z.infer<typeof projectSchema>;
export type ProjectList = z.infer<typeof projectListSchema>;
export type ProjectStatus = z.infer<typeof projectStatusSchema>;
export type ProjectDashboard = z.infer<typeof dashboardSchema>;
const overviewPage = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), total: count, offset: count, limit: count });
const overviewTask = z.object({
  id: z.uuid(),
  code: z.string(),
  title: z.string(),
  status: z.string(),
  priority: z.string(),
  assignee: person.nullable(),
  iteration: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  dueDate: date.nullable(),
  blockedReason: z.string().nullable(),
});
export const overviewSchema = z.object({
  projectId: z.uuid(),
  dataAsOf: instant,
  timezone: z.string(),
  project: z.object({
    id: z.uuid(),
    key: z.string(),
    name: z.string(),
    status: z.string(),
    description: z.string().nullable(),
    leader: person,
    startDate: date.nullable(),
    endDate: date.nullable(),
  }),
  scope: dashboardSchema.shape.scope,
  dateRange: z.object({ startDate: date, endDate: date }).nullable(),
  totals: z.object({
    requirements: count,
    iterations: count,
    tasks: count,
    members: count,
    cumulativeHours: amount,
  }),
  load: overviewPage(
    z.object({
      userId: z.uuid().nullable(),
      displayName: z.string(),
      activeMember: z.boolean(),
      taskCount: count,
      inProgress: count,
      blocked: count,
      overdue: count,
    }),
  ),
  iterations: overviewPage(
    z.object({
      id: z.uuid().nullable(),
      name: z.string(),
      status: z.string(),
      taskCount: count,
      done: count,
      due: count,
      late: count,
      unknown: count,
      delayRate: amount.nullable(),
    }),
  ),
  blocked: overviewPage(overviewTask),
  overdue: overviewPage(overviewTask),
});
export const overviewSummarySchema = overviewSchema.pick({
  projectId: true,
  dataAsOf: true,
  timezone: true,
  project: true,
  scope: true,
  totals: true,
}) satisfies z.ZodType<
  operations['getProjectOverview']['responses'][200]['content']['application/json']['data']
>;
export const overviewWorkloadSchema = overviewSchema.shape.load;
export const overviewDelaysSchema = overviewSchema.shape.iterations.extend({
  dateRange: overviewSchema.shape.dateRange,
});
export const overviewTasksSchema = overviewSchema.shape.blocked;
export type ProjectOverviewSummary = z.infer<typeof overviewSummarySchema>;
export type ProjectOverview = z.infer<typeof overviewSchema>;
export type ProjectFormValues = z.infer<typeof projectFormSchema>;
export type ProjectSettingsFormValues = z.infer<typeof projectSettingsFormSchema>;
export type ProjectMember = z.infer<typeof memberSchema>;
export type ProjectMemberList = z.infer<typeof memberListSchema>;
export type TenantMember = z.infer<typeof tenantMemberSchema>;
export type RiskItem = z.infer<typeof riskItemSchema>;
export type RiskType = z.infer<typeof riskTypeSchema>;
