import type { Prisma } from '@prisma/client';
import { BusinessError } from '../../common/errors/business-error.js';

// Caller holds the requirement lock; module deletion takes the same lock.
export async function validateCaseModule(
  tx: Prisma.TransactionClient,
  tenantId: string,
  projectId: string,
  requirementId: string,
  id: string,
) {
  const module = await tx.requirementBusinessModules.findFirst({
    where: { tenantId, projectId, requirementId, id },
    select: { id: true },
  });
  if (!module) throw new BusinessError(400, 'FIELD_VALIDATION', '请选择该需求下的有效业务模块。');
}
