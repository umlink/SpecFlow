import { z } from 'zod';
import { calendarDate } from '../../../common/utils/calendar.js';
const date = z.string().refine((value) => {
  try {
    calendarDate(value);
    return true;
  } catch {
    return false;
  }
}, 'Invalid calendar date');
const decimal = z.string().regex(/^\d{1,10}(\.\d{1,2})?$/);
const entryFields = {
  taskId: z.uuid().nullable().optional(),
  userId: z.uuid().optional(),
  workDate: date,
  hours: decimal,
  note: z.string().max(500).nullable().optional(),
};
export const entryCreateSchema = z.strictObject(entryFields);
export const entryPatchSchema = z.strictObject({
  taskId: entryFields.taskId,
  userId: entryFields.userId,
  workDate: date.optional(),
  hours: decimal.optional(),
  note: entryFields.note,
  version: z.number().int().nonnegative().max(4294967295),
});
export const entryDeleteSchema = z.strictObject({
  version: z.coerce.number().int().nonnegative().max(4294967295),
});
const rangeFields = { startDate: date, endDate: date };
const taskDimensionFields = {
  requirementId: z.uuid().optional(),
  iterationId: z.uuid().optional(),
};
export const entriesQuerySchema = z
  .strictObject({
    ...rangeFields,
    ...taskDimensionFields,
    userId: z.uuid().optional(),
    taskId: z.uuid().optional(),
    nonTask: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
    cursor: z.string().max(2000).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .refine(
    (value) => !(value.nonTask && (value.taskId || value.requirementId || value.iterationId)),
    'Non-task entries cannot be combined with task filters',
  );
export const timePolicyQuerySchema = z.strictObject({ projectId: z.uuid().optional() });
export const timePolicySchema = z.strictObject({
  today: date,
  timezone: z.string(),
  stepHours: decimal,
  dailyMaxHours: decimal,
  editWindowDays: z.number().int().positive(),
  canManage: z.boolean(),
  projectArchived: z.boolean(),
});
export const summaryQuerySchema = z.strictObject({
  ...rangeFields,
  ...taskDimensionFields,
  userId: z.uuid().optional(),
  taskId: z.uuid().optional(),
  groupBy: z.enum(['none', 'task', 'user']).default('none'),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
const personalRangeQuery = z.strictObject({
  ...rangeFields,
  projectId: z.uuid().optional(),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export function validPersonalRange(start: string, end: string, allowMonth = false): boolean {
  try {
    const first = calendarDate(start),
      last = calendarDate(end);
    const days = (last.getTime() - first.getTime()) / 86400000 + 1;
    if (days >= 1 && days <= 7) return true;
    if (!allowMonth || first.getUTCDate() !== 1) return false;
    first.setUTCMonth(first.getUTCMonth() + 1, 0);
    return first.getTime() === last.getTime();
  } catch {
    return false;
  }
}
export const myTimeQuerySchema = personalRangeQuery.refine(
  ({ startDate, endDate }) => validPersonalRange(startDate, endDate),
  'my-time accepts at most 7 calendar days',
);
export const myTimeSummaryQuerySchema = personalRangeQuery.refine(
  ({ startDate, endDate }) => validPersonalRange(startDate, endDate, true),
  'Expected up to 7 days or a complete calendar month',
);
export const myDayQuerySchema = z.strictObject({
  date,
  cursor: z.string().min(1).max(2000).optional(),
  limit: entriesQuerySchema.shape.limit,
});
export const myDayItemSchema = z.strictObject({
  id: z.uuid(),
  projectName: z.string(),
  taskTitle: z.string().nullable(),
  hours: decimal,
  note: z.string().nullable(),
});
export const myDayEntriesSchema = z.strictObject({
  items: z.array(myDayItemSchema),
  nextCursor: z.string().nullable(),
});
export type MyDayQuery = z.infer<typeof myDayQuerySchema>;

export const entryResponseSchema = z.strictObject({
  id: z.uuid(),
  projectId: z.uuid(),
  taskId: z.uuid().nullable(),
  user: z.strictObject({ id: z.uuid(), displayName: z.string() }),
  workDate: date,
  hours: z.string(),
  note: z.string().nullable(),
  version: z.number().int(),
});
export const entryListItemSchema = entryResponseSchema.extend({
  user: entryResponseSchema.shape.user.extend({ avatarUrl: z.string().nullable().optional() }),
});
export const entriesListSchema = z.strictObject({
  items: z.array(entryListItemSchema),
  pageInfo: z.strictObject({ nextCursor: z.string().nullable(), hasMore: z.boolean() }),
  total: z.number().int(),
});
const aggregate = z.strictObject({ taskId: z.uuid().nullable(), hours: z.string() });
const cumulative = z.strictObject({
  taskCount: z.number().int(),
  estimateHours: z.string(),
  actualHours: z.string(),
  deviationHours: z.string(),
  deviationApplicable: z.boolean(),
});
export const summaryResponseSchema = z.strictObject({
  dateRange: z.strictObject(rangeFields),
  timezone: z.string(),
  statsAsOf: z.string(),
  interval: z.strictObject({
    totalHours: z.string(),
    taskHours: z.string(),
    nonTaskHours: z.string(),
    cancelledTaskHours: z.string(),
    byTask: z.array(aggregate),
    groupCount: z.number().int(),
  }),
  cumulative: z.strictObject({
    label: z.literal('整个任务累计'),
    selectionBasis: z.enum([
      'project_tasks',
      'explicit_task',
      'member_historical_entries',
      'filtered_tasks',
    ]),
    active: cumulative,
    cancelled: cumulative,
    unestimated: cumulative,
  }),
  members: z
    .array(z.strictObject({ userId: z.uuid(), displayName: z.string(), hours: z.string() }))
    .optional(),
  offset: z.number().int(),
  limit: z.number().int(),
});
const myTimeRowSchema = z.strictObject({
  projectId: z.uuid(),
  projectName: z.string(),
  projectArchived: z.boolean(),
  taskId: z.uuid().nullable(),
  taskTitle: z.string().nullable(),
  taskCode: z.string().nullable(),
  hoursByDate: z.record(z.string(), z.string()),
  totalHours: z.string(),
});
export const myTimeResponseSchema = z.strictObject({
  dateRange: z.strictObject(rangeFields),
  timezone: z.string(),
  rows: z.array(myTimeRowSchema),
  totalRows: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
  dailyTotals: z.record(z.string(), z.string()),
  totalHours: z.string(),
});
export const myTimeSummaryResponseSchema = z.strictObject({
  dateRange: z.strictObject(rangeFields),
  timezone: z.string(),
  dailyTotals: z.record(z.string(), z.string()),
  totalHours: z.string(),
});
export const myTimeRowsResponseSchema = z.strictObject({
  dateRange: z.strictObject(rangeFields),
  rows: z.array(myTimeRowSchema),
  totalRows: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
});
export type EntryCreate = z.infer<typeof entryCreateSchema>;
export type EntryPatch = z.infer<typeof entryPatchSchema>;
export type EntryResponse = z.infer<typeof entryResponseSchema>;
export type EntriesQuery = z.infer<typeof entriesQuerySchema>;
export type SummaryQuery = z.infer<typeof summaryQuerySchema>;
export type MyTimeQuery = z.infer<typeof myTimeQuerySchema>;
export type MyTimeSummary = z.infer<typeof myTimeSummaryResponseSchema>;
export type MyTimeRows = z.infer<typeof myTimeRowsResponseSchema>;
