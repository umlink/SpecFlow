import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { dbTransaction } from '../../common/utils/db-transaction.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { IterationCloseSnapshots } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { newId, setEventId } from '../../common/utils/id.js';
import { businessCodeReplay } from '../work-items/business-code.js';
import { idempotent } from '../../common/utils/idempotency.js';
import { writeAudit } from '../../common/utils/audit.js';
import { calendarDate, todayIn } from '../../common/utils/calendar.js';
import { runHeavyQuery } from '../../common/utils/query-budget.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { IterationsService } from './iterations.service.js';
import { iterationContext, iterationBurndown } from './iteration-queries.js';
import { iterationResponseSchema } from './dto/iterations.dto.js';
import * as dto from './dto/iteration-execution.dto.js';
import {
  requirementUnfinishedStatusValues,
  taskExecutionStatusValues,
} from '../work-items/work-item-status.js';
type Tx = Prisma.TransactionClient;
const closeSelect = {
  id: true,
  closeSeq: true,
  executionStartedAt: true,
  executionEndedAt: true,
  completedCount: true,
  cancelledCount: true,
  remainingCount: true,
  requirementCount: true,
  completedRequirementCount: true,
  cancelledRequirementCount: true,
  remainingRequirementCount: true,
  estimateHours: true,
  actualHours: true,
} satisfies Prisma.IterationCloseSnapshotsSelect;
type CloseRow = Pick<IterationCloseSnapshots, keyof typeof closeSelect>;
function closeView(row: CloseRow) {
  return {
    id: row.id,
    closeSeq: row.closeSeq,
    completedCount: row.completedCount,
    cancelledCount: row.cancelledCount,
    remainingCount: row.remainingCount,
    requirementCount: row.requirementCount,
    completedRequirementCount: row.completedRequirementCount,
    cancelledRequirementCount: row.cancelledRequirementCount,
    remainingRequirementCount: row.remainingRequirementCount,
    executionStartedAt: row.executionStartedAt.toISOString(),
    executionEndedAt: row.executionEndedAt.toISOString(),
    estimateHours: row.estimateHours.toFixed(2),
    actualHours: row.actualHours.toFixed(2),
  };
}
@Injectable()
export class IterationExecutionService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly iterations: IterationsService,
  ) {}
  private async row(tx: Tx, tenantId: string, projectId: string, id: string, exclusive = false) {
    if (exclusive)
      await tx.$queryRaw`SELECT id FROM iterations WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id=${id} FOR UPDATE`;
    const row = await tx.iterations.findFirst({ where: { tenantId, projectId, id } });
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return row;
  }
  private key(
    tx: Tx,
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    action: string,
    key: string,
    body: unknown,
  ) {
    return {
      tenantId,
      userId: actor.userId,
      scope: 'iteration.' + action,
      upgradeReplay: businessCodeReplay(tx, tenantId, projectId, 'I'),
      key,
      method: 'POST',
      path: `/tenants/${tenantId}/projects/${projectId}/iterations/${id}/${action}`,
      body,
    };
  }
  async start(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    action: 'start' | 'reopen',
    body: z.infer<typeof dto.executionCommand>,
    key: string,
  ) {
    return dbTransaction(this.db, async (tx) => {
      await this.access.project(actor, tenantId, projectId, {
        tx,
        write: true,
        manage: true,
        exclusiveProject: true,
      });
      const row = await this.row(tx, tenantId, projectId, id, true);
      return idempotent(
        tx,
        this.key(tx, actor, tenantId, projectId, id, action, key, body),
        iterationResponseSchema,
        async () => {
          if (row.version !== body.version)
            throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
          if (row.status !== (action === 'start' ? 'planned' : 'completed'))
            throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
          const active = await tx.$queryRaw<
            unknown[]
          >`SELECT id FROM iterations WHERE tenant_id=${tenantId} AND project_id=${projectId} AND status='active' FOR UPDATE`;
          if (active.length) throw new BusinessError(409, 'ITERATION_ALREADY_ACTIVE');
          if (row.plannedEndDate < row.plannedStartDate)
            throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION);
          const now = new Date();
          await tx.iterations.update({
            where: { id, version: row.version },
            data: {
              status: 'active',
              actualStartedAt: now,
              actualEndedAt: null,
              version: { increment: 1 },
            },
          });
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'iteration.' + action,
            objectType: 'iteration',
            objectId: id,
          });
          return this.iterations.responseInTransaction(tx, actor, tenantId, projectId, id);
        },
      );
    });
  }
  async preview(actor: Actor, tenantId: string, projectId: string, id: string) {
    return runHeavyQuery(tenantId, () =>
      this.db.$transaction(
        async (tx) => {
          const scope = await this.access.project(actor, tenantId, projectId, { tx, manage: true });
          if (scope.project.status !== 'active') throw new BusinessError(409, 'PROJECT_ARCHIVED');
          const row = await this.row(tx, tenantId, projectId, id);
          if (row.status !== 'active')
            throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
          const context = await iterationContext(tx, tenantId, projectId, row, new Date());
          return {
            version: row.version,
            summaryHash: context.summaryHash,
            summary: context.summary,
          };
        },
        { maxWait: 200, timeout: 10000 },
      ),
    );
  }
  async close(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    body: z.infer<typeof dto.closeCommand>,
    key: string,
  ) {
    return runHeavyQuery(tenantId, () =>
      dbTransaction(
        this.db,
        async (tx) => {
          await this.access.project(actor, tenantId, projectId, {
            tx,
            write: true,
            manage: true,
            exclusiveProject: true,
          });
          const row = await this.row(tx, tenantId, projectId, id, true);
          return idempotent(
            tx,
            this.key(tx, actor, tenantId, projectId, id, 'close', key, body),
            dto.closeResponse,
            async () => {
              if (row.version !== body.version)
                throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
              if (row.status !== 'active' || !row.actualStartedAt)
                throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
              const now = new Date(),
                context = await iterationContext(tx, tenantId, projectId, row, now);
              if (context.summaryHash !== body.summaryHash)
                throw new BusinessError(409, 'CONTEXT_CHANGED');
              const burndown = await iterationBurndown(
                tx,
                tenantId,
                projectId,
                row,
                now,
                context.summary.timezone,
              );
              const previous = await tx.iterationCloseSnapshots.aggregate({
                  where: { tenantId, iterationId: id },
                  _max: { closeSeq: true },
                }),
                seq = (previous._max.closeSeq ?? 0) + 1,
                snapshotId = newId();
              const snapshot = dto.snapshotBody.parse({
                schemaVersion: 1,
                iteration: {
                  id,
                  name: row.name,
                  plannedStartDate: row.plannedStartDate.toISOString().slice(0, 10),
                  plannedEndDate: row.plannedEndDate.toISOString().slice(0, 10),
                },
                summary: context.summary,
                tasks: context.tasks,
                requirements: context.requirements,
                burndown,
              });
              const s = context.summary;
              await tx.iterationCloseSnapshots.create({
                // Do not read the multi-megabyte JSON snapshot back after insertion.
                // The response uses only the already allocated snapshot ID.
                select: { id: true },
                data: {
                  id: snapshotId,
                  tenantId,
                  iterationId: id,
                  closeSeq: seq,
                  executionStartedAt: row.actualStartedAt,
                  executionEndedAt: now,
                  completedCount: s.completedCount,
                  cancelledCount: s.cancelledCount,
                  remainingCount: s.remainingCount,
                  requirementCount: s.requirementCount,
                  completedRequirementCount: s.completedRequirementCount,
                  cancelledRequirementCount: s.cancelledRequirementCount,
                  remainingRequirementCount: s.remainingRequirementCount,
                  estimateHours: new Prisma.Decimal(s.estimateHours),
                  actualHours: new Prisma.Decimal(s.actualHours),
                  snapshotJson: snapshot,
                  closedBy: actor.userId,
                  closedAt: now,
                },
              });
              const effectiveDate = calendarDate(todayIn(s.timezone, now));
              // Scope events are captured AFTER the immutable curve/snapshot. Carry-over must
              // not falsify its last remaining point as zero or change task/requirement state.
              await tx.$executeRaw`INSERT INTO iteration_scope_events(id,tenant_id,iteration_id,object_type,task_id,requirement_id,event_type,effective_date,actor_id,metadata,created_at) SELECT ${setEventId(newId(), Prisma.sql`t.id`)},${tenantId},${id},'task',t.id,NULL,'carried_over',${effectiveDate},${actor.userId},JSON_OBJECT('closeSnapshotId',${snapshotId}),UTC_TIMESTAMP(3) FROM tasks t WHERE t.tenant_id=${tenantId} AND t.project_id=${projectId} AND t.iteration_id=${id} AND t.status IN (${Prisma.join(taskExecutionStatusValues)})`;
              await tx.$executeRaw`INSERT INTO iteration_scope_events(id,tenant_id,iteration_id,object_type,task_id,requirement_id,event_type,effective_date,actor_id,metadata,created_at) SELECT ${setEventId(newId(), Prisma.sql`r.id`)},${tenantId},${id},'requirement',NULL,r.id,'carried_over',${effectiveDate},${actor.userId},JSON_OBJECT('closeSnapshotId',${snapshotId}),UTC_TIMESTAMP(3) FROM requirements r WHERE r.tenant_id=${tenantId} AND r.project_id=${projectId} AND r.iteration_id=${id} AND r.status IN (${Prisma.join(requirementUnfinishedStatusValues)})`;
              await tx.$executeRaw`UPDATE requirements SET has_close_snapshot=TRUE,iteration_id=IF(status IN (${Prisma.join(requirementUnfinishedStatusValues)}),NULL,iteration_id),version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE tenant_id=${tenantId} AND project_id=${projectId} AND iteration_id=${id} AND (has_close_snapshot=FALSE OR status IN (${Prisma.join(requirementUnfinishedStatusValues)})) ORDER BY id`;
              await tx.$executeRaw`UPDATE tasks SET has_close_snapshot=TRUE,iteration_id=IF(status IN (${Prisma.join(taskExecutionStatusValues)}),NULL,iteration_id),version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE tenant_id=${tenantId} AND project_id=${projectId} AND iteration_id=${id} AND (has_close_snapshot=FALSE OR status IN (${Prisma.join(taskExecutionStatusValues)})) ORDER BY id`;
              await tx.iterations.update({
                where: { id, version: row.version },
                data: { status: 'completed', actualEndedAt: now, version: { increment: 1 } },
              });
              await writeAudit(tx, {
                tenantId,
                actorUserId: actor.userId,
                action: 'iteration.close',
                objectType: 'iteration',
                objectId: id,
                metadata: {
                  closeSnapshotId: snapshotId,
                  closeSeq: seq,
                  remainingCount: s.remainingCount,
                  remainingRequirementCount: s.remainingRequirementCount,
                },
              });
              return {
                ...(await this.iterations.responseInTransaction(
                  tx,
                  actor,
                  tenantId,
                  projectId,
                  id,
                )),
                closeSnapshotId: snapshotId,
              };
            },
          );
        },
        // A measured 40k-task snapshot plus set-based carry-over exceeds the
        // initial 10s bulk budget over the remote DB link. Keep this command
        // bounded without weakening atomicity or ordinary transaction budgets.
        { maxWait: 200, timeout: 30000 },
      ),
    );
  }
  async closes(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    query: z.infer<typeof dto.closeListQuery>,
  ) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      await this.row(tx, tenantId, projectId, id);
      const where = { tenantId, iterationId: id };
      const [rows, total] = await Promise.all([
        tx.iterationCloseSnapshots.findMany({
          where,
          select: closeSelect,
          orderBy: { closeSeq: 'desc' },
          skip: query.offset,
          take: query.limit,
        }),
        tx.iterationCloseSnapshots.count({ where }),
      ]);
      return { items: rows.map(closeView), total, offset: query.offset, limit: query.limit };
    });
  }
  async closeDetail(actor: Actor, tenantId: string, projectId: string, id: string, seq: number) {
    if (!Number.isSafeInteger(seq) || seq < 1 || seq > 4294967295)
      throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION);
    return runHeavyQuery(tenantId, () =>
      this.db.$transaction(
        async (tx) => {
          await this.access.project(actor, tenantId, projectId, { tx });
          await this.row(tx, tenantId, projectId, id);
          const row = await tx.iterationCloseSnapshots.findFirst({
            where: { tenantId, iterationId: id, closeSeq: seq },
            select: { ...closeSelect, snapshotJson: true },
          });
          if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          return { ...closeView(row), snapshot: dto.snapshotBody.parse(row.snapshotJson) };
        },
        // This explicit full-snapshot read has the same measured bulk transfer
        // cost as preview; both consume a heavy-query slot and remain bounded.
        { maxWait: 200, timeout: 10000 },
      ),
    );
  }
  async burndown(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    query: z.infer<typeof dto.burndownQuery>,
  ) {
    return runHeavyQuery(tenantId, () =>
      this.db.$transaction(async (tx) => {
        await this.access.project(actor, tenantId, projectId, { tx });
        const row = await this.row(tx, tenantId, projectId, id);
        if (query.closeSeq || row.status === 'completed') {
          const [snapshot] = z.array(z.object({ burndown: dto.burndownResponse })).parse(
            await tx.$queryRaw`
              SELECT /*+ MAX_EXECUTION_TIME(2000) */ JSON_EXTRACT(snapshot_json,'$.burndown') AS burndown
              FROM iteration_close_snapshots WHERE tenant_id=${tenantId} AND iteration_id=${id}
              ${query.closeSeq ? Prisma.sql`AND close_seq=${query.closeSeq}` : Prisma.empty}
              ORDER BY close_seq DESC LIMIT 1`,
          );
          if (!snapshot) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          return snapshot.burndown;
        }
        const settings = await tx.tenantSettings.findUniqueOrThrow({
          where: { tenantId },
          select: { timezone: true },
        });
        return iterationBurndown(tx, tenantId, projectId, row, new Date(), settings.timezone);
      }),
    );
  }
}
