import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { newId } from '../../common/utils/id.js';
import { idempotent } from '../../common/utils/idempotency.js';
import { writeAudit } from '../../common/utils/audit.js';
import { decodeCursor, encodeCursor } from '../../common/utils/cursor.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { RequirementResourcesService } from './requirement-resources.service.js';
import type { ResourceScope } from './requirement-resources.service.js';
import * as dto from './dto/business-modules.dto.js';

@Injectable()
export class BusinessModulesService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly resources: RequirementResourcesService,
  ) {}

  private async view(tx: Prisma.TransactionClient, scope: ResourceScope) {
    const row = await tx.requirements.findFirstOrThrow({
      where: { id: scope.requirementId, tenantId: scope.tenantId, projectId: scope.projectId },
      select: { businessModulesVersion: true, version: true, prdVersion: true },
    });
    return {
      items: await tx.requirementBusinessModules.findMany({
        where: scope,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, requirementId: true, name: true, version: true },
      }),
      version: row.businessModulesVersion,
      sourceVersion: row.version,
      prdVersion: row.prdVersion,
    };
  }
  async parent(tx: Prisma.TransactionClient, actor: Actor, scope: ResourceScope, write = false) {
    const parent = await this.resources.parent(tx, actor, scope, write);
    if (write && parent.status === 'cancelled') throw new BusinessError(409, 'STATE_CONFLICT');
    return parent;
  }
  list(actor: Actor, scope: ResourceScope) {
    return this.db.$transaction(async (tx) => {
      await this.parent(tx, actor, scope);
      return this.view(tx, scope);
    });
  }
  options(
    actor: Actor,
    tenantId: string,
    projectId: string,
    query: z.infer<typeof dto.businessModuleQuery>,
  ) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const binding = {
        tenantId,
        projectId,
        resource: 'business-modules',
        requirementId: query.requirementId ?? null,
        q: query.q ?? null,
      };
      const cursor = decodeCursor(query.cursor, binding);
      const where = {
        tenantId,
        projectId,
        ...(query.requirementId ? { requirementId: query.requirementId } : {}),
        ...(query.q ? { name: { contains: query.q } } : {}),
      };
      const [rows, total] = await Promise.all([
        tx.requirementBusinessModules.findMany({
          where: { ...where, ...(cursor ? { id: { gt: cursor.id } } : {}) },
          orderBy: { id: 'asc' },
          take: query.limit + 1,
        }),
        tx.requirementBusinessModules.count({ where }),
      ]);
      const items = rows
        .slice(0, query.limit)
        .map(({ id, requirementId, name, version }) => ({ id, requirementId, name, version }));
      const last = items.at(-1);
      return {
        items,
        total,
        pageInfo: {
          hasMore: rows.length > query.limit,
          nextCursor:
            last && rows.length > query.limit
              ? encodeCursor({ id: last.id, at: new Date(0) }, binding)
              : null,
        },
      };
    });
  }
  private async changed(
    tx: Prisma.TransactionClient,
    scope: ResourceScope,
    actor: Actor,
    action: string,
  ) {
    await tx.requirements.updateMany({
      where: { id: scope.requirementId },
      data: { businessModulesVersion: { increment: 1 } },
    });
    await writeAudit(tx, {
      tenantId: scope.tenantId,
      actorUserId: actor.userId,
      action,
      objectType: 'requirement',
      objectId: scope.requirementId,
    });
  }
  batch(
    actor: Actor,
    scope: ResourceScope,
    body: z.infer<typeof dto.businessModuleBatch>,
    key: string,
  ) {
    return this.db.$transaction(async (tx) => {
      const parent = await this.parent(tx, actor, scope, true);
      return idempotent(
        tx,
        {
          tenantId: scope.tenantId,
          userId: actor.userId,
          scope: 'requirement.modules.batch',
          key,
          method: 'POST',
          path: scope.projectId + '/' + scope.requirementId,
          body,
          upgradeReplay: (result) => {
            const parsed = dto.businessModuleBatchResult.strip().parse(result);
            return Promise.resolve({
              ...parsed,
              items: parsed.items.filter((item) => body.names.includes(item.name)),
            });
          },
        },
        dto.businessModuleBatchResult,
        async () => {
          if (parent.businessModulesVersion !== body.version)
            throw new BusinessError(409, 'VERSION_CONFLICT');
          if (
            (body.sourceVersion !== undefined && body.sourceVersion !== parent.version) ||
            (body.prdVersion !== undefined && body.prdVersion !== parent.prdVersion)
          )
            throw new BusinessError(409, 'SOURCE_CHANGED');
          const existing = await tx.requirementBusinessModules.findMany({
            where: scope,
            select: { name: true },
          });
          const known = new Set(existing.map((m) => m.name));
          const names = [...new Set(body.names)].filter((name) => !known.has(name));
          if (existing.length + names.length > 100)
            throw new BusinessError(400, 'FIELD_VALIDATION', '每个需求最多保存 100 个业务模块。');
          const items = names.map((name) => ({
            id: newId(),
            requirementId: scope.requirementId,
            name,
            version: 0,
          }));
          if (items.length) {
            await tx.requirementBusinessModules.createMany({
              data: items.map((item) => ({ ...scope, ...item })),
            });
            await this.changed(tx, scope, actor, 'requirement.modules.add');
          }
          return { items, version: parent.businessModulesVersion + (items.length ? 1 : 0) };
        },
      );
    });
  }
  patch(
    actor: Actor,
    scope: ResourceScope,
    id: string,
    body: z.infer<typeof dto.businessModulePatch>,
  ) {
    return this.db.$transaction(async (tx) => {
      const parent = await this.parent(tx, actor, scope, true);
      const current = await tx.requirementBusinessModules.findFirst({
        where: { ...scope, id },
        select: { version: true },
      });
      if (!current) throw new BusinessError(404, 'NOT_FOUND');
      if (current.version !== body.version) throw new BusinessError(409, 'VERSION_CONFLICT');
      try {
        await tx.requirementBusinessModules.updateMany({
          where: { ...scope, id, version: body.version },
          data: { name: body.name, version: { increment: 1 } },
        });
      } catch (error) {
        // The scoped unique name constraint replaces a duplicate-name lookup.
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
          throw new BusinessError(409, 'STATE_CONFLICT', '该需求已存在同名业务模块。');
        throw error;
      }
      await this.changed(tx, scope, actor, 'requirement.modules.rename');
      return {
        item: {
          id,
          requirementId: scope.requirementId,
          name: body.name,
          version: body.version + 1,
        },
        version: parent.businessModulesVersion + 1,
      };
    });
  }
  remove(
    actor: Actor,
    scope: ResourceScope,
    id: string,
    body: z.infer<typeof dto.businessModuleDelete>,
  ) {
    return this.db.$transaction(async (tx) => {
      const parent = await this.parent(tx, actor, scope, true);
      const current = await tx.requirementBusinessModules.findFirst({
        where: { ...scope, id },
        select: { version: true },
      });
      if (!current) throw new BusinessError(404, 'NOT_FOUND');
      if (current.version !== body.version) throw new BusinessError(409, 'VERSION_CONFLICT');
      await tx.testCases.updateMany({
        where: { ...scope, businessModuleId: id },
        data: { businessModuleId: null, version: { increment: 1 }, updatedBy: actor.userId },
      });
      await tx.requirementBusinessModules.deleteMany({ where: { ...scope, id } });
      await this.changed(tx, scope, actor, 'requirement.modules.delete');
      return { version: parent.businessModulesVersion + 1 };
    });
  }
}
