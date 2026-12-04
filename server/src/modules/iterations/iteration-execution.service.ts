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
const releaseRiskRow = dto.iterationRisks.shape.tasks.element.extend({
  kind: z.enum(['tasks', 'testCases', 'defects']),
});

@Injectable()
export class IterationExecutionService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly iterations: IterationsService,
  ) {}

  private async row(tx: Tx, tenantId: string, projectId: string, id: string, exclusive = false) {
    if (exclusive)
      await tx.$queryRaw`SELECT id FROM iterations FORCE INDEX (PRIMARY) WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id=${id} FOR UPDATE`;
    const row = await tx.iterations.findFirst({ where: { tenantId, projectId, id } });
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return row;
  }

  private async risks(tx: Tx, tenantId: string, projectId: string, iterationId: string) {
    const rows = z.array(releaseRiskRow).parse(
      await tx.$queryRaw`
      SELECT 'tasks' AS kind, t.id, t.code, t.title, t.status
      FROM tasks t
      WHERE t.tenant_id=${tenantId} AND t.project_id=${projectId} AND t.iteration_id=${iterationId}
        AND t.status IN (${Prisma.join(taskExecutionStatusValues)})
      UNION ALL
      SELECT 'testCases', c.id, c.code, c.title, c.execution_status
      FROM requirements r
      JOIN test_cases c ON c.requirement_id=r.id AND c.tenant_id=r.tenant_id AND c.project_id=r.project_id
      WHERE r.tenant_id=${tenantId} AND r.project_id=${projectId} AND r.iteration_id=${iterationId}
        AND c.state='active' AND c.execution_status<>'passed'
      UNION ALL
      SELECT 'defects', d.id, d.code, d.title, d.status
      FROM requirements r
      JOIN defects d ON d.requirement_id=r.id AND d.tenant_id=r.tenant_id AND d.project_id=r.project_id
      WHERE r.tenant_id=${tenantId} AND r.project_id=${projectId} AND r.iteration_id=${iterationId}
        AND d.status<>'closed'
      ORDER BY id ASC
    `,
    );
    const risks: z.infer<typeof dto.iterationRisks> = { tasks: [], testCases: [], defects: [] };
    for (const { kind, ...item } of rows) risks[kind].push(item);
    return risks;
  }

  /** Only called for release, after taking the target iteration's primary-key lock. */
  private async lockReleaseScope(tx: Tx, tenantId: string, projectId: string, iterationId: string) {
    // Incoming requirements and tasks need the iteration FK lock. Incoming tests
    // and defects need the requirement FK locks, so freeze parents before children.
    await tx.$queryRaw`
      SELECT id FROM requirements FORCE INDEX (idx_req_project_iteration)
      WHERE tenant_id=${tenantId} AND project_id=${projectId} AND iteration_id=${iterationId}
      FOR UPDATE
    `;
    // Read the non-indexed title to lock the clustered record too. Every current
    // row matters, including rows which can become a risk during confirmation.
    await tx.$queryRaw`
      SELECT t.id, CHAR_LENGTH(t.title) AS titleLength
      FROM tasks t FORCE INDEX (idx_tasks_project_iteration)
      WHERE t.tenant_id=${tenantId} AND t.project_id=${projectId} AND t.iteration_id=${iterationId}
      FOR SHARE
    `;
    await tx.$queryRaw`
      SELECT c.id, CHAR_LENGTH(c.title) AS titleLength
      FROM requirements r FORCE INDEX (idx_req_project_iteration)
      STRAIGHT_JOIN test_cases c FORCE INDEX (idx_test_cases_requirement)
        ON c.tenant_id=r.tenant_id AND c.project_id=r.project_id AND c.requirement_id=r.id
      WHERE r.tenant_id=${tenantId} AND r.project_id=${projectId} AND r.iteration_id=${iterationId}
      FOR SHARE OF c
    `;
    await tx.$queryRaw`
      SELECT d.id, CHAR_LENGTH(d.title) AS titleLength
      FROM requirements r FORCE INDEX (idx_req_project_iteration)
      STRAIGHT_JOIN defects d FORCE INDEX (idx_defects_requirement_status)
        ON d.tenant_id=r.tenant_id AND d.project_id=r.project_id AND d.requirement_id=r.id
      WHERE r.tenant_id=${tenantId} AND r.project_id=${projectId} AND r.iteration_id=${iterationId}
      FOR SHARE OF d
    `;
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
      dbTransaction(
        this.db,
        async (tx) => {
          await this.access.project(actor, tenantId, projectId, {
            tx,
            write: true,
            manage: true,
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

              if (publishing && !body.riskHash)
                throw new BusinessError(
                  400,
                  commonErrorCodes.FIELD_VALIDATION,
                  'Preview the release before confirming.',
                );
              if (publishing) await this.lockReleaseScope(tx, tenantId, projectId, id);
              const risks = publishing ? await this.risks(tx, tenantId, projectId, id) : null;
              if (risks) {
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
              const updated = await tx.iterations.update({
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
              return this.iterations.responseForAuthorizedRow(tx, updated);
            },
          );
        },
        publishing ? { isolationLevel: 'ReadCommitted' } : undefined,
      );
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
