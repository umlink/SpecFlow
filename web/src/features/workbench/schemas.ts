import { z } from 'zod';
import type { operations } from '@/lib/api/schema';

const count = z.number().int().nonnegative();
const projectSchema = z.object({ id: z.uuid(), name: z.string() });
const date = z.iso.date();
const instant = z.iso.datetime({ offset: true });
const priority = z.enum(['P0', 'P1', 'P2', 'P3']);
const timezone = z.string().refine((value) => {
  try {
    new Intl.DateTimeFormat('zh-CN', { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
}, 'Invalid timezone');
const taskStatus = z.enum(['todo', 'in_progress', 'blocked', 'done', 'cancelled']);
const requirementStatus = z.enum(['draft', 'confirmed', 'in_progress', 'done', 'cancelled']);
export const myTaskSchema = z.object({
  id: z.uuid(),
  code: z.string().min(1).max(32),
  project: projectSchema,
  title: z.string(),
  status: z.enum(['todo', 'in_progress', 'blocked']),
  priority,
  dueDate: date.nullable(),
  updatedAt: instant,
});
const group = z.object({ count, items: z.array(myTaskSchema).max(5) });
const defectGroup = z.object({
  count,
  items: z
    .array(
      z.object({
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
      }),
    )
    .max(5),
});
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
  recent: z
    .array(
      z.object({
        type: z.enum(['task', 'requirement']),
        id: z.uuid(),
        code: z.string().min(1).max(32),
        project: projectSchema,
        title: z.string(),
        status: z.union([taskStatus, requirementStatus]),
        updatedAt: instant,
      }),
    )
    .max(10),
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
  hasCloseSnapshot: z.boolean(),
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
export type MyTask = z.infer<typeof myTaskSchema>;
export type MyTasks = z.infer<typeof myTasksSchema>;
export type DetailTarget = {
  type: 'task' | 'requirement';
  id: string;
  project: z.infer<typeof projectSchema>;
};
export type WorkItemDetail =
  z.infer<typeof taskDetailSchema> | z.infer<typeof requirementDetailSchema>;
