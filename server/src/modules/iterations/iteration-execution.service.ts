import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { dbTransaction } from '../../common/utils/db-transaction.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { newId } from '../../common/utils/id.js';
import { idempotent, requestHash } from '../../common/utils/idempotency.js';
import { writeAudit } from '../../common/utils/audit.js';
import { runHeavyQuery } from '../../common/utils/query-budget.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { IterationsService } from './iterations.service.js';
import { iterationBurndown } from './iteration-queries.js';
import { iterationResponseSchema } from './dto/iterations.dto.js';
import { iterationStatus, iterationStatusValues } from './iteration-status.js';
import * as dto from './dto/iteration-execution.dto.js';
import { taskExecutionStatusValues } from '../work-items/work-item-status.js';

type Tx = Prisma.TransactionClient;
const riskSelect = { id: true, code: true, title: true, status: true } as const;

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

  private async risks(tx: Tx, tenantId: string, projectId: string, iterationId: string) {
    const scope = { tenantId, projectId };
    const requirement = { ...scope, iterationId };
    const [tasks, testCases, defects] = await Promise.all([
      tx.tasks.findMany({
        where: { ...requirement, status: { in: [...taskExecutionStatusValues] } },
        select: riskSelect,
        orderBy: { id: 'asc' },
      }),
      tx.testCases.findMany({
        where: { ...scope, state: 'active', executionStatus: { not: 'passed' }, requirement },
        select: { id: true, code: true, title: true, executionStatus: true },
        orderBy: { id: 'asc' },
      }),
      tx.defects.findMany({
        where: { ...scope, status: { not: 'closed' }, requirementIdRelation: requirement },
        select: riskSelect,
        orderBy: { id: 'asc' },
      }),
    ]);
    return dto.iterationRisks.parse({
      tasks,
      testCases: testCases.map(({ executionStatus, ...item }) => ({
        ...item,
        status: executionStatus,
      })),
      defects,
    });
  }

  async preview(actor: Actor, tenantId: string, projectId: string, id: string) {
    return runHeavyQuery(tenantId, () =>
      this.db.$transaction(async (tx) => {
        const scope = await this.access.project(actor, tenantId, projectId, { tx, manage: true });
        if (scope.project.status !== 'active') throw new BusinessError(409, 'PROJECT_ARCHIVED');
        const row = await this.row(tx, tenantId, projectId, id);
        if (row.status !== 'pending_release')
          throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
        const risks = await this.risks(tx, tenantId, projectId, id);
        return { version: row.version, riskHash: requestHash(risks), risks };
      }),
    );
  }

  async transition(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    body: z.infer<typeof dto.executionCommand>,
    key: string,
  ) {
    const publishing = body.to === 'published';
    const execute = () =>
      dbTransaction(this.db, async (tx) => {
        await this.access.project(actor, tenantId, projectId, {
          tx,
          write: true,
          manage: true,
          exclusiveProject: publishing,
        });
        const row = await this.row(tx, tenantId, projectId, id, true);
        return idempotent(
          tx,
          {
            tenantId,
            userId: actor.userId,
            scope: 'iteration.transition',
            method: 'POST',
            path: `/tenants/${tenantId}/projects/${projectId}/iterations/${id}/transition`,
            key,
            body,
          },
          iterationResponseSchema,
          async () => {
            if (row.version !== body.version)
              throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
            const from = iterationStatus.parse(row.status);
            const before = iterationStatusValues.indexOf(from);
            const after = iterationStatusValues.indexOf(body.to);
            const backward = after < before;
            if (from === 'published' || (!backward && after !== before + 1))
              throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
            const reason = body.reasonMd || null;
            if (backward && !reason)
              throw new BusinessError(
                400,
                commonErrorCodes.FIELD_VALIDATION,
                'A rollback reason is required.',
              );
            if (!publishing && (body.riskHash || body.confirmRisk))
              throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION);

            const risks = publishing ? await this.risks(tx, tenantId, projectId, id) : null;
            if (risks) {
              if (!body.riskHash)
                throw new BusinessError(
                  400,
                  commonErrorCodes.FIELD_VALIDATION,
                  'Preview the release before confirming.',
                );
              if (requestHash(risks) !== body.riskHash)
                throw new BusinessError(409, 'CONTEXT_CHANGED');
              if (
                (risks.tasks.length || risks.testCases.length || risks.defects.length) &&
                (!reason || !body.confirmRisk)
              )
                throw new BusinessError(
                  400,
                  commonErrorCodes.FIELD_VALIDATION,
                  'Confirm the release risks and enter an explanation.',
                );
            }
            const now = new Date();
            const version = row.version + 1;
            await tx.iterations.update({
              where: { id, version: row.version },
              data: {
                status: body.to,
                version,
                ...(body.to === 'in_development' && !row.actualStartedAt
                  ? { actualStartedAt: now }
                  : {}),
                ...(publishing ? { actualEndedAt: now } : {}),
              },
            });
            await tx.iterationStatusHistories.create({
              data: {
                id: newId(),
                iterationId: id,
                version,
                fromStatus: from,
                toStatus: body.to,
                actorId: actor.userId,
                reasonMd: reason,
                risks: risks ?? Prisma.DbNull,
                createdAt: now,
              },
            });
            await writeAudit(tx, {
              tenantId,
              actorUserId: actor.userId,
              action: 'iteration.transition',
              objectType: 'iteration',
              objectId: id,
              metadata: { from, to: body.to, version },
            });
            return this.iterations.responseInTransaction(tx, actor, tenantId, projectId, id);
          },
        );
      });
    return publishing ? runHeavyQuery(tenantId, execute) : execute();
  }

  async history(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    query: z.infer<typeof dto.historyQuery>,
  ) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      await this.row(tx, tenantId, projectId, id);
      const where = { iterationId: id, ...(query.recordId ? { id: query.recordId } : {}) };
      const [rows, total] = await Promise.all([
        tx.iterationStatusHistories.findMany({
          where,
          orderBy: { version: 'desc' },
          skip: query.offset,
          take: query.limit,
          select: {
            id: true,
            fromStatus: true,
            toStatus: true,
            reasonMd: true,
            createdAt: true,
            risks: query.summary !== 'true',
            actor: { select: { id: true, displayName: true } },
          },
        }),
        tx.iterationStatusHistories.count({ where }),
      ]);
      return dto.iterationHistory.parse({
        items: rows.map((row) => ({
          id: row.id,
          from: row.fromStatus,
          to: row.toStatus,
          actor: row.actor,
          reasonMd: row.reasonMd,
          risks: row.risks ?? null,
          createdAt: row.createdAt.toISOString(),
        })),
        total,
      });
    });
  }

  async burndown(actor: Actor, tenantId: string, projectId: string, id: string) {
    return runHeavyQuery(tenantId, () =>
      this.db.$transaction(async (tx) => {
        await this.access.project(actor, tenantId, projectId, { tx });
        const row = await this.row(tx, tenantId, projectId, id);
        const settings = await tx.tenantSettings.findUniqueOrThrow({
          where: { tenantId },
          select: { timezone: true },
        });
        return iterationBurndown(
          tx,
          tenantId,
          projectId,
          row,
          row.actualEndedAt ?? new Date(),
          settings.timezone,
        );
      }),
    );
  }
}
