import { describe, expect, it } from 'vitest';
import { hours, validateHours } from './exact-hours.js';
import { calendarDate, todayIn } from './calendar.js';
import { requestHash } from './idempotency.js';
import { newId } from './id.js';

describe('business primitives', () => {
  it('keeps decimal steps and large sums exact', () => {
    expect(hours('0.10').plus(hours('0.20')).toFixed(2)).toBe('0.30');
    expect(validateHours('0.30', '0.10', '24').toString()).toBe('0.3');
    expect(() => validateHours('0.31', '0.10', '24')).toThrow();
    expect(hours('9999999999.99').toFixed(2)).toBe('9999999999.99');
  });
  it('rejects rollover calendar dates and uses tenant midnight', () => {
    expect(() => calendarDate('2026-02-30')).toThrow();
    expect(todayIn('Asia/Shanghai', new Date('2026-10-27T16:00:00Z'))).toBe('2026-10-28');
  });
  it('hashes normalized objects but distinguishes resource and version', () => {
    expect(requestHash({ a: 1, b: 2 })).toBe(requestHash({ b: 2, a: 1 }));
    expect(requestHash({ path: '/a', version: 1 })).not.toBe(
      requestHash({ path: '/b', version: 1 }),
    );
    expect(requestHash({ version: 1 })).not.toBe(requestHash({ version: 2 }));
    expect(() => requestHash({ when: new Date() })).toThrow();
    expect(() => requestHash({ hours: Infinity })).toThrow();
    expect(newId()).toMatch(/^[a-f0-9-]{14}7[a-f0-9-]{21}$/);
  });
});
