import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';

export const businessCodeSchema = z
  .string()
  .max(32)
  .regex(/^[A-Za-z][A-Za-z0-9_-]{0,15}-[RrTtIiDd]-[1-9]\d{0,9}$/);

export function businessCodeReplay(
  tx: Prisma.TransactionClient,
  tenantId: string,
  projectId: string,
  kind: 'R' | 'T' | 'I' | 'D',
): (value: unknown) => Promise<unknown> {
  return async (value) => {
    const result = z
      .object({ id: z.uuid(), code: businessCodeSchema.optional() })
      .passthrough()
      .parse(value);
    if (result.code) return result;
    const query = { where: { tenantId, projectId, id: result.id }, select: { code: true } };
    const row =
      kind === 'R'
        ? await tx.requirements.findFirst(query)
        : kind === 'T'
          ? await tx.tasks.findFirst(query)
          : kind === 'I'
            ? await tx.iterations.findFirst(query)
            : await tx.defects.findFirst(query);
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return { ...result, code: row.code };
  };
}

export async function nextBusinessCode(
  tx: Prisma.TransactionClient,
  tenantId: string,
  projectId: string,
  kind: 'R' | 'T' | 'I' | 'D',
): Promise<string> {
  await tx.$executeRaw`INSERT INTO business_code_counters (tenant_id,project_id,kind,\`last_value\`) VALUES (${tenantId},${projectId},${kind},1) ON DUPLICATE KEY UPDATE \`last_value\`=\`last_value\`+1`;
  const counter = await tx.businessCodeCounters.findUniqueOrThrow({
    where: { tenantId_projectId_kind: { tenantId, projectId, kind } },
  });
  const project = await tx.projects.findFirstOrThrow({
    where: { tenantId, id: projectId },
    select: { key: true },
  });
  return businessCodeSchema.parse(`${project.key}-${kind}-${counter.lastValue}`);
}
