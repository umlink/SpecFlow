import {
  prioritySchema as priority,
  taskStatusSchema as taskStatus,
  requirementStatusSchema as requirementStatus,
  taskExecutionStatusSchema,
} from '@/lib/work-item-definitions';
import { documentsSchema } from '@/lib/rich-text';
import { z } from 'zod';
import type { operations } from '@/lib/api/schema';

const count = z.number().int().nonnegative();
const projectSchema = z.object({ id: z.uuid(), name: z.string() });
const date = z.iso.date();
const instant = z.iso.datetime({ offset: true });

const timezone = z.string().refine((value) => {
  try {
    new Intl.DateTimeFormat('zh-CN', { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
}, 'Invalid timezone');

export const myTaskSchema = z.object({
  id: z.uuid(),
  code: z.string().min(1).max(32),
  project: projectSchema,
  title: z.string(),
  status: taskExecutionStatusSchema,
  priority,
  dueDate: date.nullable(),
  updatedAt: instant,
});
const group = z.object({ count, items: z.array(myTaskSchema).max(5) });
export const workbenchOverviewSchema = z.object({
  today: date,
  timezone,
  allTasksTotal: count,
  groups: z.object({ overdue: group, today: group, next7Days: group, noDueDate: group }),
}) satisfies z.ZodType<
  operations['getWorkbenchOverview']['responses'][200]['content']['application/json']['data']
>;
const requirementItem = z.object({
  id: z.uuid(),
  code: z.string().min(1).max(32),
  project: projectSchema,
  title: z.string(),
  status: requirementStatus,
  updatedAt: instant,
});
export const workbenchRequirementsSchema = z.object({
  total: count,
  selectionBasis: z.literal('current_assignee'),
  items: z.array(requirementItem).max(5),
}) satisfies z.ZodType<
  operations['getWorkbenchRequirements']['responses'][200]['content']['application/json']['data']
>;
const defectItem = z.object({
  id: z.uuid(),
  code: z.string().min(1).max(32),
  project: projectSchema,
  title: z.string(),
  status: z.enum([
    'reported',
    'in_progress',
    'waiting_design',
    'ready_for_retest',
    'closed',
    'reopened',
  ]),
  severity: z.string(),
  updatedAt: instant,
});
const defectGroup = z.object({ count, items: z.array(defectItem).max(5) });
export const workbenchDefectsSchema = z.object({
  assigned: defectGroup,
  reported: defectGroup,
  readyForRetest: defectGroup,
  reopened: defectGroup,
}) satisfies z.ZodType<
  operations['getWorkbenchDefects']['responses'][200]['content']['application/json']['data']
>;
const recentItemBase = {
  id: z.uuid(),
  code: z.string().min(1).max(32),
  project: projectSchema,
  title: z.string(),
  updatedAt: instant,
};
const recentTaskItem = z.object({
  ...recentItemBase,
  type: z.literal('task'),
  status: taskStatus,
});
const recentRequirementItem = z.object({
  ...recentItemBase,
  type: z.literal('requirement'),
  status: requirementStatus,
});
const recentItem = z.discriminatedUnion('type', [recentTaskItem, recentRequirementItem]);
export const workbenchRecentSchema = z.object({
  timezone,
  recent: z.array(recentItem).max(10),
}) satisfies z.ZodType<
  operations['getWorkbenchRecent']['responses'][200]['content']['application/json']['data']
>;
export const workbenchRecentTasksSchema = z.object({
  timezone,
  recent: z.array(recentTaskItem).max(10),
}) satisfies z.ZodType<
  operations['getWorkbenchRecentTasks']['responses'][200]['content']['application/json']['data']
>;
export const workbenchRecentRequirementsSchema = z.object({
  timezone,
  recent: z.array(recentRequirementItem).max(10),
}) satisfies z.ZodType<
  operations['getWorkbenchRecentRequirements']['responses'][200]['content']['application/json']['data']
>;
export const workbenchSchema = z.object({
  today: date,
  timezone,
  allTasksTotal: count,
  groups: z.object({ overdue: group, today: group, next7Days: group, noDueDate: group }),
  requirements: z.object({
    total: count,
    selectionBasis: z.literal('current_assignee'),
    items: z
      .array(
        z.object({
          id: z.uuid(),
          code: z.string().min(1).max(32),
          project: projectSchema,
          title: z.string(),
          status: requirementStatus,
          updatedAt: instant,
        }),
      )
      .max(5),
  }),
  recent: z.array(recentItem).max(10),
  defects: z.object({
    assigned: defectGroup,
    reported: defectGroup,
    readyForRetest: defectGroup,
    reopened: defectGroup,
  }),
}) satisfies z.ZodType<
  operations['getWorkbench']['responses'][200]['content']['application/json']['data']
>;
export const myTasksSchema = z.object({
  items: z.array(myTaskSchema).max(100),
  total: count,
  pageInfo: z.object({ hasMore: z.boolean(), nextCursor: z.string().nullable() }),
}) satisfies z.ZodType<
  operations['listMyTasks']['responses'][200]['content']['application/json']['data']
>;
const user = z.object({ id: z.uuid(), displayName: z.string() });
const detailFields = {
  documents: documentsSchema,
  id: z.uuid(),
  code: z.string().min(1).max(32),
  projectId: z.uuid(),
  title: z.string(),
  descriptionMd: z.string().nullable(),
  priority,
  assignee: user.nullable(),
  createdBy: user,
  createdAt: instant,
  updatedAt: instant,
  version: count,
  iterationId: z.uuid().nullable(),
};
export const taskDetailSchema = z.object({
  ...detailFields,
  status: taskStatus,
  dueDate: date.nullable(),
  estimateHours: z.string().nullable(),
  blockedReason: z.string().nullable(),
  requirementId: z.uuid().nullable(),
}) satisfies z.ZodType<
  operations['getTask']['responses'][200]['content']['application/json']['data']
>;
export const requirementDetailSchema = z.object({
  ...detailFields,
  status: requirementStatus,
  acceptanceCriteriaMd: z.string().nullable().default(null),
}) satisfies z.ZodType<
  operations['getRequirement']['responses'][200]['content']['application/json']['data']
>;
export type Workbench = z.infer<typeof workbenchSchema>;
export type WorkbenchOverview = z.infer<typeof workbenchOverviewSchema>;
export type WorkbenchRequirements = z.infer<typeof workbenchRequirementsSchema>;
export type WorkbenchDefects = z.infer<typeof workbenchDefectsSchema>;
export type WorkbenchRecent = z.infer<typeof workbenchRecentSchema>;
export type WorkbenchRecentTasks = z.infer<typeof workbenchRecentTasksSchema>;
export type WorkbenchRecentRequirements = z.infer<typeof workbenchRecentRequirementsSchema>;
export type MyTask = z.infer<typeof myTaskSchema>;
export type MyTasks = z.infer<typeof myTasksSchema>;
export type MyTaskGroup = NonNullable<
  NonNullable<operations['listMyTasks']['parameters']['query']>['group']
>;
export type DetailTarget = {
  type: 'task' | 'requirement';
  id: string;
  project: z.infer<typeof projectSchema>;
};
export type WorkItemDetail =
  z.infer<typeof taskDetailSchema> | z.infer<typeof requirementDetailSchema>;
