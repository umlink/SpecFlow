import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { dbTransaction } from '../../common/utils/db-transaction.js';
import { newId } from '../../common/utils/id.js';
import { decodeCursor, encodeCursor } from '../../common/utils/cursor.js';
import { idempotent } from '../../common/utils/idempotency.js';
import { writeAudit } from '../../common/utils/audit.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import * as dto from './dto/testing.dto.js';

const ACTIVE_CASES_PER_REQUIREMENT = 200;
const CASE_KIND = 'C';
export const testCaseCodeSchema = z
  .string()
  .max(32)
  .regex(/^[A-Za-z][A-Za-z0-9_-]{0,15}-C-[1-9]\d{0,9}$/);

const summarySelect = {
  id: true,
  code: true,
  projectId: true,
  requirementId: true,
  title: true,
  priority: true,
  method: true,
  state: true,
  executionStatus: true,
  reviewedBasisId: true,
  version: true,
  requirement: { select: { testingRevision: true } },
  createdByRelation: { select: { id: true, displayName: true } },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.TestCasesSelect;

const detailSelect = {
  ...summarySelect,
  objectiveMd: true,
  preconditionMd: true,
  testDataMd: true,
  stepsJson: true,
  sourceRefsJson: true,
  applicabilityMd: true,
  updatedByRelation: { select: { id: true, displayName: true } },
} satisfies Prisma.TestCasesSelect;

type SummaryRow = Prisma.TestCasesGetPayload<{ select: typeof summarySelect }>;
type DetailRow = Prisma.TestCasesGetPayload<{ select: typeof detailSelect }>;
type TestCaseDto = z.infer<typeof dto.testCaseSummary>;
type CaseDetailDto = z.infer<typeof dto.testCaseResponse>;
const lockedRequirementSchema = z.object({
  id: z.string(),
  status: z.string(),
  testingRevision: z.coerce.number().int().nonnegative(),
  currentTestBasisId: z.string().nullable(),
});
const lockedCaseSchema = z.object({
  id: z.string(),
  requirementId: z.string(),
  version: z.coerce.number().int().nonnegative(),
  state: dto.testCaseState,
  stepsJson: z.unknown(),
  reviewedBasisId: z.string().nullable(),
});

function summary(row: SummaryRow): TestCaseDto {
  return dto.testCaseSummary.parse({
    id: row.id,
    code: row.code,
    projectId: row.projectId,
    requirementId: row.requirementId,
    title: row.title,
    priority: row.priority,
    method: row.method,
    state: row.state,
    executionStatus: row.executionStatus,
    reviewedBasisId: row.reviewedBasisId,
    version: row.version,
    testingRevision: row.requirement.testingRevision,
    createdBy: row.createdByRelation,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

function detail(row: DetailRow): CaseDetailDto {
  return dto.testCaseResponse.parse({
    ...summary(row),
    objectiveMd: row.objectiveMd,
    preconditionMd: row.preconditionMd,
    testDataMd: row.testDataMd,
    steps: dto.testCaseResponse.shape.steps.parse(row.stepsJson),
    sourceRefs: dto.caseSourceRefs.parse(row.sourceRefsJson),
    applicabilityMd: row.applicabilityMd,
    updatedBy: row.updatedByRelation,
  });
}

const CASE_NOT_FOUND = () => new BusinessError(404, commonErrorCodes.NOT_FOUND);

@Injectable()
export class TestingCasesService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
  ) {}

  /** Serialize all case mutations for a requirement before locking an individual case. */
  private static async lockRequirement(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    requirementId: string,
  ) {
    const [row] = z.array(lockedRequirementSchema).parse(
      await tx.$queryRaw`
        SELECT id,status,testing_revision AS testingRevision,current_test_basis_id AS currentTestBasisId
        FROM requirements
        WHERE id=${requirementId} AND tenant_id=${tenantId} AND project_id=${projectId}
        FOR UPDATE`,
    );
    if (!row) throw CASE_NOT_FOUND();
    if (row.status === 'cancelled') {
      throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT, 'Requirement is cancelled.');
    }
    return row;
  }

  private static async lockCase(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    caseId: string,
    requirementId: string,
  ) {
    const [row] = z.array(lockedCaseSchema).parse(
      await tx.$queryRaw`
        SELECT id,requirement_id AS requirementId,version,state,steps_json AS stepsJson,
          reviewed_basis_id AS reviewedBasisId
        FROM test_cases
        WHERE id=${caseId} AND tenant_id=${tenantId} AND project_id=${projectId}
          AND requirement_id=${requirementId}
        FOR UPDATE`,
    );
    if (!row) throw CASE_NOT_FOUND();
    return row;
  }

  private async validateSources(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    requirementId: string,
    reviewedBasisId: string | null,
    refs: z.infer<typeof dto.caseSourceRefs>,
    currentTestBasisId?: string | null,
  ) {
    let expectedBasisId = currentTestBasisId;
    if (expectedBasisId === undefined) {
      const requirement = await tx.requirements.findFirst({
        where: { tenantId, projectId, id: requirementId },
        select: { currentTestBasisId: true },
      });
      if (!requirement) throw CASE_NOT_FOUND();
      expectedBasisId = requirement.currentTestBasisId;
    }
    if (reviewedBasisId && reviewedBasisId !== expectedBasisId)
      throw new BusinessError(409, 'TEST_BASIS_MISMATCH');
    if (!refs.length) return;
    if (!reviewedBasisId) throw new BusinessError(409, 'TEST_BASIS_MISMATCH');
    const snapshot = await tx.testBasisSnapshots.findFirst({
      where: { tenantId, projectId, requirementId, id: reviewedBasisId },
      select: { snapshotJson: true },
    });
    if (!snapshot) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    const parsed = z
      .strictObject({ points: z.array(dto.basisPoint), sources: dto.basisSources })
      .safeParse(snapshot.snapshotJson);
    if (!parsed.success) throw new BusinessError(409, 'TEST_BASIS_MISMATCH');
    const pointIds = new Set(parsed.data.points.map((point) => point.pointId));
    const sourceIds = new Set(
      parsed.data.sources
        .filter((source) => source.kind === 'document' && source.documentId)
        .map((source) => source.documentId!),
    );
    const resources = await tx.requirementResources.findMany({
      where: { tenantId, projectId, requirementId, category: 'prd', nodeType: 'file' },
      select: { id: true, contentRevision: true },
    });
    const revisions = new Map(resources.map((resource) => [resource.id, resource.contentRevision]));
    for (const ref of refs) {
      if (ref.kind === 'basis_point' && !pointIds.has(ref.id))
        throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION, 'Unknown basis point.');
      if (ref.kind === 'document' && (!sourceIds.has(ref.id) || !revisions.has(ref.id)))
        throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION, 'Unknown document source.');
    }
  }

  async list(
    actor: Actor,
    tenantId: string,
    projectId: string,
    query: z.infer<typeof dto.testCaseQuery>,
  ) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const binding = {
        tenantId,
        projectId,
        resource: 'test-cases',
        requirementId: query.requirementId ?? null,
        state: query.state ?? null,
        executionStatus: query.executionStatus ?? null,
        method: query.method ?? null,
        priority: query.priority ?? null,
        code: query.code ?? null,
        sort: 'updatedAt_desc_id_desc',
      };
      const cursor = decodeCursor(query.cursor, binding);
      const where: Prisma.TestCasesWhereInput = {
        tenantId,
        projectId,
        ...(query.requirementId ? { requirementId: query.requirementId } : {}),
        ...(query.state ? { state: query.state } : {}),
        ...(query.executionStatus ? { executionStatus: query.executionStatus } : {}),
        ...(query.method ? { method: query.method } : {}),
        ...(query.priority ? { priority: query.priority } : {}),
        ...(query.code ? { code: query.code } : {}),
      };
      const [rows, total] = await Promise.all([
        tx.testCases.findMany({
          where: {
            ...where,
            ...(cursor
              ? {
                  OR: [
                    { updatedAt: { lt: cursor.at } },
                    { updatedAt: cursor.at, id: { lt: cursor.id } },
                  ],
                }
              : {}),
          },
          select: summarySelect,
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          take: query.limit + 1,
        }),
        tx.testCases.count({ where }),
      ]);
      const items = rows.slice(0, query.limit);
      const last = items.at(-1);
      return {
        items: items.map(summary),
        total,
        pageInfo: {
          nextCursor:
            last && rows.length > query.limit
              ? encodeCursor({ at: last.updatedAt, id: last.id }, binding)
              : null,
          hasMore: rows.length > query.limit,
        },
      };
    });
  }

  async get(actor: Actor, tenantId: string, projectId: string, caseId: string) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const row = await tx.testCases.findFirst({
        where: { tenantId, projectId, id: caseId },
        select: detailSelect,
      });
      if (!row) throw CASE_NOT_FOUND();
      return detail(row);
    });
  }

  async setExecutionStatus(
    actor: Actor,
    tenantId: string,
    projectId: string,
    caseId: string,
    body: z.infer<typeof dto.testCaseExecution>,
    key: string,
  ) {
    return dbTransaction(
      this.db,
      (tx) =>
        idempotent(
          tx,
          {
            tenantId,
            userId: actor.userId,
            scope: 'testing.cases.execution',
            key,
            method: 'POST',
            path: `/tenants/${tenantId}/projects/${projectId}/test-cases/${caseId}/execution-status`,
            body,
            validateReplay: async () => {
              await this.access.project(actor, tenantId, projectId, { tx, write: true });
              if (
                !(await tx.testCases.findFirst({
                  where: { tenantId, projectId, id: caseId },
                  select: { id: true },
                }))
              )
                throw CASE_NOT_FOUND();
            },
          },
          dto.testCaseResponse,
          async () => {
            await this.access.project(actor, tenantId, projectId, { tx, write: true });
            const hint = await tx.testCases.findFirst({
              where: { tenantId, projectId, id: caseId },
              select: { requirementId: true },
            });
            if (!hint) throw CASE_NOT_FOUND();
            await TestingCasesService.lockRequirement(tx, tenantId, projectId, hint.requirementId);
            const current = await TestingCasesService.lockCase(
              tx,
              tenantId,
              projectId,
              caseId,
              hint.requirementId,
            );
            if (current.version !== body.version)
              throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
            if (current.state !== 'active')
              throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
            await tx.testCases.update({
              where: { id: caseId },
              data: {
                executionStatus: body.status,
                version: { increment: 1 },
                updatedBy: actor.userId,
              },
            });
            const row = await tx.testCases.findFirst({
              where: { tenantId, projectId, id: caseId },
              select: detailSelect,
            });
            if (!row) throw CASE_NOT_FOUND();
            return detail(row);
          },
        ),
      { maxWait: 200, timeout: 8000 },
    );
  }

  async create(
    actor: Actor,
    tenantId: string,
    projectId: string,
    requirementId: string,
    body: z.infer<typeof dto.testCaseCreate>,
    idempotencyKey?: string,
  ) {
    return dbTransaction(
      this.db,
      (tx) =>
        idempotent(
          tx,
          {
            tenantId,
            userId: actor.userId,
            scope: 'testing.cases.create',
            key: idempotencyKey ?? newId(),
            method: 'POST',
            path: `/tenants/${tenantId}/projects/${projectId}/requirements/${requirementId}/test-cases`,
            body,
          },
          dto.testCaseResponse,
          async () => {
            await this.access.project(actor, tenantId, projectId, { tx, write: true });
            const requirement = await TestingCasesService.lockRequirement(
              tx,
              tenantId,
              projectId,
              requirementId,
            );
            await this.validateSources(
              tx,
              tenantId,
              projectId,
              requirementId,
              body.reviewedBasisId,
              body.sourceRefs,
              requirement.currentTestBasisId,
            );
            const activeCount = await tx.testCases.count({
              where: { tenantId, projectId, requirementId, state: 'active' },
            });
            if (activeCount >= ACTIVE_CASES_PER_REQUIREMENT) {
              throw new BusinessError(409, 'TEST_CASE_LIMIT_EXCEEDED');
            }
            const code = await nextTestCaseCode(tx, tenantId, projectId);
            const now = new Date();
            const row = await tx.testCases.create({
              data: {
                id: newId(),
                tenantId,
                projectId,
                requirementId,
                code,
                title: body.title,
                objectiveMd: body.objectiveMd,
                priority: body.priority,
                method: body.method,
                preconditionMd: body.preconditionMd,
                testDataMd: body.testDataMd,
                stepsJson: dto.normalizeTestCaseSteps(body.steps),
                sourceRefsJson: body.sourceRefs,
                applicabilityMd: body.applicabilityMd,
                state: 'active',
                reviewedBasisId: body.reviewedBasisId,
                version: 0,
                createdBy: actor.userId,
                updatedBy: actor.userId,
                createdAt: now,
                updatedAt: now,
              },
              select: detailSelect,
            });
            await tx.requirements.update({
              where: { id: requirementId },
              data: { testingRevision: { increment: 1 } },
            });
            await writeAudit(tx, {
              tenantId,
              actorUserId: actor.userId,
              action: 'test_case.create',
              objectType: 'test_case',
              objectId: row.id,
              metadata: { requirementId, code },
            });
            return detail({
              ...row,
              requirement: { testingRevision: requirement.testingRevision + 1 },
            });
          },
        ),
      { maxWait: 200, timeout: 8000 },
    );
  }

  async patch(
    actor: Actor,
    tenantId: string,
    projectId: string,
    caseId: string,
    body: z.infer<typeof dto.testCasePatch>,
    idempotencyKey: string,
  ) {
    return dbTransaction(
      this.db,
      (tx) =>
        idempotent(
          tx,
          {
            tenantId,
            userId: actor.userId,
            scope: 'testing.cases.update',
            key: idempotencyKey,
            method: 'PATCH',
            path: `/tenants/${tenantId}/projects/${projectId}/test-cases/${caseId}`,
            body,
            validateReplay: async (result) => {
              const exists = await tx.testCases.findFirst({
                where: { id: result.id, tenantId, projectId, requirementId: result.requirementId },
                select: { id: true },
              });
              if (!exists) throw CASE_NOT_FOUND();
            },
          },
          dto.testCaseResponse,
          async () => {
            await this.access.project(actor, tenantId, projectId, { tx, write: true });
            const hint = await tx.testCases.findFirst({
              where: { tenantId, projectId, id: caseId },
              select: { requirementId: true },
            });
            if (!hint) throw CASE_NOT_FOUND();
            const requirement = await TestingCasesService.lockRequirement(
              tx,
              tenantId,
              projectId,
              hint.requirementId,
            );
            const current = await TestingCasesService.lockCase(
              tx,
              tenantId,
              projectId,
              caseId,
              hint.requirementId,
            );
            if (current.version !== body.version) {
              throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
            }
            if (requirement.testingRevision !== body.testingRevision) {
              throw new BusinessError(409, 'TEST_BASIS_MISMATCH');
            }
            if (body.sourceRefs !== undefined)
              await this.validateSources(
                tx,
                tenantId,
                projectId,
                current.requirementId,
                current.reviewedBasisId,
                body.sourceRefs,
                requirement.currentTestBasisId,
              );
            const stepsChanged =
              body.steps !== undefined &&
              JSON.stringify(body.steps) !== JSON.stringify(current.stepsJson);
            const changed = await tx.testCases.updateMany({
              where: { id: caseId, tenantId, projectId, version: body.version },
              data: {
                ...(body.title !== undefined ? { title: body.title } : {}),
                ...(body.objectiveMd !== undefined ? { objectiveMd: body.objectiveMd } : {}),
                ...(body.priority !== undefined ? { priority: body.priority } : {}),
                ...(body.method !== undefined ? { method: body.method } : {}),
                ...(body.preconditionMd !== undefined
                  ? { preconditionMd: body.preconditionMd }
                  : {}),
                ...(body.testDataMd !== undefined ? { testDataMd: body.testDataMd } : {}),
                ...(body.steps !== undefined
                  ? { stepsJson: dto.normalizeTestCaseSteps(body.steps) }
                  : {}),
                ...(body.sourceRefs !== undefined ? { sourceRefsJson: body.sourceRefs } : {}),
                ...(body.applicabilityMd !== undefined
                  ? { applicabilityMd: body.applicabilityMd }
                  : {}),
                version: { increment: 1 },
                updatedBy: actor.userId,
                ...(stepsChanged ||
                [
                  'objectiveMd',
                  'preconditionMd',
                  'testDataMd',
                  'applicabilityMd',
                  'sourceRefs',
                  'method',
                ].some((field) => Object.hasOwn(body, field))
                  ? { executionStatus: 'pending' }
                  : {}),
              },
            });
            if (changed.count !== 1)
              throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
            await tx.requirements.update({
              where: { id: current.requirementId },
              data: { testingRevision: { increment: 1 } },
            });
            const row = await tx.testCases.findFirst({
              where: { id: caseId, tenantId, projectId },
              select: detailSelect,
            });
            if (!row) throw CASE_NOT_FOUND();
            await writeAudit(tx, {
              tenantId,
              actorUserId: actor.userId,
              action: 'test_case.update',
              objectType: 'test_case',
              objectId: caseId,
              metadata: { requirementId: current.requirementId, version: row.version },
            });
            return detail(row);
          },
        ),
      { maxWait: 200, timeout: 8000 },
    );
  }

  /** Lifecycle is independent from the current execution result. */
  async retireOrRestore(
    actor: Actor,
    tenantId: string,
    projectId: string,
    caseId: string,
    action: 'retire' | 'restore',
    body: z.infer<typeof dto.testCaseAction>,
    idempotencyKey: string,
  ) {
    return dbTransaction(
      this.db,
      (tx) =>
        idempotent(
          tx,
          {
            tenantId,
            userId: actor.userId,
            scope: `testing.cases.${action}`,
            key: idempotencyKey,
            method: 'POST',
            path: `/tenants/${tenantId}/projects/${projectId}/test-cases/${caseId}/${action}`,
            body,
            validateReplay: async (result) => {
              const exists = await tx.testCases.findFirst({
                where: { id: result.id, tenantId, projectId, requirementId: result.requirementId },
                select: { id: true },
              });
              if (!exists) throw CASE_NOT_FOUND();
            },
          },
          dto.testCaseResponse,
          async () => {
            await this.access.project(actor, tenantId, projectId, { tx, write: true });
            const hint = await tx.testCases.findFirst({
              where: { tenantId, projectId, id: caseId },
              select: { requirementId: true },
            });
            if (!hint) throw CASE_NOT_FOUND();
            const requirement = await TestingCasesService.lockRequirement(
              tx,
              tenantId,
              projectId,
              hint.requirementId,
            );
            const current = await TestingCasesService.lockCase(
              tx,
              tenantId,
              projectId,
              caseId,
              hint.requirementId,
            );
            if (current.version !== body.version) {
              throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
            }
            if (requirement.testingRevision !== body.testingRevision) {
              throw new BusinessError(409, 'TEST_BASIS_MISMATCH');
            }
            const nextState = action === 'retire' ? 'retired' : 'active';
            if (current.state === nextState) {
              throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
            }
            if (action === 'restore') {
              const activeCount = await tx.testCases.count({
                where: {
                  tenantId,
                  projectId,
                  requirementId: current.requirementId,
                  state: 'active',
                },
              });
              if (activeCount >= ACTIVE_CASES_PER_REQUIREMENT) {
                throw new BusinessError(409, 'TEST_CASE_LIMIT_EXCEEDED');
              }
            }
            const changed = await tx.testCases.updateMany({
              where: { id: caseId, tenantId, projectId, version: body.version },
              data: {
                state: nextState,
                executionStatus: 'pending',
                version: { increment: 1 },
                updatedBy: actor.userId,
              },
            });
            if (changed.count !== 1)
              throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
            await tx.requirements.update({
              where: { id: current.requirementId },
              data: { testingRevision: { increment: 1 } },
            });
            const row = await tx.testCases.findFirst({
              where: { id: caseId, tenantId, projectId },
              select: detailSelect,
            });
            if (!row) throw CASE_NOT_FOUND();
            await writeAudit(tx, {
              tenantId,
              actorUserId: actor.userId,
              action: `test_case.${action}`,
              objectType: 'test_case',
              objectId: caseId,
              metadata: { requirementId: current.requirementId },
            });
            return detail(row);
          },
        ),
      { maxWait: 200, timeout: 8000 },
    );
  }
}

export async function nextTestCaseCode(
  tx: Prisma.TransactionClient,
  tenantId: string,
  projectId: string,
): Promise<string> {
  await tx.$executeRaw`INSERT INTO business_code_counters (tenant_id,project_id,kind,\`last_value\`) VALUES (${tenantId},${projectId},${CASE_KIND},1) ON DUPLICATE KEY UPDATE \`last_value\`=\`last_value\`+1`;
  const counter = await tx.businessCodeCounters.findUniqueOrThrow({
    where: { tenantId_projectId_kind: { tenantId, projectId, kind: CASE_KIND } },
  });
  const project = await tx.projects.findFirstOrThrow({
    where: { tenantId, id: projectId },
    select: { key: true },
  });
  return testCaseCodeSchema.parse(`${project.key}-C-${counter.lastValue}`);
}
