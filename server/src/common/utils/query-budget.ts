import { commonErrorCodes } from '../errors/error-codes.js';
import { isDbQueryTimeout } from './db-errors.js';
import { BusinessError } from '../errors/business-error.js';
let active = 0;
const perTenant = new Map<string, number>();
const MAX_ACTIVE = 6;
const MAX_PER_TENANT = 3;
/** Process-wide admission shared by searches, context reads and exports; no waiting queue. */
export async function runHeavyQuery<T>(tenantId: string, action: () => Promise<T>): Promise<T> {
  if (active >= MAX_ACTIVE || (perTenant.get(tenantId) ?? 0) >= MAX_PER_TENANT) {
    throw new BusinessError(
      429,
      commonErrorCodes.RATE_LIMITED,
      'Heavy query capacity is currently busy.',
    );
  }
  active++;
  perTenant.set(tenantId, (perTenant.get(tenantId) ?? 0) + 1);
  try {
    return await action();
  } catch (error: unknown) {
    if (isDbQueryTimeout(error)) {
      throw new BusinessError(504, 'QUERY_TIMEOUT', 'The database query exceeded its time budget.');
    }
    throw error;
  } finally {
    active--;
    const count = (perTenant.get(tenantId) ?? 1) - 1;
    if (count) perTenant.set(tenantId, count);
    else perTenant.delete(tenantId);
  }
}
