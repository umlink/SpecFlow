import { describe, expect, it } from 'vitest';
import { commonErrorCodes } from './error-codes.js';
import { errorCodeNumber, errorCodeNumbers } from './error-code-numbers.js';

describe('numeric error codes', () => {
  it('keeps every public code unique and non-zero', () => {
    const values = Object.values(errorCodeNumbers);
    expect(new Set(values).size).toBe(values.length);
    expect(errorCodeNumbers.OK).toBe(0);
    for (const code of Object.values(commonErrorCodes)) {
      expect(errorCodeNumber(code)).toBeGreaterThan(0);
    }
  });

  it('falls back to HTTP_ERROR for an unknown internal code', () => {
    expect(errorCodeNumber('UNKNOWN_CODE')).toBe(errorCodeNumbers.HTTP_ERROR);
  });
});
