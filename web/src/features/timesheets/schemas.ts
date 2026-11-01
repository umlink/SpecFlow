import { z } from 'zod';
import type { operations } from '@/lib/api/schema';

const count = z.number().int().nonnegative();
export const hoursSchema = z.string().regex(/^-?\d+(\.\d+)?$/);
const date = z.iso.date();
export const dateRangeSchema = z.object({ startDate: date, endDate: date });
export const timePolicySchema = z.object({
  today: date,
  timezone: z.string(),
  stepHours: hoursSchema,
  dailyMaxHours: hoursSchema,
  editWindowDays: z.number().int().positive(),
  canManage: z.boolean(),
  projectArchived: z.boolean(),
}) satisfies z.ZodType<
  operations['getTimePolicy']['responses'][200]['content']['application/json']['data']
>;
export const entrySchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  taskId: z.uuid().nullable(),
  user: z.object({ id: z.uuid(), displayName: z.string() }),
  workDate: date,
  hours: hoursSchema,
  note: z.string().nullable(),
  version: count,
}) satisfies z.ZodType<
  operations['createTimeEntry']['responses'][201]['content']['application/json']['data']
>;
export const entriesSchema = z.object({
  items: z.array(entrySchema).max(100),
  total: count,
  pageInfo: z.object({ nextCursor: z.string().nullable(), hasMore: z.boolean() }),
}) satisfies z.ZodType<
  operations['listTimeEntries']['responses'][200]['content']['application/json']['data']
>;
const myTimeRowSchema = z.object({
  projectId: z.uuid(),
  projectName: z.string(),
  projectArchived: z.boolean(),
  taskId: z.uuid().nullable(),
  taskTitle: z.string().nullable(),
  taskCode: z.string().nullable(),
  hoursByDate: z.record(z.string(), hoursSchema),
  totalHours: hoursSchema,
});
export const myTimeSchema = z.object({
  dateRange: dateRangeSchema,
  timezone: z.string(),
  rows: z.array(myTimeRowSchema).max(100),
  totalRows: count,
  offset: count,
  limit: count,
  dailyTotals: z.record(z.string(), hoursSchema),
  totalHours: hoursSchema,
}) satisfies z.ZodType<
  operations['getMyTime']['responses'][200]['content']['application/json']['data']
>;
export const myTimeSummarySchema = z.object({
  dateRange: dateRangeSchema,
  timezone: z.string(),
  dailyTotals: z.record(z.string(), hoursSchema),
  totalHours: hoursSchema,
}) satisfies z.ZodType<
  operations['getMyTimeSummary']['responses'][200]['content']['application/json']['data']
>;
export const myTimeRowsSchema = z.object({
  dateRange: dateRangeSchema,
  rows: z.array(myTimeRowSchema).max(100),
  totalRows: count,
  offset: count,
  limit: count,
}) satisfies z.ZodType<
  operations['getMyTimeRows']['responses'][200]['content']['application/json']['data']
>;
const cumulative = z.object({
  taskCount: count,
  estimateHours: hoursSchema,
  actualHours: hoursSchema,
  deviationHours: hoursSchema,
  deviationApplicable: z.boolean(),
});
export const timeSummarySchema = z.object({
  dateRange: dateRangeSchema,
  timezone: z.string(),
  statsAsOf: z.string(),
  interval: z.object({
    totalHours: hoursSchema,
    taskHours: hoursSchema,
    nonTaskHours: hoursSchema,
    cancelledTaskHours: hoursSchema,
    byTask: z.array(z.object({ taskId: z.uuid().nullable(), hours: hoursSchema })),
    groupCount: count,
  }),
  cumulative: z.object({
    label: z.literal('整个任务累计'),
    selectionBasis: z.enum(['project_tasks', 'explicit_task', 'member_historical_entries']),
    active: cumulative,
    cancelled: cumulative,
    unestimated: cumulative,
  }),
  reference: z.object({
    memberCount: count,
    workdayCount: count,
    standardDailyHours: hoursSchema,
    capacityHours: hoursSchema,
    ratio: hoursSchema.nullable(),
    basis: z.literal('uniform_work_schedule'),
  }),
  members: z.array(z.object({ userId: z.uuid(), hours: hoursSchema })).optional(),
  offset: count,
  limit: count,
}) satisfies z.ZodType<
  operations['getTimeSummary']['responses'][200]['content']['application/json']['data']
>;
export type TimePolicy = z.infer<typeof timePolicySchema>;
export type TimeEntry = z.infer<typeof entrySchema>;
export type DateRange = z.infer<typeof dateRangeSchema>;
export type TimeSummary = z.infer<typeof timeSummarySchema>;
export type MyTime = z.infer<typeof myTimeSchema>;
export type MyTimeSummary = z.infer<typeof myTimeSummarySchema>;
export type MyTimeRows = z.infer<typeof myTimeRowsSchema>;
