import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { reserveBusinessCodeRange } from '../work-items/business-code.js';

export const ACTIVE_CASES_PER_REQUIREMENT = 200;
const CASE_KIND = 'C';
const testCaseCodeSchema = z
  .string()
  .max(32)
  .regex(/^[A-Za-z][A-Za-z0-9_-]{0,15}-C-[1-9]\d{0,9}$/);

export async function reserveTestCaseCodes(
  tx: Prisma.TransactionClient,
  tenantId: string,
  projectId: string,
  count: number,
) {
  const { projectKey, first } = await reserveBusinessCodeRange(
    tx,
    tenantId,
    projectId,
    CASE_KIND,
    count,
  );
  return (index: number) => {
    if (!Number.isInteger(index) || index < 0 || index >= count)
      throw new RangeError('Test case code index outside reserved range');
    return testCaseCodeSchema.parse(`${projectKey}-${CASE_KIND}-${first + index}`);
  };
}
