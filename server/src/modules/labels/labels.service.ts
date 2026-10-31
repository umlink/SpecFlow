import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { dbTransaction } from '../../common/utils/db-transaction.js';
import { idempotent } from '../../common/utils/idempotency.js';
import { newId } from '../../common/utils/id.js';
import { writeAudit } from '../../common/utils/audit.js';
import * as dto from './labels.dto.js';
function labelView(row: { id: string; name: string; color: string; version: number }) {
  return dto.labelResponse.parse({
    id: row.id,
    name: row.name,
    color: row.color,
    version: row.version,
  });
}
@Injectable()
export class LabelsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
  ) {}
  list(actor: Actor, tenantId: string, projectId: string) {
    return this.db.$transaction(async (tx) => {
      const scope = await this.access.project(actor, tenantId, projectId, { tx });
      const items = await tx.projectLabels.findMany({
        where: { tenantId, projectId },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: 100,
      });
      return {
        items: items.map((row) => labelView(row)),
        total: items.length,
        canManage:
          scope.project.status === 'active' &&
          (['owner', 'admin'].includes(scope.member.role) ||
            (scope.projectMember?.role === 'leader' && scope.project.leaderId === actor.userId)),
      };
    });
  }
  async create(
    actor: Actor,
    tenantId: string,
    projectId: string,
    body: z.infer<typeof dto.labelCreate>,
    key: string,
  ) {
    try {
      return await dbTransaction(this.db, async (tx) => {
        await this.access.project(actor, tenantId, projectId, {
          tx,
          write: true,
          manage: true,
          exclusiveProject: true,
        });
        return idempotent(
          tx,
          {
            tenantId,
            userId: actor.userId,
            scope: 'label.create',
            key,
            method: 'POST',
            path: `/tenants/${tenantId}/projects/${projectId}/labels`,
            body,
            validateReplay: async (row) => {
              if (
                !(await tx.projectLabels.findFirst({ where: { id: row.id, tenantId, projectId } }))
              )
                throw new BusinessError(404, 'NOT_FOUND');
            },
          },
          dto.labelResponse,
          async () => {
            if ((await tx.projectLabels.count({ where: { tenantId, projectId } })) >= 100)
              throw new BusinessError(409, 'STATE_CONFLICT', 'Project label limit reached.');
            const row = await tx.projectLabels.create({
              data: { id: newId(), tenantId, projectId, ...body },
            });
            await writeAudit(tx, {
              tenantId,
              actorUserId: actor.userId,
              action: 'label.create',
              objectType: 'label',
              objectId: row.id,
            });
            return labelView(row);
          },
        );
      });
    } catch (error: unknown) {
      this.conflict(error);
    }
  }
  async patch(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    body: z.infer<typeof dto.labelPatch>,
  ) {
    try {
      return await dbTransaction(this.db, async (tx) => {
        await this.access.project(actor, tenantId, projectId, {
          tx,
          write: true,
          manage: true,
          exclusiveProject: true,
        });
        const old = await tx.projectLabels.findFirst({ where: { id, tenantId, projectId } });
        if (!old) throw new BusinessError(404, 'NOT_FOUND');
        if (old.version !== body.version) throw new BusinessError(409, 'VERSION_CONFLICT');
        const row = await tx.projectLabels.update({
          where: { id, version: body.version },
          data: { name: body.name, color: body.color, version: { increment: 1 } },
        });
        await writeAudit(tx, {
          tenantId,
          actorUserId: actor.userId,
          action: 'label.update',
          objectType: 'label',
          objectId: id,
        });
        return labelView(row);
      });
    } catch (error: unknown) {
      this.conflict(error);
    }
  }
  remove(actor: Actor, tenantId: string, projectId: string, id: string, version: number) {
    return dbTransaction(this.db, async (tx) => {
      await this.access.project(actor, tenantId, projectId, {
        tx,
        write: true,
        manage: true,
        exclusiveProject: true,
      });
      const row = await tx.projectLabels.findFirst({ where: { id, tenantId, projectId } });
      if (!row) throw new BusinessError(404, 'NOT_FOUND');
      if (row.version !== version) throw new BusinessError(409, 'VERSION_CONFLICT');
      await tx.projectLabels.delete({ where: { id, version } });
      await writeAudit(tx, {
        tenantId,
        actorUserId: actor.userId,
        action: 'label.delete',
        objectType: 'label',
        objectId: id,
      });
    });
  }
  private conflict(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
      throw new BusinessError(409, 'STATE_CONFLICT', 'Label name already exists.');
    throw error;
  }
}
