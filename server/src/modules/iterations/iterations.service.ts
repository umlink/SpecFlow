import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { dbTransaction } from '../../common/utils/db-transaction.js';
import { iterationStatistics } from './iteration-queries.js';
import { runHeavyQuery } from '../../common/utils/query-budget.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Iterations } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { newId } from '../../common/utils/id.js';
import { businessCodeReplay, nextBusinessCode } from '../work-items/business-code.js';
import { idempotent } from '../../common/utils/idempotency.js';
import { calendarDate } from '../../common/utils/calendar.js';
import { writeAudit } from '../../common/utils/audit.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { iterationResponseSchema, iterationListItemSchema } from './dto/iterations.dto.js';
import type { IterationCreate, IterationPatch, iterationListQuery } from './dto/iterations.dto.js';
type Tx = Prisma.TransactionClient;
const emptySchema = z.strictObject({});
const iterationCountsSchema = z.tuple([
  z.object({
    requirementCount: z.coerce.number().int().nonnegative(),
    taskCount: z.coerce.number().int().nonnegative(),
  }),
]);

@Injectable()
export class IterationsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
  ) {}

  private async row(tx: Tx, tenantId: string, projectId: string, id: string, lock = false) {
    if (lock)
      await tx.$queryRaw`SELECT id FROM iterations WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id=${id} FOR UPDATE`;
    const row = await tx.iterations.findFirst({ where: { tenantId, projectId, id } });
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return row;
  }
  async responseForAuthorizedRow(
    tx: Tx,
    row: Iterations,
    counts?: {
      requirementCount: number;
      taskCount: number;
    },
  ) {
    const { tenantId, projectId, id } = row;
    const { requirementCount, taskCount } =
      counts ??
      iterationCountsSchema.parse(
        await tx.$queryRaw`
        SELECT
          (SELECT COUNT(*) FROM requirements WHERE tenant_id=${tenantId} AND project_id=${projectId} AND iteration_id=${id}) AS requirementCount,
          (SELECT COUNT(*) FROM tasks WHERE tenant_id=${tenantId} AND project_id=${projectId} AND iteration_id=${id}) AS taskCount
      `,
      )[0];
    return iterationResponseSchema.parse({
      id: row.id,
      code: row.code,
      name: row.name,
      goalMd: row.goalMd,
      status: row.status,
      plannedStartDate: row.plannedStartDate.toISOString().slice(0, 10),
      plannedEndDate: row.plannedEndDate.toISOString().slice(0, 10),
      actualStartedAt: row.actualStartedAt?.toISOString() ?? null,
      actualEndedAt: row.actualEndedAt?.toISOString() ?? null,
      version: row.version,
      currentExecution: row.actualStartedAt
        ? {
            startedAt: row.actualStartedAt.toISOString(),
            endedAt: row.actualEndedAt?.toISOString() ?? null,
          }
        : null,
      requirementCount,
      taskCount,
    });
  }
  async names(actor: Actor, tenantId: string, projectId: string) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const items = await tx.iterations.findMany({
        where: { tenantId, projectId },
        select: { id: true, name: true, status: true },
      });
      return { items };
    });
  }
  async list(
    actor: Actor,
    tenantId: string,
    projectId: string,
    query: z.infer<typeof iterationListQuery>,
  ) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const where = {
        tenantId,
        projectId,
        ...(query.code ? { code: query.code } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.q
          ? { OR: [{ name: { contains: query.q } }, { code: { contains: query.q } }] }
          : {}),
      };
      const rows = await tx.iterations.findMany({
        where,
        orderBy: [{ plannedStartDate: 'desc' }, { id: 'desc' }],
        skip: query.offset,
        take: query.limit,
        select: {
          id: true,
          code: true,
          tenantId: true,
          projectId: true,
          name: true,
          status: true,
          plannedStartDate: true,
          plannedEndDate: true,
          actualStartedAt: true,
          actualEndedAt: true,
          createdBy: true,
          version: true,
          createdAt: true,
          updatedAt: true,
        },
      });
      const total =
        query.offset === 0 && rows.length < query.limit
          ? rows.length
          : await tx.iterations.count({ where });
      const ids = rows.map((row) => row.id);
      const [requirements, tasks] = await Promise.all([
        tx.requirements.groupBy({
          by: ['iterationId'],
          where: { tenantId, projectId, iterationId: { in: ids } },
          _count: true,
        }),
        tx.tasks.groupBy({
          by: ['iterationId'],
          where: { tenantId, projectId, iterationId: { in: ids } },
          _count: true,
        }),
      ]);
      const reqCounts = new Map(requirements.map((row) => [row.iterationId, row._count]));
      const taskCounts = new Map(tasks.map((row) => [row.iterationId, row._count]));
      return {
        items: await Promise.all(
          rows.map(async (row) =>
            iterationListItemSchema.strip().parse(
              await this.responseForAuthorizedRow(
                tx,
                { ...row, goalMd: null },
                {
                  requirementCount: reqCounts.get(row.id) ?? 0,
                  taskCount: taskCounts.get(row.id) ?? 0,
                },
              ),
            ),
          ),
        ),
        total,
        offset: query.offset,
        limit: query.limit,
      };
    });
  }
  async get(actor: Actor, tenantId: string, projectId: string, id: string) {
    return runHeavyQuery(tenantId, () =>
      this.db.$transaction(async (tx) => {
        await this.access.project(actor, tenantId, projectId, { tx });
        await tx.$queryRaw`SELECT id FROM iterations WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id=${id} FOR SHARE`;
        const row = await this.row(tx, tenantId, projectId, id),
          response = await this.responseForAuthorizedRow(tx, row);
        return {
          ...response,
          summary: await iterationStatistics(
            tx,
            tenantId,
            projectId,
            row,
            row.actualEndedAt ?? new Date(),
          ),
        };
      }),
    );
  }
  async create(
    actor: Actor,
    tenantId: string,
    projectId: string,
    body: IterationCreate,
    key: string,
  ) {
    return dbTransaction(this.db, async (tx) => {
      await this.access.project(actor, tenantId, projectId, {
        tx,
        write: true,
        manage: true,
      });
      return idempotent(
        tx,
        {
          tenantId,
          userId: actor.userId,
          scope: 'iteration.create',
          upgradeReplay: businessCodeReplay(tx, tenantId, projectId, 'I'),
          validateReplay: async (result) => {
            if (
              !(await tx.iterations.findFirst({
                where: { tenantId, projectId, id: result.id },
                select: { id: true },
              }))
            )
              throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          },
          key,
          method: 'POST',
          path: `/tenants/${tenantId}/projects/${projectId}/iterations`,
          body: { ...body, goalMd: body.goalMd ?? null },
        },
        iterationResponseSchema,
        async () => {
          const row = await tx.iterations.create({
            data: {
              id: newId(),
              code: await nextBusinessCode(tx, tenantId, projectId, 'I'),
              tenantId,
              projectId,
              name: body.name,
              goalMd: body.goalMd ?? null,
              plannedStartDate: calendarDate(body.plannedStartDate),
              plannedEndDate: calendarDate(body.plannedEndDate),
              createdBy: actor.userId,
            },
          });
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'iteration.create',
            objectType: 'iteration',
            objectId: row.id,
          });
          return this.responseForAuthorizedRow(tx, row);
        },
      );
    });
  }
  async patch(actor: Actor, tenantId: string, projectId: string, id: string, body: IterationPatch) {
    return dbTransaction(this.db, async (tx) => {
      await this.access.project(actor, tenantId, projectId, {
        tx,
        write: true,
        manage: true,
      });
      const row = await this.row(tx, tenantId, projectId, id, true);
      if (row.status === 'published') throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
      if (row.version !== body.version)
        throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
      const start = body.plannedStartDate
        ? calendarDate(body.plannedStartDate)
        : row.plannedStartDate;
      const end = body.plannedEndDate ? calendarDate(body.plannedEndDate) : row.plannedEndDate;
      if (start > end) throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION);
      const updated = await tx.iterations.update({
        where: { id, version: body.version },
        data: {
          ...(body.name === undefined ? {} : { name: body.name }),
          ...(body.goalMd === undefined ? {} : { goalMd: body.goalMd }),
          plannedStartDate: start,
          plannedEndDate: end,
          version: { increment: 1 },
        },
      });
      await writeAudit(tx, {
        tenantId,
        actorUserId: actor.userId,
        action: 'iteration.update',
        objectType: 'iteration',
        objectId: id,
      });
      return this.responseForAuthorizedRow(tx, updated);
    });
  }
  async remove(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    version: number,
    key: string,
  ) {
    return dbTransaction(this.db, async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx, write: true, manage: true });
      const row = await this.row(tx, tenantId, projectId, id, true);
      await idempotent(
        tx,
        {
          tenantId,
          userId: actor.userId,
          scope: 'iteration.delete',
          key,
          method: 'DELETE',
          path: `/tenants/${tenantId}/projects/${projectId}/iterations/${id}`,
          body: { version },
        },
        emptySchema,
        async () => {
          if (row.version !== version)
            throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
          if (row.status !== 'not_started' || row.actualStartedAt)
            throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
          const [{ hasWork }] = z
            .tuple([z.object({ hasWork: z.union([z.boolean(), z.number(), z.bigint()]) })])
            .parse(
              await tx.$queryRaw`
              SELECT (
                EXISTS(SELECT 1 FROM requirements WHERE tenant_id=${tenantId} AND project_id=${projectId} AND iteration_id=${id}) OR
                EXISTS(SELECT 1 FROM tasks WHERE tenant_id=${tenantId} AND project_id=${projectId} AND iteration_id=${id})
              ) AS hasWork
            `,
            );
          if (hasWork) throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
          await tx.iterations.delete({ where: { id, version } });
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'iteration.delete',
            objectType: 'iteration',
            objectId: id,
          });
          return {};
        },
      );
    });
  }
}
