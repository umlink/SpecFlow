import type { Prisma } from '@prisma/client';
import { newId } from './id.js';

export function writeAudit(
  tx: Prisma.TransactionClient,
  input: {
    tenantId?: string | null;
    actorUserId?: string | null;
    action: string;
    objectType: string;
    objectId?: string | null;
    result?: 'success' | 'failure';
    metadata?: Prisma.InputJsonObject;
  },
) {
  return tx.auditLogs.createMany({
    data: {
      id: newId(),
      tenantId: input.tenantId ?? null,
      actorUserId: input.actorUserId ?? null,
      action: input.action,
      objectType: input.objectType,
      objectId: input.objectId ?? null,
      result: input.result ?? 'success',
      metadata: input.metadata ?? {},
    },
  });
}
