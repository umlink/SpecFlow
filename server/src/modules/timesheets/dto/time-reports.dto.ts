import { z } from 'zod';
import { workCalendarDaySchema } from './work-calendar.dto.js';
import { businessCodeSchema } from '../../work-items/business-code.js';
import { entryCreateSchema } from './timesheets.dto.js';

const id = z.uuid().toLowerCase();
const version = z.number().int().min(0).max(4294967295);
const reportHours = z
  .string()
  .regex(/^\d{1,2}(\.\d{1,2})?$/)
  .refine(
    (value) => Number(value) >= 0.5 && Number(value) <= 24 && Number(value) % 0.5 === 0,
    '工时须为 0.5～24 小时，且为 0.5 的倍数。',
  );
export const timeReportSource = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('task'), taskId: id }),
  z.strictObject({ type: z.literal('defect'), defectId: id }),
  z.strictObject({
    type: z.literal('activity'),
    repositoryKey: z.string().regex(/^[a-f0-9]{64}$/),
    activityId: id,
  }),
]);
const reportEntry = z.strictObject({
  projectId: id,
  source: timeReportSource,
  hours: reportHours,
  note: z.string().trim().min(1).max(500),
});
const submitFields = {
  workDate: entryCreateSchema.shape.workDate,
  expectedDayVersion: version,
  idempotencyKey: z.string().regex(/^[\x21-\x7e]{1,64}$/),
};
export const timeReportSubmit = z.discriminatedUnion('mode', [
  z.strictObject({
    ...submitFields,
    mode: z.literal('daily_target'),
    targetHours: reportHours,
    entries: z.array(reportEntry).min(1).max(48),
  }),
  z.strictObject({
    ...submitFields,
    mode: z.literal('manual_entry'),
    entries: z.array(reportEntry).length(1),
  }),
]);
export const timeReportQuery = z.strictObject({
  references: z
    .array(
      z.strictObject({
        projectId: id,
        code: businessCodeSchema.refine(
          (value) => /-[TtDd]-[1-9]\d{0,9}$/.test(value),
          '只支持任务或缺陷编号。',
        ),
      }),
    )
    .max(48)
    .default([]),
  cursor: z.string().min(1).max(2000).optional(),
  limit: z.number().int().min(1).max(100).default(50),
});
const amount = z.string();
export const timeReportDay = z.strictObject({
  today: z.iso.date(),
  timezone: z.string(),
  stepHours: amount,
  dailyMaxHours: amount,
  editWindowDays: z.number().int().positive(),
  totalHours: amount,
  dayVersion: version,
  hasRestrictedEntries: z.boolean(),
  calendarDay: workCalendarDaySchema,
  resolvedSources: z.array(
    z.strictObject({
      projectId: z.uuid(),
      type: z.enum(['task', 'defect']),
      id: z.uuid(),
      code: z.string(),
      title: z.string(),
    }),
  ),
  items: z.array(
    z.strictObject({
      id: z.uuid(),
      projectId: z.uuid(),
      projectName: z.string(),
      taskId: z.uuid().nullable(),
      taskCode: z.string().nullable(),
      taskTitle: z.string().nullable(),
      hours: amount,
      note: z.string().nullable(),
      reportSourceKey: z.string().nullable(),
      version,
    }),
  ),
  nextCursor: z.string().nullable(),
});
export const timeReportResult = z.strictObject({
  mode: z.enum(['daily_target', 'manual_entry']),
  workDate: z.iso.date(),
  submittedHours: amount,
  totalHours: amount,
  dayVersion: version,
  entryIds: z.array(z.uuid()).min(1).max(48),
});
export type TimeReportQuery = z.infer<typeof timeReportQuery>;
export type TimeReportSubmit = z.infer<typeof timeReportSubmit>;
export type TimeReportSource = z.infer<typeof timeReportSource>;
export type TimeReportResult = z.infer<typeof timeReportResult>;
