import {
  requirementStatus,
  taskExecutionStatus,
  taskStatus,
} from '../../work-items/work-item-status.js';
import { defectStatus } from '../../defects/defect-status.js';
import { z } from 'zod';
import { businessCodeSchema } from '../../work-items/business-code.js';
const page = {
  cursor: z.string().max(2048).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};
export const myTasksGroupSchema = z.enum(['overdue', 'today', 'next7Days', 'noDueDate']);
export const myTasksQuerySchema = z.strictObject({
  ...page,
  projectId: z.uuid().optional(),
  group: myTasksGroupSchema.optional(),
});
export const searchTypeSchema = z.enum(['requirement', 'task', 'comment']);
export const searchQuerySchema = z.strictObject({
  ...page,
  q: z.string().trim().min(1).max(100),
  type: searchTypeSchema.optional(),
});
export const workbenchPageQuery = z.strictObject({
  offset: z.coerce.number().int().min(0).max(2147483647).default(0),
});
export const workbenchQuerySchema = z.strictObject({});
const project = z.strictObject({ id: z.uuid(), name: z.string() });
export const myTaskSchema = z.strictObject({
  id: z.uuid(),
  code: businessCodeSchema,
  project,
  title: z.string(),
  status: taskExecutionStatus,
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
export const workbenchOverviewResponseSchema = z.strictObject({
  today: z.string(),
  timezone: z.string(),
  allTasksTotal: z.number().int(),
  groups: z.strictObject({ overdue: group, today: group, next7Days: group, noDueDate: group }),
});
const requirementItem = z.strictObject({
  id: z.uuid(),
  code: businessCodeSchema,
  project,
  title: z.string(),
  status: requirementStatus,
  updatedAt: z.string(),
});
export const workbenchRequirementsResponseSchema = z.strictObject({
  total: z.number().int(),
  selectionBasis: z.literal('current_assignee'),
  items: z.array(requirementItem),
});
const defectGroup = z.strictObject({
  count: z.number().int(),
  items: z.array(
    z.strictObject({
      id: z.uuid(),
      code: businessCodeSchema,
      project,
      title: z.string(),
      status: defectStatus,
      severity: z.string(),
      updatedAt: z.string(),
    }),
  ),
});
export const workbenchDefectsResponseSchema = z.strictObject({
  assigned: defectGroup,
  reported: defectGroup,
  readyForRetest: defectGroup,
  reopened: defectGroup,
});
const recentItemBase = {
  id: z.uuid(),
  code: businessCodeSchema,
  project,
  title: z.string(),
  updatedAt: z.string(),
};
const recentTaskItem = z.strictObject({
  ...recentItemBase,
  type: z.literal('task'),
  status: taskStatus,
});
const recentRequirementItem = z.strictObject({
  ...recentItemBase,
  type: z.literal('requirement'),
  status: requirementStatus,
});
const recentItem = z.discriminatedUnion('type', [recentTaskItem, recentRequirementItem]);
export const workbenchRecentResponseSchema = z.strictObject({
  timezone: z.string(),
  recent: z.array(recentItem),
});
export const workbenchRecentTasksResponseSchema = z.strictObject({
  timezone: z.string(),
  recent: z.array(recentTaskItem),
});
export const workbenchRecentRequirementsResponseSchema = z.strictObject({
  timezone: z.string(),
  recent: z.array(recentRequirementItem),
});
export const workbenchResponseSchema = z.strictObject({
  today: z.string(),
  timezone: z.string(),
  allTasksTotal: z.number().int(),
  groups: z.strictObject({ overdue: group, today: group, next7Days: group, noDueDate: group }),
  requirements: workbenchRequirementsResponseSchema,
  recent: workbenchRecentResponseSchema.shape.recent,
  defects: workbenchDefectsResponseSchema,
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
