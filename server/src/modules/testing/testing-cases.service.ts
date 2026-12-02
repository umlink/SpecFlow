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
import { isProjectManager } from '../access/project-permissions.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import * as dto from './dto/testing.dto.js';
import { qualifiedAssignee } from '../work-items/work-item-policy.js';
import { validateCaseModule } from './testing-module.js';

const ACTIVE_CASES_PER_REQUIREMENT = 200;
const CASE_KIND = 'C';
export const testCaseCodeSchema = z
  .string()
  .max(32)
  .regex(/^[A-Za-z][A-Za-z0-9_-]{0,15}-C-[1-9]\d{0,9}$/);

const summarySelect = {
  businessModule: { select: { id: true, name: true } },
  assignee: { select: { id: true, displayName: true } },
  id: true,
  code: true,
  projectId: true,
  requirementId: true,
  title: true,
  priority: true,
  method: true,
  state: true,
  executionStatus: true,
  smokeStatus: true,
  version: true,
  createdByRelation: { select: { id: true, displayName: true } },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.TestCasesSelect;

const detailSelect = {
  ...summarySelect,
  smokeNote: true,
  basisText: true,
  preconditionMd: true,
  stepsJson: true,
  sourceRefsJson: true,
  sourceSnapshotId: true,
  updatedByRelation: { select: { id: true, displayName: true } },
} satisfies Prisma.TestCasesSelect;

type SummaryRow = Prisma.TestCasesGetPayload<{ select: typeof summarySelect }>;
type DetailRow = Prisma.TestCasesGetPayload<{ select: typeof detailSelect }>;
type TestCaseDto = z.infer<typeof dto.testCaseSummary>;
type CaseDetailDto = z.infer<typeof dto.testCaseResponse>;
const lockedRequirementSchema = z.object({
  id: z.string(),
  status: z.string(),
  version: z.coerce.number(),
  prdVersion: z.coerce.number(),
  modulesVersion: z.coerce.number(),
  sourceSnapshotId: z.string().nullable(),
});
const lockedCaseSchema = z.object({
  id: z.string(),
  requirementId: z.string(),
  version: z.coerce.number().int().nonnegative(),
  state: dto.testCaseState,
  stepsJson: z.unknown(),
  method: dto.testMethod,
  preconditionMd: z.string().nullable(),
  createdBy: z.string(),
  code: z.string(),
  title: z.string(),
  sourceSnapshotId: z.string().nullable(),
});

function summary(row: SummaryRow): TestCaseDto {
  return dto.testCaseSummary.parse({
    businessModule: row.businessModule,
    assignee: row.assignee,
    id: row.id,
    code: row.code,
    projectId: row.projectId,
    requirementId: row.requirementId,
    title: row.title,
    priority: row.priority,
    method: row.method,
    state: row.state,
    executionStatus: row.executionStatus,
    smokeStatus: row.smokeStatus,
    version: row.version,
    createdBy: row.createdByRelation,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

function detail(row: DetailRow): CaseDetailDto {
  return dto.testCaseResponse.parse({
    ...summary(row),
    smokeNote: row.smokeNote,
    basisText: row.basisText,
    preconditionMd: row.preconditionMd,
    sourceSnapshotId: row.sourceSnapshotId,
    steps: dto.testCaseResponse.shape.steps.parse(row.stepsJson),
    sourceRefs: dto.caseSourceRefs.parse(row.sourceRefsJson),
    updatedBy: row.updatedByRelation,
  });
}

// Return historical receipts in the current response shape.
function upgradeCaseReplay(result: unknown) {
  const receipt = z.looseObject({}).parse(result);
  return Promise.resolve(
    dto.testCaseResponse.strip().parse({ ...resetSmoke, basisText: null, ...receipt }),
  );
}

const resetSmoke = { smokeStatus: 'pending', smokeNote: null } as const;

function stepContentChanged(steps: CaseDetailDto['steps'], previousJson: unknown) {
  const previous = dto.testCaseResponse.shape.steps.parse(previousJson);
  return (
    steps.length !== previous.length ||
    steps.some(
      ({ action, expected }, index) =>
        action !== previous[index]?.action || expected !== previous[index]?.expected,
    )
  );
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
        SELECT id,status,version,prd_version AS prdVersion,business_modules_version AS modulesVersion,
          current_source_snapshot_id AS sourceSnapshotId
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
          method,precondition_md AS preconditionMd,
          created_by AS createdBy,code,title,source_snapshot_id AS sourceSnapshotId
        FROM test_cases
        WHERE id=${caseId} AND tenant_id=${tenantId} AND project_id=${projectId}
          AND requirement_id=${requirementId}
        FOR UPDATE`,
    );
    if (!row) throw CASE_NOT_FOUND();
    return row;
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
        businessModuleId: query.businessModuleId ?? null,
        assigneeId: query.assigneeId ?? null,
        state: query.state ?? null,
        executionStatus: query.executionStatus ?? null,
        ...(query.smokeStatus ? { smokeStatus: query.smokeStatus } : {}),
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
        ...(query.businessModuleId ? { businessModuleId: query.businessModuleId } : {}),
        ...(query.assigneeId ? { assigneeId: query.assigneeId } : {}),
        ...(query.state ? { state: query.state } : {}),
        ...(query.executionStatus ? { executionStatus: query.executionStatus } : {}),
        ...(query.smokeStatus ? { smokeStatus: query.smokeStatus } : {}),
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

  async get(
    actor: Actor,
    tenantId: string,
    projectId: string,
    caseId: string,
    includeExecutionAudit = false,
  ) {
    return this.db.$transaction(async (tx) => {
      const scope = await this.access.project(actor, tenantId, projectId, { tx });
      const row = await tx.testCases.findFirst({
        where: { tenantId, projectId, id: caseId },
        select: detailSelect,
      });
      if (!row) throw CASE_NOT_FOUND();
      const result = detail(row);
      if (!includeExecutionAudit || !['owner', 'admin'].includes(scope.member.role)) return result;
      const audit = await tx.auditLogs.findFirst({
        where: {
          tenantId,
          objectType: 'test_case',
          objectId: caseId,
          action: 'test_case.execution',
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { createdAt: true, metadata: true },
      });
      if (!audit) return result;
      const metadata = z.object({ summaryMd: z.string().nullish() }).safeParse(audit.metadata);
      return {
        ...result,
        latestExecution: {
          at: audit.createdAt.toISOString(),
          summaryMd: metadata.success ? (metadata.data.summaryMd ?? null) : null,
        },
      };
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
    return this.setResult(actor, tenantId, projectId, caseId, { kind: 'execution', body }, key);
  }

  async setSmokeStatus(
    actor: Actor,
    tenantId: string,
    projectId: string,
    caseId: string,
    body: z.infer<typeof dto.testCaseSmoke>,
    key: string,
  ) {
    return this.setResult(actor, tenantId, projectId, caseId, { kind: 'smoke', body }, key);
  }

  private setResult(
    actor: Actor,
    tenantId: string,
    projectId: string,
    caseId: string,
    result:
      | { kind: 'execution'; body: z.infer<typeof dto.testCaseExecution> }
      | { kind: 'smoke'; body: z.infer<typeof dto.testCaseSmoke> },
    key: string,
  ) {
    const { body, kind } = result;
    const smokeNote = kind === 'smoke' && 'note' in result.body ? result.body.note : null;
    return dbTransaction(
      this.db,
      (tx) =>
        idempotent(
          tx,
          {
            tenantId,
            userId: actor.userId,
            scope: `testing.cases.${kind}`,
            key,
            method: 'POST',
            path: `/tenants/${tenantId}/projects/${projectId}/test-cases/${caseId}/${kind}-status`,
            body,
            upgradeReplay: upgradeCaseReplay,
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
                ...(result.kind === 'smoke'
                  ? { smokeStatus: result.body.status, smokeNote }
                  : { executionStatus: result.body.status }),
                version: { increment: 1 },
                updatedBy: actor.userId,
              },
            });
            await writeAudit(tx, {
              tenantId,
              actorUserId: actor.userId,
              action: `test_case.${kind}`,
              objectType: 'test_case',
              objectId: caseId,
              metadata: {
                status: body.status,
                ...(result.kind === 'smoke'
                  ? { note: smokeNote }
                  : { summaryMd: result.body.summaryMd ?? null }),
                version: body.version + 1,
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
    sources?: z.infer<typeof dto.testCaseSources>,
  ) {
    return dbTransaction(
      this.db,
      async (tx) => {
        await this.access.project(actor, tenantId, projectId, { tx, write: true });
        return idempotent(
          tx,
          {
            tenantId,
            userId: actor.userId,
            scope: 'testing.cases.create',
            key: idempotencyKey ?? newId(),
            method: 'POST',
            path: `/tenants/${tenantId}/projects/${projectId}/requirements/${requirementId}/test-cases`,
            upgradeReplay: upgradeCaseReplay,
            body: sources ? { ...body, sources } : body,
          },
          dto.testCaseResponse,
          async () => {
            const source = await TestingCasesService.lockRequirement(
              tx,
              tenantId,
              projectId,
              requirementId,
            );
            // New developer writes need the analysis baseline. A historical successful
            // request can replay above without adding fields to its original payload.
            if (sources) {
              if (!body.basisText) {
                throw new BusinessError(
                  400,
                  commonErrorCodes.FIELD_VALIDATION,
                  'data.basisText is required for developer test case creation.',
                );
              }
              if (!sources.snapshotId) {
                throw new BusinessError(
                  400,
                  commonErrorCodes.FIELD_VALIDATION,
                  'sources.snapshotId is required for developer test case creation.',
                );
              }
              if (!source.sourceSnapshotId) {
                throw new BusinessError(409, 'SOURCE_SNAPSHOT_UNAVAILABLE');
              }
            }
            if (
              sources &&
              (sources.requirementVersion !== source.version ||
                sources.prdVersion !== source.prdVersion ||
                sources.modulesVersion !== source.modulesVersion ||
                sources.snapshotId !== source.sourceSnapshotId)
            )
              throw new BusinessError(
                409,
                commonErrorCodes.VERSION_CONFLICT,
                'Test case sources changed.',
              );
            const activeCount = await tx.testCases.count({
              where: { tenantId, projectId, requirementId, state: 'active' },
            });
            if (activeCount >= ACTIVE_CASES_PER_REQUIREMENT) {
              throw new BusinessError(409, 'TEST_CASE_LIMIT_EXCEEDED');
            }
            const code = await nextTestCaseCode(tx, tenantId, projectId);
            await validateCaseModule(tx, tenantId, projectId, requirementId, body.businessModuleId);
            await qualifiedAssignee(tx, tenantId, projectId, body.assigneeId ?? actor.userId);
            const now = new Date();
            const row = await tx.testCases.create({
              data: {
                id: newId(),
                tenantId,
                projectId,
                requirementId,
                code,
                title: body.title,
                businessModuleId: body.businessModuleId,
                assigneeId: body.assigneeId ?? actor.userId,
                priority: body.priority,
                method: body.method,
                preconditionMd: body.preconditionMd,
                basisText: body.basisText,
                stepsJson: dto.normalizeTestCaseSteps(body.steps),
                sourceRefsJson: sources ? [{ kind: 'requirement', id: requirementId }] : [],
                sourceSnapshotId: sources ? source.sourceSnapshotId : null,
                state: 'active',
                version: 0,
                createdBy: actor.userId,
                updatedBy: actor.userId,
                createdAt: now,
                updatedAt: now,
              },
              select: detailSelect,
            });
            await writeAudit(tx, {
              tenantId,
              actorUserId: actor.userId,
              action: 'test_case.create',
              objectType: 'test_case',
              objectId: row.id,
              metadata: { requirementId, code },
            });
            return detail(row);
          },
        );
      },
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
      async (tx) => {
        await this.access.project(actor, tenantId, projectId, { tx, write: true });
        return idempotent(
          tx,
          {
            tenantId,
            userId: actor.userId,
            scope: 'testing.cases.update',
            key: idempotencyKey,
            method: 'PATCH',
            path: `/tenants/${tenantId}/projects/${projectId}/test-cases/${caseId}`,
            upgradeReplay: upgradeCaseReplay,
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
            if (current.version !== body.version) {
              throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
            }
            const stepsChanged =
              body.steps !== undefined &&
              JSON.stringify(body.steps) !== JSON.stringify(current.stepsJson);
            if (body.businessModuleId !== undefined)
              await validateCaseModule(
                tx,
                tenantId,
                projectId,
                current.requirementId,
                body.businessModuleId,
              );
            if (body.assigneeId !== undefined)
              await qualifiedAssignee(tx, tenantId, projectId, body.assigneeId);
            const steps =
              body.steps === undefined ? undefined : dto.normalizeTestCaseSteps(body.steps);
            const smokeBasisChanged =
              (steps !== undefined && stepContentChanged(steps, current.stepsJson)) ||
              (body.preconditionMd !== undefined &&
                body.preconditionMd !== current.preconditionMd) ||
              (body.method !== undefined && body.method !== current.method);
            const changed = await tx.testCases.updateMany({
              where: { id: caseId, tenantId, projectId, version: body.version },
              data: {
                ...(body.title !== undefined ? { title: body.title } : {}),
                ...(body.businessModuleId !== undefined
                  ? { businessModuleId: body.businessModuleId }
                  : {}),
                ...(body.assigneeId !== undefined ? { assigneeId: body.assigneeId } : {}),
                ...(body.priority !== undefined ? { priority: body.priority } : {}),
                ...(body.method !== undefined ? { method: body.method } : {}),
                ...(body.preconditionMd !== undefined
                  ? { preconditionMd: body.preconditionMd }
                  : {}),
                ...(body.basisText !== undefined ? { basisText: body.basisText } : {}),
                ...(steps !== undefined ? { stepsJson: steps } : {}),
                version: { increment: 1 },
                updatedBy: actor.userId,
                ...(stepsChanged ||
                ['preconditionMd', 'method'].some((field) => Object.hasOwn(body, field))
                  ? { executionStatus: 'pending' }
                  : {}),
                ...(smokeBasisChanged ? resetSmoke : {}),
              },
            });
            if (changed.count !== 1)
              throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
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
        );
      },
      { maxWait: 200, timeout: 8000 },
    );
  }

  /** Permanent deletion retains source snapshots and audit; no related object is cascaded. */
  async remove(
    actor: Actor,
    tenantId: string,
    projectId: string,
    caseId: string,
    body: z.infer<typeof dto.testCaseAction>,
    key: string,
  ) {
    return dbTransaction(this.db, async (tx) => {
      const scope = await this.access.project(actor, tenantId, projectId, { tx, write: true });
      return idempotent(
        tx,
        {
          tenantId,
          userId: actor.userId,
          scope: 'testing.cases.delete',
          key,
          method: 'DELETE',
          path: `/tenants/${tenantId}/projects/${projectId}/test-cases/${caseId}`,
          body,
        },
        dto.testCaseDeleted,
        async () => {
          const hint = await tx.testCases.findFirst({
            where: { id: caseId, tenantId, projectId },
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
          if (current.createdBy !== actor.userId && !isProjectManager(actor, scope))
            throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
          if (current.version !== body.version)
            throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
          // Locking reads observe links committed while waiting for the case lock.
          const links = z.array(z.object({ id: z.string() })).parse(
            await tx.$queryRaw`
          SELECT id FROM defects WHERE tenant_id=${tenantId} AND project_id=${projectId}
            AND source_test_case_id=${caseId} LIMIT 1 FOR UPDATE`,
          );
          if (links.length)
            throw new BusinessError(
              409,
              commonErrorCodes.STATE_CONFLICT,
              'Linked defects prevent permanent deletion.',
            );
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'test_case.delete',
            objectType: 'test_case',
            objectId: caseId,
            metadata: {
              requirementId: current.requirementId,
              code: current.code,
              title: current.title,
              state: current.state,
              version: current.version,
              sourceSnapshotId: current.sourceSnapshotId,
            },
          });
          await tx.testCases.delete({ where: { id: caseId } });
          return { deleted: true as const };
        },
      );
    });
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
            upgradeReplay: upgradeCaseReplay,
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
            await TestingCasesService.lockRequirement(tx, tenantId, projectId, hint.requirementId);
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
                ...resetSmoke,
                version: { increment: 1 },
                updatedBy: actor.userId,
              },
            });
            if (changed.count !== 1)
              throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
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
