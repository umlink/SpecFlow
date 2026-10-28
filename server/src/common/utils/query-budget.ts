import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../errors/business-error.js';
let active = 0;
const tenants = new Set<string>();
/** Process-wide admission shared by searches, reports and exports; no waiting queue. */
export async function runHeavyQuery<T>(tenantId: string, action: () => Promise<T>): Promise<T> {
  if (active >= 2 || tenants.has(tenantId)) {
    throw new BusinessError(429, 'RATE_LIMITED', 'Heavy query capacity is currently busy.');
  }
  active++;
  tenants.add(tenantId);
  try {
    return await action();
  } catch (error: unknown) {
    const native =
      error instanceof Prisma.PrismaClientKnownRequestError
        ? z
            .object({ code: z.union([z.string(), z.number()]).transform(String) })
            .safeParse(error.meta)
        : null;
    if (native?.success && ['3024', '1317'].includes(native.data.code)) {
      throw new BusinessError(504, 'QUERY_TIMEOUT', 'The database query exceeded its time budget.');
    }
    throw error;
  } finally {
    active--;
    tenants.delete(tenantId);
  }
}
