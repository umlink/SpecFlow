import { Temporal } from '@js-temporal/polyfill';
import { calendarDate } from '../../common/utils/calendar.js';

export function dueBoundary(dueDate: string, timezone: string): Date {
  calendarDate(dueDate);
  const next = Temporal.PlainDate.from(dueDate).add({ days: 1 });
  // Calendar addition precedes timezone conversion. Compatible disambiguation handles
  // skipped/repeated midnight and whole skipped days without assuming a 24-hour day.
  return new Date(
    next.toZonedDateTime({ timeZone: timezone, plainTime: '00:00' }).epochMilliseconds,
  );
}

export function reminderDue(dueDate: string, timezone: string, now: Date): boolean {
  const remaining = dueBoundary(dueDate, timezone).getTime() - now.getTime();
  return remaining > 0 && remaining <= 86_400_000;
}
