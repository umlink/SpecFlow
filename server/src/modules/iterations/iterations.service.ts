import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { dbTransaction } from '../../common/utils/db-transaction.js';
import { iterationStatistics } from './iteration-queries.js';
import { iterationSummary } from './dto/iteration-statistics.dto.js';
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
import { AttachmentsService } from '../attachments/attachments.service.js';
import type { Actor } from '../identity/actor.js';
import { iterationResponseSchema, iterationListItemSchema } from './dto/iterations.dto.js';
import type { IterationCreate, IterationPatch, iterationListQuery } from './dto/iterations.dto.js';
type Tx = Prisma.TransactionClient;
const snapshotCount = z
  .union([z.number(), z.bigint()])
  .transform(Number)
  .pipe(z.number().int().nonnegative().max(4294967295));
const emptySchema = z.strictObject({});

@Injectable()
export class IterationsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly attachments: AttachmentsService,
  ) {}

  private async row(tx: Tx, tenantId: string, projectId: string, id: string, lock = false) {
    if (lock)
      await tx.$queryRaw`SELECT id FROM iterations WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id=${id} FOR UPDATE`;
    const row = await tx.iterations.findFirst({ where: { tenantId, projectId, id } });
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return row;
  }
  private async view(
    tx: Tx,
    row: Iterations,
    counts?: {
      requirementCount: number;
      taskCount: number;
      closed?: { requirementCount: number; taskCount: number; closeSeq: number } | null;
    },
  ) {
    const closed =
      row.status === 'completed'
        ? (counts?.closed ??
          (await tx.iterationCloseSnapshots
            .findFirst({
              where: { tenantId: row.tenantId, iterationId: row.id },
              orderBy: { closeSeq: 'desc' },
              select: {
                closeSeq: true,
                requirementCount: true,
                completedCount: true,
                cancelledCount: true,
                remainingCount: true,
              },
            })
            .then((value) =>
              value
                ? {
                    closeSeq: value.closeSeq,
                    requirementCount: value.requirementCount,
                    taskCount: value.completedCount + value.cancelledCount + value.remainingCount,
                  }
                : null,
            )))
        : null;
    const [requirementCount, taskCount] = closed
      ? [closed.requirementCount, closed.taskCount]
      : counts
        ? [counts.requirementCount, counts.taskCount]
        : await Promise.all([
            tx.requirements.count({
              where: { tenantId: row.tenantId, projectId: row.projectId, iterationId: row.id },
            }),
            tx.tasks.count({
              where: { tenantId: row.tenantId, projectId: row.projectId, iterationId: row.id },
            }),
          ]);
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
            closeSeq: closed?.closeSeq ?? null,
          }
        : null,
      requirementCount,
      taskCount,
    });
  }
  async velocity(actor: Actor, tenantId: string, projectId: string) {
    return runHeavyQuery(tenantId, () =>
      this.db.$transaction(async (tx) => {
        await this.access.project(actor, tenantId, projectId, { tx });
        const rows = z
          .array(
            z.object({
              iterationId: z.string(),
              code: z.string(),
              name: z.string(),
              closeSeq: snapshotCount,
              closedAt: z.date(),
              completedCount: snapshotCount,
            }),
          )
          .parse(
            await tx.$queryRaw`
        SELECT /*+ MAX_EXECUTION_TIME(2000) */ s.iteration_id AS iterationId,i.code,
          COALESCE(JSON_UNQUOTE(JSON_EXTRACT(s.snapshot_json,'$.iteration.name')),i.name) AS name,
          s.close_seq AS closeSeq,s.closed_at AS closedAt,s.completed_count AS completedCount
        FROM iteration_close_snapshots s JOIN iterations i ON i.id=s.iteration_id AND i.tenant_id=s.tenant_id
        WHERE s.tenant_id=${tenantId} AND i.project_id=${projectId}
          AND NOT EXISTS (SELECT 1 FROM iteration_close_snapshots n WHERE n.iteration_id=s.iteration_id AND n.close_seq>s.close_seq)
        ORDER BY s.closed_at DESC,s.id DESC LIMIT 12`,
          );
        return {
          unit: 'tasks' as const,
          basis: 'latest_close_snapshot_per_iteration' as const,
          items: rows.reverse().map((row) => ({ ...row, closedAt: row.closedAt.toISOString() })),
        };
      }),
    );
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
      const [rows, total] = await Promise.all([
        tx.iterations.findMany({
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
        }),
        tx.iterations.count({ where }),
      ]);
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
      const latest = await tx.iterationCloseSnapshots.groupBy({
        by: ['iterationId'],
        where: {
          tenantId,
          iterationId: {
            in: rows.filter((row) => row.status === 'completed').map((row) => row.id),
          },
        },
        _max: { closeSeq: true },
      });
      const closeRows = latest.length
        ? await tx.iterationCloseSnapshots.findMany({
            where: {
              tenantId,
              OR: latest.map((row) => ({
                iterationId: row.iterationId,
                closeSeq: row._max.closeSeq ?? 0,
              })),
            },
            select: {
              iterationId: true,
              closeSeq: true,
              requirementCount: true,
              completedCount: true,
              cancelledCount: true,
              remainingCount: true,
            },
          })
        : [];
      const closes = new Map(
        closeRows.map((row) => [
          row.iterationId,
          {
            closeSeq: row.closeSeq,
            requirementCount: row.requirementCount,
            taskCount: row.completedCount + row.cancelledCount + row.remainingCount,
          },
        ]),
      );
      const reqCounts = new Map(requirements.map((row) => [row.iterationId, row._count]));
      const taskCounts = new Map(tasks.map((row) => [row.iterationId, row._count]));
      return {
        items: await Promise.all(
          rows.map(async (row) =>
            iterationListItemSchema.strip().parse(
              await this.view(
                tx,
                { ...row, goalMd: null },
                {
                  requirementCount: reqCounts.get(row.id) ?? 0,
                  taskCount: taskCounts.get(row.id) ?? 0,
                  closed: closes.get(row.id) ?? null,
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
  async responseInTransaction(
    tx: Prisma.TransactionClient,
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
  ) {
    await this.access.project(actor, tenantId, projectId, { tx });
    return this.view(tx, await this.row(tx, tenantId, projectId, id));
  }
  async get(actor: Actor, tenantId: string, projectId: string, id: string) {
    return runHeavyQuery(tenantId, () =>
      this.db.$transaction(async (tx) => {
        await this.access.project(actor, tenantId, projectId, { tx });
        await tx.$queryRaw`SELECT id FROM iterations WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id=${id} FOR SHARE`;
        const row = await this.row(tx, tenantId, projectId, id),
          response = await this.view(tx, row);
        if (row.status === 'completed') {
          const [snapshot] = await tx.$queryRaw<
            { summary: unknown }[]
          >`SELECT JSON_EXTRACT(snapshot_json,'$.summary') AS summary FROM iteration_close_snapshots WHERE tenant_id=${tenantId} AND iteration_id=${id} ORDER BY close_seq DESC LIMIT 1`;
          return {
            ...response,
            summary: snapshot ? iterationSummary.parse(snapshot.summary) : null,
          };
        }
        return {
          ...response,
          summary: await iterationStatistics(tx, tenantId, projectId, row, new Date()),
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
      const scope = await this.access.project(actor, tenantId, projectId, {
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
          await this.attachments.syncReferences(
            tx,
            actor,
            { tenantId, projectId, documentType: 'iteration', documentId: row.id },
            { mountIds: body.attachments.mountIds, markdown: row.goalMd ?? '' },
            scope,
          );
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'iteration.create',
            objectType: 'iteration',
            objectId: row.id,
          });
          return this.view(tx, row);
        },
      );
    });
  }
  async patch(actor: Actor, tenantId: string, projectId: string, id: string, body: IterationPatch) {
    return dbTransaction(this.db, async (tx) => {
      const scope = await this.access.project(actor, tenantId, projectId, {
        tx,
        write: true,
        manage: true,
      });
      const row = await this.row(tx, tenantId, projectId, id, true);
      if (row.status === 'completed') throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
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
      if (body.attachments || body.goalMd !== undefined) {
        const mountIds =
          body.attachments?.mountIds ??
          (
            await tx.attachmentReferences.findMany({
              where: {
                tenantId,
                projectId,
                documentType: 'iteration',
                documentId: id,
                referenceType: 'mount',
              },
              select: { attachmentId: true },
            })
          ).map((ref) => ref.attachmentId);
        await this.attachments.syncReferences(
          tx,
          actor,
          { tenantId, projectId, documentType: 'iteration', documentId: id },
          { mountIds, markdown: updated.goalMd ?? '' },
          scope,
        );
      }
      await writeAudit(tx, {
        tenantId,
        actorUserId: actor.userId,
        action: 'iteration.update',
        objectType: 'iteration',
        objectId: id,
      });
      return this.view(tx, updated);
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
          if (row.status !== 'planned' || row.actualStartedAt)
            throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
          const count =
            (await tx.requirements.count({ where: { tenantId, projectId, iterationId: id } })) +
            (await tx.tasks.count({ where: { tenantId, projectId, iterationId: id } }));
          if (count) throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
          await this.attachments.removeDocumentReferences(tx, actor, {
            tenantId,
            projectId,
            documentType: 'iteration',
            documentId: id,
          });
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
