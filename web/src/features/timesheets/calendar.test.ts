import { describe, expect, it } from 'vitest';
import {
  monthDates,
  monthStart,
  canEditEntry,
  entryFormSchema,
  hourUnits,
  shiftDate,
  weekStart,
} from './calendar';
import type { TimeEntry, TimePolicy } from './schemas';
export const policy: TimePolicy = {
  today: '2026-10-29',
  timezone: 'Asia/Shanghai',
  stepHours: '0.50',
  dailyMaxHours: '24.00',
  editWindowDays: 7,
  canManage: false,
  projectArchived: false,
};
const entry: TimeEntry = {
  id: '00000000-0000-4000-8000-000000000001',
  projectId: '00000000-0000-4000-8000-000000000002',
  taskId: null,
  user: { id: 'user', displayName: '林沐' },
  workDate: '2026-10-23',
  hours: '2.50',
  note: null,
  version: 0,
};
describe('tenant calendar and exact time form boundaries', () => {
  it('uses Monday weeks and handles month/year boundaries without browser timezone', () => {
    expect(weekStart('2026-11-01')).toBe('2026-10-26');
    expect(shiftDate('2026-01-01', -1)).toBe('2025-12-31');
    expect(hourUnits('0.10') + hourUnits('0.20')).toBe(30n);
  });
  it('covers leap February and a six-row month with Monday-first cells', () => {
    expect(monthStart('2027-01-31', -1)).toBe('2026-12-01');
    expect(monthDates('2024-02-01').range.endDate).toBe('2024-02-29');
    const { dates } = monthDates('2026-08-01');
    expect(dates).toHaveLength(42);
    expect(dates[0]).toBe('2026-07-27');
    expect(dates.at(-1)).toBe('2026-09-06');
  });
  it('uses live policy for step/max/future/window validation', () => {
    const form = entryFormSchema(policy),
      body = { taskId: 'none', workDate: policy.today, hours: '2.50', note: '' };
    expect(form.safeParse(body).success).toBe(true);
    for (const values of [
      { hours: '0.2' },
      { hours: '0' },
      { hours: '24.50' },
      { hours: '1e3' },
      { workDate: '2026-10-30' },
      { workDate: '2026-10-22' },
    ])
      expect(form.safeParse({ ...body, ...values }).success).toBe(false);
    expect(
      entryFormSchema({ ...policy, stepHours: '1.00', dailyMaxHours: '12.00' }).safeParse({
        ...body,
        hours: '0.50',
      }).success,
    ).toBe(false);
  });
  it('keeps archive and identity restrictions and the inclusive edit window', () => {
    expect(canEditEntry(entry, policy, 'user')).toBe(true);
    expect(canEditEntry({ ...entry, workDate: '2026-10-22' }, policy, 'user')).toBe(false);
    expect(canEditEntry(entry, policy, 'other')).toBe(false);
    expect(
      canEditEntry({ ...entry, workDate: '2020-01-01' }, { ...policy, canManage: true }, 'manager'),
    ).toBe(true);
    expect(
      canEditEntry(entry, { ...policy, projectArchived: true, canManage: true }, 'manager'),
    ).toBe(false);
  });
});
