import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { dbTransaction } from '../../common/utils/db-transaction.js';
import { newId } from '../../common/utils/id.js';
import { writeAudit } from '../../common/utils/audit.js';
import { idempotent } from '../../common/utils/idempotency.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import * as dto from './dto/testing-runs.dto.js';
import * as testingDto from './dto/testing.dto.js';

const OPEN_LIMIT_PER_CASE = 20;

const itemSelect = {
  id: true,
  caseId: true,
  caseVersion: true,
  stepId: true,
  issueType: true,
  questionMd: true,
  observationMd: true,
  expectedMd: true,
  sourceChannel: true,
  actorId: true,
  tokenId: true,
  runId: true,
  runItemId: true,
  state: true,
  version: true,
  resolution: true,
  resolutionReasonMd: true,
  resolvedBy: true,
  resolvedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.TestCaseClarificationsSelect;
type Row = Prisma.TestCaseClarificationsGetPayload<{ select: typeof itemSelect }>;

function view(row: Row): z.infer<typeof dto.clarificationResponse> {
  return dto.clarificationResponse.parse({
    id: row.id,
    caseId: row.caseId,
    caseVersion: row.caseVersion,
    stepId: row.stepId,
    issueType: row.issueType,
    questionMd: row.questionMd,
    observationMd: row.observationMd,
    expectedMd: row.expectedMd,
    sourceChannel: row.sourceChannel,
    actorId: row.actorId,
    state: row.state,
    version: row.version,
    resolution: row.resolution,
    resolutionReasonMd: row.resolutionReasonMd,
    resolvedBy: row.resolvedBy,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

@Injectable()
export class TestingClarificationsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
  ) {}

  async listByCase(actor: Actor, tenantId: string, projectId: string, caseId: string) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const [rows, total] = await Promise.all([
        tx.testCaseClarifications.findMany({
          where: { tenantId, projectId, caseId },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 200,
          select: itemSelect,
        }),
        tx.testCaseClarifications.count({ where: { tenantId, projectId, caseId } }),
      ]);
      return dto.clarificationList.parse({ items: rows.map(view), total });
    });
  }

  /** Humans raise marks via JWT; AI via MCP is limited to cases inside its own
   * claimed, running, leased batch. Only humans can resolve. */
  async create(
    actor: Actor,
    tenantId: string,
    projectId: string,
    caseId: string,
    body: z.infer<typeof dto.clarificationCreate>,
    key: string,
  ) {
    return dbTransaction(
      this.db,
      async (tx) => {
        await this.access.project(actor, tenantId, projectId, { tx, write: true });
        const isAi = Boolean(actor.personalTokenId);
        if (isAi) await this.assertAiExecutionGrant(tx, actor);
        return idempotent(
          tx,
          {
            tenantId,
            userId: actor.userId,
            scope: 'testing.clarification.create',
            key,
            method: 'POST',
            path: `/tenants/${tenantId}/projects/${projectId}/test-cases/${caseId}/clarifications`,
            body,
            validateReplay: async (result) => {
              const exists = await tx.testCaseClarifications.findFirst({
                where: { id: result.id, tenantId, projectId, caseId },
                select: { id: true },
              });
              if (!exists) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
            },
          },
          dto.clarificationResponse,
          async () => {
            let channel: 'human' | 'ai' = 'human';
            if (isAi) {
              if (!body.runId || !body.runItemId) {
                throw new BusinessError(
                  403,
                  commonErrorCodes.FORBIDDEN,
                  'AI marks must reference their own running batch item.',
                );
              }
              await this.assertOwnLeasedItem(
                tx,
                actor,
                body.runId,
                body.runItemId,
                body.claimId ?? null,
                caseId,
              );
              channel = 'ai';
            }
            const testCase = await tx.testCases.findFirst({
              where: { tenantId, projectId, id: caseId },
              select: {
                id: true,
                requirementId: true,
                version: true,
                state: true,
                clarityRevision: true,
              },
            });
            if (!testCase) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
            if (testCase.version !== body.caseVersion) {
              throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
            }
            if (testCase.state !== 'active') {
              throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT, 'Case is retired.');
            }
            if (body.stepId) {
              const storedCase = await tx.testCases.findFirst({
                where: { id: caseId },
                select: { stepsJson: true },
              });
              const steps = storedCase
                ? testingDto.testCaseResponse.shape.steps.parse(storedCase.stepsJson)
                : [];
              if (!steps.some((step) => step.stepId === body.stepId)) {
                throw new BusinessError(400, 'INVALID_VALUE', 'Unknown stepId.');
              }
            }
            await tx.$queryRaw`SELECT id FROM test_cases
          WHERE id=${caseId} AND tenant_id=${tenantId} AND project_id=${projectId} FOR UPDATE`;
            const openCount = await tx.testCaseClarifications.count({
              where: { tenantId, projectId, caseId, state: 'open' },
            });
            if (openCount >= OPEN_LIMIT_PER_CASE) {
              throw new BusinessError(409, 'STATE_CONFLICT', 'Too many open clarifications.');
            }
            const row = await tx.testCaseClarifications.create({
              data: {
                id: newId(),
                tenantId,
                projectId,
                requirementId: testCase.requirementId,
                caseId,
                caseVersion: body.caseVersion,
                stepId: body.stepId ?? null,
                issueType: body.issueType,
                questionMd: body.questionMd,
                observationMd: body.observationMd ?? null,
                expectedMd: body.expectedMd ?? null,
                sourceChannel: channel,
                actorId: actor.userId,
                tokenId: actor.personalTokenId,
                runId: body.runId ?? null,
                runItemId: body.runItemId ?? null,
                state: 'open',
                version: 0,
              },
              select: itemSelect,
            });
            await writeAudit(tx, {
              tenantId,
              actorUserId: actor.userId,
              action: 'test_clarification.create',
              objectType: 'test_case_clarification',
              objectId: row.id,
              metadata: { caseId, issueType: body.issueType, channel },
            });
            return view(row);
          },
        );
      },
      { maxWait: 200, timeout: 8000 },
    );
  }

  /** Human-only resolution. Resolving never revives old passes: clarityRevision
   * advances so affected results become historical. */
  async resolve(
    actor: Actor,
    tenantId: string,
    projectId: string,
    caseId: string,
    issueId: string,
    body: z.infer<typeof dto.clarificationResolve>,
    key: string,
  ) {
    return dbTransaction(
      this.db,
      async (tx) => {
        await this.access.project(actor, tenantId, projectId, { tx, write: true });
        if (actor.personalTokenId) {
          throw new BusinessError(
            403,
            commonErrorCodes.FORBIDDEN,
            'Only humans resolve clarifications.',
          );
        }
        await tx.$queryRaw`SELECT id FROM test_cases
          WHERE id=${caseId} AND tenant_id=${tenantId} AND project_id=${projectId} FOR UPDATE`;
        return idempotent(
          tx,
          {
            tenantId,
            userId: actor.userId,
            scope: 'testing.clarification.resolve',
            key,
            method: 'POST',
            path: `/tenants/${tenantId}/projects/${projectId}/test-cases/${caseId}/clarifications/${issueId}/resolve`,
            body,
            validateReplay: async (result) => {
              const exists = await tx.testCaseClarifications.findFirst({
                where: { id: result.clarification.id, tenantId, projectId, caseId },
                select: { id: true },
              });
              if (!exists) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
            },
          },
          z.strictObject({
            clarification: dto.clarificationResponse,
            caseClarityRevision: z.number().int().nonnegative(),
          }),
          async () => {
            const row = await tx.testCaseClarifications.findFirst({
              where: { tenantId, projectId, id: issueId, caseId },
              select: itemSelect,
            });
            if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
            if (row.state !== 'open') {
              throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT, 'Already resolved.');
            }
            if (row.version !== body.issueVersion) {
              throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
            }
            const testCase = await tx.testCases.findFirst({
              where: { tenantId, projectId, id: caseId },
              select: { version: true, clarityRevision: true },
            });
            if (!testCase) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
            if (testCase.version !== body.caseVersion) {
              throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
            }
            if (testCase.clarityRevision !== body.clarityRevision) {
              throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
            }
            const now = new Date();
            const updated = await tx.testCaseClarifications.updateMany({
              where: { id: issueId, state: 'open', version: body.issueVersion },
              data: {
                state: 'resolved',
                resolution: body.resolution,
                resolutionReasonMd: body.resolutionReasonMd,
                resolvedBy: actor.userId,
                resolvedAt: now,
                version: { increment: 1 },
              },
            });
            if (updated.count !== 1) throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
            await tx.testCases.update({
              where: { id: caseId },
              data: { clarityRevision: { increment: 1 } },
            });
            await writeAudit(tx, {
              tenantId,
              actorUserId: actor.userId,
              action: 'test_clarification.resolve',
              objectType: 'test_case_clarification',
              objectId: issueId,
              metadata: { caseId, resolution: body.resolution, requireRetest: body.requireRetest },
            });
            const fresh = await tx.testCaseClarifications.findFirst({
              where: { id: issueId },
              select: itemSelect,
            });
            if (!fresh) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
            return {
              clarification: view(fresh),
              caseClarityRevision: testCase.clarityRevision + 1,
            };
          },
        );
      },
      { maxWait: 200, timeout: 8000 },
    );
  }

  private async assertOwnLeasedItem(
    tx: Prisma.TransactionClient,
    actor: Actor,
    runId: string,
    runItemId: string,
    claimId: string | null,
    caseId: string,
  ) {
    const [item] = await tx.$queryRaw<{ id: string }[]>`
      SELECT i.id FROM test_run_items i
      JOIN test_runs r ON r.id = i.run_id
      WHERE i.id = ${runItemId} AND i.run_id = ${runId} AND i.case_id = ${caseId}
        AND r.tenant_id = ${actor.tenantId} AND r.channel = 'ai' AND r.status = 'running'
        AND r.project_id = (SELECT project_id FROM test_cases WHERE id=${caseId})
        AND r.owner_id = ${actor.userId} AND r.token_id = ${actor.personalTokenId}
        AND (${claimId} IS NULL OR r.claim_id = ${claimId})
        AND r.lease_expires_at > UTC_TIMESTAMP(3)`;
    if (!item) {
      throw new BusinessError(
        403,
        commonErrorCodes.FORBIDDEN,
        'Marks are limited to your claimed, leased, running batch.',
      );
    }
  }

  private async assertAiExecutionGrant(tx: Prisma.TransactionClient, actor: Actor) {
    const rows = await tx.$queryRaw<{ allow_test_execution: boolean }[]>`
      SELECT allow_test_execution FROM personal_access_tokens
      WHERE id=${actor.personalTokenId} AND user_id=${actor.userId}
        AND tenant_id=${actor.tenantId} AND revoked_at IS NULL
        AND expires_at > UTC_TIMESTAMP(3)`;
    if (!rows[0]?.allow_test_execution)
      throw new BusinessError(403, commonErrorCodes.FORBIDDEN, 'Token lacks test execution grant.');
  }
}
