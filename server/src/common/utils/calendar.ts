import { commonErrorCodes } from '../errors/error-codes.js';
import { BusinessError } from '../errors/business-error.js';

export function calendarDate(value: string): Date {
  const date = new Date(value + 'T00:00:00.000Z');
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION, 'Invalid calendar date.');
  }
  return date;
}

export function todayIn(timezone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return part('year') + '-' + part('month') + '-' + part('day');
}
