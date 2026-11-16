import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';

// Called only after the owning item's authorization and row/version lock, in its transaction.
export async function replaceLabels(
  tx: Prisma.TransactionClient,
  tenantId: string,
  projectId: string,
  itemId: string,
  kind: 'task' | 'requirement',
  ids: string[],
) {
  let labels: { id: string; name: string; color: string }[] = [];
  if (ids.length) {
    const rows = z
      .array(z.object({ id: z.string(), name: z.string(), color: z.string() }))
      .parse(
        await tx.$queryRaw`SELECT id,name,color FROM project_labels WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id IN (${Prisma.join([...ids].sort())}) ORDER BY id FOR SHARE`,
      );
    if (rows.length !== ids.length)
      throw new BusinessError(400, 'FIELD_VALIDATION', 'A label is unavailable in this project.');
    labels = rows;
  }
  const where = { tenantId, projectId, itemId };
  const data = ids.map((labelId) => ({ ...where, labelId }));
  if (kind === 'task') {
    await tx.taskLabels.deleteMany({ where });
    if (data.length) await tx.taskLabels.createMany({ data });
  } else {
    await tx.requirementLabels.deleteMany({ where });
    if (data.length) await tx.requirementLabels.createMany({ data });
  }
  return labels;
}
