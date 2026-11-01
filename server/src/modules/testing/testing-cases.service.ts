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
import {
  caseResultsQuery,
  caseResultRow,
  caseResultView,
  currentResultStatus,
  disagreementPredicate,
} from './testing-case-results.js';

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
  reviewedBasisId: true,
  version: true,
  clarityRevision: true,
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
    reviewedBasisId: row.reviewedBasisId,
    version: row.version,
    clarityRevision: row.clarityRevision,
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
        method: query.method ?? null,
        priority: query.priority ?? null,
        code: query.code ?? null,
        hasOpenClarification: query.hasOpenClarification ?? null,
        humanStatus: query.humanStatus ?? null,
        aiStatus: query.aiStatus ?? null,
        resultDisagreement: query.resultDisagreement ?? null,
        sort: 'updatedAt_desc_id_desc',
      };
      const cursor = decodeCursor(query.cursor, binding);
      const where = Prisma.sql`tc.tenant_id=${tenantId} AND tc.project_id=${projectId}
        ${query.requirementId ? Prisma.sql`AND tc.requirement_id=${query.requirementId}` : Prisma.empty}
        ${query.state ? Prisma.sql`AND tc.state=${query.state}` : Prisma.empty}
        ${query.method ? Prisma.sql`AND tc.method=${query.method}` : Prisma.empty}
        ${query.priority ? Prisma.sql`AND tc.priority=${query.priority}` : Prisma.empty}
        ${query.code ? Prisma.sql`AND tc.code=${query.code}` : Prisma.empty}`;
      const resultFilters = Prisma.sql`1=1
        ${query.hasOpenClarification === undefined ? Prisma.empty : query.hasOpenClarification ? Prisma.sql`AND openClarifications>0` : Prisma.sql`AND openClarifications=0`}
        ${query.humanStatus ? Prisma.sql`AND ${currentResultStatus('humanResult')}=${query.humanStatus}` : Prisma.empty}
        ${query.aiStatus ? Prisma.sql`AND ${currentResultStatus('aiResult')}=${query.aiStatus}` : Prisma.empty}
        ${query.resultDisagreement === undefined ? Prisma.empty : Prisma.sql`AND COALESCE(${disagreementPredicate},0)=${query.resultDisagreement ? 1 : 0}`}`;
      const position = cursor
        ? Prisma.sql`AND (updatedAt<${cursor.at} OR (updatedAt=${cursor.at} AND id<${cursor.id}))`
        : Prisma.empty;
      const requiresResultsFilter = Boolean(
        query.humanStatus ||
        query.aiStatus ||
        query.resultDisagreement !== undefined ||
        query.hasOpenClarification !== undefined,
      );
      // The usual list computes execution summaries only for this page. Result
      // filters still run over all matching cases before pagination and counting.
      const projection = requiresResultsFilter
        ? caseResultsQuery(where)
        : caseResultsQuery(
            Prisma.sql`1=1`,
            Prisma.sql`(
            SELECT tc.id,tc.tenant_id,tc.project_id,tc.updated_at FROM test_cases tc
            WHERE ${where}
              ${cursor ? Prisma.sql`AND (tc.updated_at<${cursor.at} OR (tc.updated_at=${cursor.at} AND tc.id<${cursor.id}))` : Prisma.empty}
            ORDER BY tc.updated_at DESC,tc.id DESC LIMIT ${query.limit + 1}
          )`,
          );
      const results = z.array(caseResultRow).parse(
        await tx.$queryRaw`
        SELECT /*+ MAX_EXECUTION_TIME(2000) */ * FROM (${projection}) results
        WHERE ${resultFilters} ${requiresResultsFilter ? position : Prisma.empty} ORDER BY updatedAt DESC,id DESC LIMIT ${query.limit + 1}`,
      );
      const [count] = z
        .array(z.object({ total: z.coerce.number() }))
        .parse(
          await tx.$queryRaw(
            requiresResultsFilter
              ? Prisma.sql`SELECT /*+ MAX_EXECUTION_TIME(2000) */ COUNT(*) AS total FROM (${caseResultsQuery(where)}) results WHERE ${resultFilters}`
              : Prisma.sql`SELECT /*+ MAX_EXECUTION_TIME(2000) */ COUNT(*) AS total FROM test_cases tc WHERE ${where}`,
          ),
        );
      const items = results.slice(0, query.limit);
      const rows = items.length
        ? await tx.testCases.findMany({
            where: { tenantId, projectId, id: { in: items.map((item) => item.id) } },
            select: summarySelect,
          })
        : [];
      const byId = new Map(rows.map((row) => [row.id, row]));
      const last = items.at(-1);
      return {
        items: items.map((item) => {
          const row = byId.get(item.id);
          if (!row) throw CASE_NOT_FOUND();
          return { ...summary(row), ...caseResultView(item) };
        }),
        total: count?.total ?? 0,
        pageInfo: {
          nextCursor:
            last && results.length > query.limit
              ? encodeCursor({ at: last.updatedAt, id: last.id }, binding)
              : null,
          hasMore: results.length > query.limit,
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
      const [result] = z
        .array(caseResultRow)
        .parse(
          await tx.$queryRaw`${caseResultsQuery(Prisma.sql`tc.id=${caseId} AND tc.tenant_id=${tenantId} AND tc.project_id=${projectId}`)}`,
        );
      return { ...detail(row), ...(result ? caseResultView(result) : {}) };
    });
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
                clarityRevision: 0,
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

  /** Bounded read-only mindmap summary for one requirement. One primary node
   * per case (first basis-point reference); unmapped cases land in 待映射. */
  async caseMap(
    actor: Actor,
    tenantId: string,
    projectId: string,
    requirementId: string,
    query: z.infer<typeof dto.testCaseMapQuery>,
  ) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const requirement = await tx.requirements.findFirst({
        where: { tenantId, projectId, id: requirementId },
        select: { id: true, testingRevision: true, currentTestBasisId: true },
      });
      if (!requirement) throw CASE_NOT_FOUND();
      const [cases, snapshot, clarifications] = await Promise.all([
        tx.testCases.findMany({
          where: { tenantId, projectId, requirementId, state: 'active' },
          select: { id: true, title: true, sourceRefsJson: true },
          orderBy: { code: 'asc' },
        }),
        requirement.currentTestBasisId
          ? tx.testBasisSnapshots.findFirst({
              where: { id: requirement.currentTestBasisId },
              select: { snapshotJson: true },
            })
          : Promise.resolve(null),
        tx.testCaseClarifications.groupBy({
          by: ['caseId'],
          where: { tenantId, projectId, requirementId, state: 'open' },
          _count: { _all: true },
        }),
      ]);
      const points = snapshot
        ? ((
            snapshot.snapshotJson as {
              points?: { pointId: string; quote?: string }[];
            }
          ).points ?? [])
        : [];
      const openByCase = new Map(clarifications.map((c) => [c.caseId, c._count._all]));
      if (!cases.length)
        return dto.testCaseMapResponse.parse({
          requirementId,
          basisId: requirement.currentTestBasisId,
          testingRevision: requirement.testingRevision,
          basisPoints: points.length,
          nodes: [],
          unmappedCount: 0,
          coverageGaps: points.map((point) => ({
            pointId: point.pointId,
            quote: point.quote ?? '',
          })),
          truncated: false,
        });
      const latest = z
        .array(caseResultRow)
        .parse(
          await tx.$queryRaw`${caseResultsQuery(Prisma.sql`tc.tenant_id=${tenantId} AND tc.project_id=${projectId} AND tc.requirement_id=${requirementId} AND tc.state='active'`)}`,
        );
      const resultByCase = new Map(latest.map((row) => [row.id, caseResultView(row)]));
      const caseNodes = cases.map((c) => {
        const refs = dto.caseSourceRefs.parse(c.sourceRefsJson);
        const primary = refs.find((ref) => ref.kind === 'basis_point')?.id ?? null;
        const results = resultByCase.get(c.id);
        return {
          caseId: c.id,
          title: c.title,
          pointId: primary,
          humanStatus: results?.humanResult?.current ? results.humanResult.status : null,
          aiStatus: results?.aiResult?.current ? results.aiResult.status : null,
          openClarifications: openByCase.get(c.id) ?? 0,
          unmapped: primary === null,
        };
      });
      const mappedPointIds = new Set(
        caseNodes
          .map((node) => node.pointId)
          .filter((pointId): pointId is string => pointId !== null),
      );
      const coverageGaps = points
        .filter((point) => !mappedPointIds.has(point.pointId))
        .map((point) => ({ pointId: point.pointId, quote: point.quote ?? '' }));
      const truncated = caseNodes.length > query.limit;
      return dto.testCaseMapResponse.parse({
        requirementId,
        basisId: requirement.currentTestBasisId,
        testingRevision: requirement.testingRevision,
        basisPoints: points.length,
        nodes: caseNodes.slice(0, query.limit),
        unmappedCount: caseNodes.filter((n) => n.unmapped).length,
        coverageGaps,
        truncated,
      });
    });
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
                // Editing steps changes what "unclear" meant for older revisions.
                ...(stepsChanged ? { clarityRevision: { increment: 1 } } : {}),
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

  /** Retire keeps every execution record intact; restore is explicit and never
   * revives old results as current passes. */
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
              data: { state: nextState, version: { increment: 1 }, updatedBy: actor.userId },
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
