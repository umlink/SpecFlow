import { taskStatus } from '../../work-items/work-item-status.js';
import { z } from 'zod';
import { businessCodeSchema } from '../../work-items/business-code.js';
const page = {
  cursor: z.string().max(2048).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};
export const myTasksQuerySchema = z.strictObject({ ...page, projectId: z.uuid().optional() });
export const searchTypeSchema = z.enum(['requirement', 'task', 'comment']);
export const searchQuerySchema = z.strictObject({
  ...page,
  q: z.string().trim().min(1).max(100),
  type: searchTypeSchema.optional(),
});
export const workbenchQuerySchema = z.strictObject({});
const project = z.strictObject({ id: z.uuid(), name: z.string() });
export const myTaskSchema = z.strictObject({
  id: z.uuid(),
  code: businessCodeSchema,
  project,
  title: z.string(),
  status: taskStatus.extract(['todo', 'in_progress', 'blocked']),
  priority: z.string(),
  dueDate: z.string().nullable(),
  updatedAt: z.string(),
});
const pageInfo = z.strictObject({ nextCursor: z.string().nullable(), hasMore: z.boolean() });
export const myTasksResponseSchema = z.strictObject({
  items: z.array(myTaskSchema),
  total: z.number().int(),
  pageInfo,
});
const group = z.strictObject({ count: z.number().int(), items: z.array(myTaskSchema) });
const defectGroup = z.strictObject({
  count: z.number().int(),
  items: z.array(
    z.strictObject({
      id: z.uuid(),
      code: businessCodeSchema,
      project,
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
      updatedAt: z.string(),
    }),
  ),
});
export const workbenchResponseSchema = z.strictObject({
  today: z.string(),
  timezone: z.string(),
  allTasksTotal: z.number().int(),
  groups: z.strictObject({ overdue: group, today: group, next7Days: group, noDueDate: group }),
  requirements: z.strictObject({
    total: z.number().int(),
    selectionBasis: z.literal('current_assignee'),
    items: z.array(
      z.strictObject({
        id: z.uuid(),
        code: businessCodeSchema,
        project,
        title: z.string(),
        status: z.string(),
        updatedAt: z.string(),
      }),
    ),
  }),
  recent: z.array(
    z.strictObject({
      type: z.enum(['task', 'requirement']),
      id: z.uuid(),
      code: businessCodeSchema,
      project,
      title: z.string(),
      status: z.string(),
      updatedAt: z.string(),
    }),
  ),
  defects: z.strictObject({
    assigned: defectGroup,
    reported: defectGroup,
    readyForRetest: defectGroup,
    reopened: defectGroup,
  }),
});
export const searchHitSchema = z.strictObject({
  id: z.uuid(),
  code: businessCodeSchema,
  type: searchTypeSchema,
  project,
  title: z.string(),
  status: z.string(),
  excerpt: z.string().max(300),
  updatedAt: z.string(),
  documentType: z.enum(['task', 'requirement']),
  documentId: z.uuid(),
});
export const searchResponseSchema = z.strictObject({
  items: z.array(searchHitSchema),
  total: z.number().int(),
  pageInfo,
  mode: z.enum(['fulltext', 'like', 'code']),
  ngramTokenSize: z.number().int(),
});
export type MyTasksQuery = z.infer<typeof myTasksQuerySchema>;
export type SearchQuery = z.infer<typeof searchQuerySchema>;
