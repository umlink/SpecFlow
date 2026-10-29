import { commonErrorCodes } from '../errors/error-codes.js';
import { isDbQueryTimeout } from './db-errors.js';
import { BusinessError } from '../errors/business-error.js';
let active = 0;
const tenants = new Set<string>();
/** Process-wide admission shared by searches, reports and exports; no waiting queue. */
export async function runHeavyQuery<T>(tenantId: string, action: () => Promise<T>): Promise<T> {
  if (active >= 2 || tenants.has(tenantId)) {
    throw new BusinessError(
      429,
      commonErrorCodes.RATE_LIMITED,
      'Heavy query capacity is currently busy.',
    );
  }
  active++;
  tenants.add(tenantId);
  try {
    return await action();
  } catch (error: unknown) {
    if (isDbQueryTimeout(error)) {
      throw new BusinessError(504, 'QUERY_TIMEOUT', 'The database query exceeded its time budget.');
    }
    throw error;
  } finally {
    active--;
    tenants.delete(tenantId);
  }
}
