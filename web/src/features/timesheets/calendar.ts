import { z } from 'zod';
import type { TimeEntry, TimePolicy } from './schemas';

export function shiftDate(date: string, days: number): string {
  const value = new Date(date + 'T00:00:00Z');
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
export function weekStart(date: string): string {
  const weekday = new Date(date + 'T00:00:00Z').getUTCDay();
  return shiftDate(date, -((weekday + 6) % 7));
}
export const fullDayHourUnits = 800n;
export function monthStart(date: string, offset = 0): string {
  const value = new Date(date.slice(0, 7) + '-01T00:00:00Z');
  value.setUTCMonth(value.getUTCMonth() + offset);
  return value.toISOString().slice(0, 10);
}
export function monthDates(start: string) {
  const end = shiftDate(monthStart(start, 1), -1);
  const firstCell = weekStart(start);
  const lastCell = shiftDate(weekStart(end), 6);
  const dates: string[] = [];
  for (let date = firstCell; date <= lastCell; date = shiftDate(date, 1)) dates.push(date);
  return { range: { startDate: start, endDate: end }, dates };
}
/** Exact hundredths for form step validation and displayed sums. */
export function hourUnits(value: string): bigint {
  if (!/^-?\d+(\.\d{1,2})?$/.test(value)) throw new Error('Invalid hours');
  const negative = value.startsWith('-');
  const [whole = '0', fraction = ''] = value.replace('-', '').split('.');
  const units = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  return negative ? -units : units;
}
export function displayHours(value: string): string {
  return value.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}
export function canEditEntry(
  entry: TimeEntry,
  policy: TimePolicy,
  userId: string | undefined,
): boolean {
  return (
    !policy.projectArchived &&
    entry.workDate <= policy.today &&
    (policy.canManage ||
      (entry.user.id === userId &&
        entry.workDate >= shiftDate(policy.today, 1 - policy.editWindowDays)))
  );
}
export function entryFormSchema(policy: TimePolicy) {
  return z
    .object({
      taskId: z.string(),
      workDate: z.iso.date('请输入有效日期'),
      hours: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/, '请输入最多两位小数的小时数'),
      note: z.string().max(500, '备注最多500字'),
    })
    .superRefine((value, context) => {
      if (value.workDate > policy.today)
        context.addIssue({ code: 'custom', path: ['workDate'], message: '不能记录未来工时' });
      if (!policy.canManage && value.workDate < shiftDate(policy.today, 1 - policy.editWindowDays))
        context.addIssue({
          code: 'custom',
          path: ['workDate'],
          message: `仅可维护最近${policy.editWindowDays}个自然日`,
        });
      if (!/^\d{1,10}(\.\d{1,2})?$/.test(value.hours)) return;
      const units = hourUnits(value.hours),
        step = hourUnits(policy.stepHours);
      if (
        units <= 0n ||
        units > hourUnits(policy.dailyMaxHours) ||
        step <= 0n ||
        units % step !== 0n
      )
        context.addIssue({
          code: 'custom',
          path: ['hours'],
          message: `工时须大于0、按${policy.stepHours}h步长且不超过${policy.dailyMaxHours}h`,
        });
    });
}
export type EntryFormValues = z.infer<ReturnType<typeof entryFormSchema>>;
