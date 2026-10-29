import { commonErrorCodes } from '../errors/error-codes.js';
import { Prisma } from '@prisma/client';
import { BusinessError } from '../errors/business-error.js';

export function hours(value: string): Prisma.Decimal {
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(value)) {
    throw new BusinessError(
      400,
      commonErrorCodes.FIELD_VALIDATION,
      'Hours require a nonnegative decimal string.',
    );
  }
  return new Prisma.Decimal(value);
}

export function validateHours(value: string, step: string, maximum: string): Prisma.Decimal {
  const amount = hours(value);
  const increment = hours(step);
  if (
    increment.lte(0) ||
    amount.lte(0) ||
    amount.gt(hours(maximum)) ||
    !amount.mod(increment).isZero()
  ) {
    throw new BusinessError(
      400,
      commonErrorCodes.FIELD_VALIDATION,
      'Hours are outside the allowed range or step.',
    );
  }
  return amount;
}
