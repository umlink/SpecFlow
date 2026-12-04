import { z } from 'zod';
import { calendarDate } from '../../../common/utils/calendar.js';

const name = { id: z.string().min(1).max(64), name: z.string().min(1).max(64) };
export const festivalRuleSchema = z.discriminatedUnion('type', [
  z.strictObject({
    ...name,
    type: z.literal('gregorian'),
    month: z.number().int().min(1).max(12),
    day: z.number().int().min(1).max(31),
  }),
  z.strictObject({
    ...name,
    type: z.literal('lunar'),
    month: z.number().int().min(1).max(12),
    day: z.number().int().min(1).max(30),
    leapMonth: z.boolean(),
    offsetDays: z.literal(-1).optional(),
  }),
  z.strictObject({ ...name, type: z.literal('solar_term'), term: z.literal('qingming') }),
]);
export const festivalRulesSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    calendarCode: z.literal('CN'),
    calendarTimeZone: z.literal('Asia/Shanghai'),
    rules: z.array(festivalRuleSchema).min(1).max(100),
  })
  .superRefine(({ rules }, context) => {
    if (new Set(rules.map((rule) => rule.id)).size !== rules.length)
      context.addIssue({ code: 'custom', message: '节日规则 ID 必须唯一。' });
    for (const rule of rules) {
      if (rule.type !== 'gregorian') continue;
      try {
        calendarDate(
          '2000-' + String(rule.month).padStart(2, '0') + '-' + String(rule.day).padStart(2, '0'),
        );
      } catch {
        context.addIssue({ code: 'custom', message: '公历规则包含无效月日。' });
      }
    }
  });
export const workCalendarQuerySchema = z
  .strictObject({
    startDate: z.iso.date(),
    endDate: z.iso.date(),
  })
  .refine(({ startDate, endDate }) => {
    const days =
      (calendarDate(endDate).getTime() - calendarDate(startDate).getTime()) / 86400000 + 1;
    return days >= 1 && days <= 42;
  }, '日历范围必须为 1～42 个自然日。');
export const workCalendarDaySchema = z.strictObject({
  date: z.iso.date(),
  festivals: z.array(z.strictObject(name)),
  lunarDateText: z.string().nullable(),
  festivalStatus: z.enum(['calculated', 'unavailable']),
  isWorkday: z.boolean(),
  scheduleSource: z.literal('tenant_workdays'),
});
export const workCalendarResponseSchema = z.strictObject({
  dateRange: z.strictObject({ startDate: z.iso.date(), endDate: z.iso.date() }),
  calendarCode: z.literal('CN'),
  timezone: z.string(),
  days: z.array(workCalendarDaySchema).max(42),
});
export type WorkCalendarQuery = z.infer<typeof workCalendarQuerySchema>;
export type WorkCalendarDay = z.infer<typeof workCalendarDaySchema>;
export type FestivalRule = z.infer<typeof festivalRuleSchema>;
