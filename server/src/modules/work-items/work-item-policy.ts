import { schedulableIterationStatus } from '../iterations/iteration-status.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { Prisma } from '@prisma/client';
import { newId } from '../../common/utils/id.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { z } from 'zod';
// Scope rows are held by AccessService throughout the caller's transaction.
export async function qualifiedAssignee(
  tx: Prisma.TransactionClient,
  tenantId: string,
  projectId: string,
  id: string | null | undefined,
) {
  if (!id) return null;
  const rows = await qualifiedAssignees(tx, tenantId, projectId, [id]);
  return rows[0] ?? null;
}

export async function qualifiedAssignees(
  tx: Prisma.TransactionClient,
  tenantId: string,
  projectId: string,
  values: readonly string[],
) {
  const ids = [...new Set(values.map((id) => id.toLowerCase()))].sort();
  if (!ids.length) return [];
  const rows = z
    .array(z.object({ id: z.string(), displayName: z.string() }))
    .parse(
      await tx.$queryRaw`SELECT u.id,u.display_name AS displayName FROM project_members pm JOIN tenant_members tm ON tm.tenant_id=pm.tenant_id AND tm.user_id=pm.user_id JOIN users u ON u.id=pm.user_id WHERE pm.tenant_id=${tenantId} AND pm.project_id=${projectId} AND pm.user_id IN (${Prisma.join(ids)}) AND pm.status='active' AND tm.status='active' AND u.status='active' ORDER BY u.id FOR SHARE`,
    );
  const found = new Set(rows.map((row) => row.id.toLowerCase()));
  if (ids.some((id) => !found.has(id)))
    throw new BusinessError(
      400,
      commonErrorCodes.FIELD_VALIDATION,
      'Assignee must be a current project member.',
    );
  return rows;
}
export async function openIteration(
  tx: Prisma.TransactionClient,
  tenantId: string,
  projectId: string,
  id: string | null | undefined,
) {
  if (!id) return;
  const [row] = z
    .array(z.object({ status: z.string() }))
    .parse(
      await tx.$queryRaw`SELECT status FROM iterations WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id=${id} FOR SHARE`,
    );
  if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
  if (!schedulableIterationStatus.safeParse(row.status).success)
    throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT, 'Iteration is published.');
}
export async function scopeEvent(
  tx: Prisma.TransactionClient,
  input: {
    tenantId: string;
    iterationId: string;
    objectType: 'requirement' | 'task';
    objectId: string;
    eventType: 'added' | 'removed' | 'reopened';
    actorId: string;
    effectiveDate: Date;
    metadata?: Prisma.InputJsonObject;
  },
) {
  return tx.iterationScopeEvents.createMany({
    data: {
      id: newId(),
      tenantId: input.tenantId,
      iterationId: input.iterationId,
      objectType: input.objectType,
      ...(input.objectType === 'task'
        ? { taskId: input.objectId }
        : { requirementId: input.objectId }),
      eventType: input.eventType,
      actorId: input.actorId,
      effectiveDate: input.effectiveDate,
      metadata: input.metadata ?? {},
    },
  });
}
