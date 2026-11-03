import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { dbTransaction } from '../../common/utils/db-transaction.js';
import { newId } from '../../common/utils/id.js';
import { decodeCursor, encodeCursor } from '../../common/utils/cursor.js';
import { writeAudit } from '../../common/utils/audit.js';
import { idempotent, requestHash } from '../../common/utils/idempotency.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import * as dto from './dto/testing-runs.dto.js';

const LEASE_SECONDS = 120;
const TERMINAL_ITEM_STATUSES = ['passed', 'failed', 'blocked', 'skipped', 'interrupted'];
const caseSnapshotSchema = z.object({
  title: z.string().nullish(),
  code: z.string().nullish(),
  steps: dto.runItemResponse.shape.steps,
});

const requirementStatusSelect = {
  id: true,
  status: true,
  testingRevision: true,
  testingSourceRevision: true,
  currentTestBasisId: true,
} satisfies Prisma.RequirementsSelect;
type RequirementStatusRow = Prisma.RequirementsGetPayload<{
  select: typeof requirementStatusSelect;
}>;

const runSummarySelect = {
  id: true,
  projectId: true,
  requirementId: true,
  basisId: true,
  channel: true,
  origin: true,
  ownerId: true,
  tokenId: true,
  iterationId: true,
  iterationName: true,
  contextJson: true,
  status: true,
  version: true,
  startedAt: true,
  finishedAt: true,
  leaseExpiresAt: true,
  createdAt: true,
  _count: { select: { items: true } },
} satisfies Prisma.TestRunsSelect;
type RunRow = Prisma.TestRunsGetPayload<{ select: typeof runSummarySelect }>;

type ItemRow = Prisma.TestRunItemsGetPayload<{
  select: {
    id: true;
    runId: true;
    caseId: true;
    caseVersion: true;
    clarityRevision: true;
    caseSnapshotJson: true;
    status: true;
    version: true;
    observedMd: true;
    failedStepId: true;
    evidenceJson: true;
    startedAt: true;
    finishedAt: true;
  };
}>;

function runSummary(row: RunRow): z.infer<typeof dto.runSummary> {
  return dto.runSummary.parse({
    id: row.id,
    projectId: row.projectId,
    requirementId: row.requirementId,
    basisId: row.basisId,
    channel: row.channel,
    origin: row.origin,
    ownerId: row.ownerId,
    status: row.status,
    version: row.version,
    context: row.contextJson,
    itemCount: row._count.items,
    iterationId: row.iterationId,
    iterationName: row.iterationName,
    createdAt: row.createdAt.toISOString(),
    startedAt: row.startedAt?.toISOString() ?? null,
    finishedAt: row.finishedAt?.toISOString() ?? null,
  });
}

function evidenceOf(row: ItemRow) {
  const value = row.evidenceJson as { refs?: string[]; notesMd?: string } | null;
  if (!value) return null;
  return { refs: value.refs ?? [], notesMd: value.notesMd ?? null };
}

@Injectable()
export class TestingRunsService {
  private readonly logger = new Logger(TestingRunsService.name);
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
  ) {}

  // --- authorization helpers ---

  /** AI-channel writes must come from a PAT whose allowTestExecution was
   * explicitly granted; JWT callers may create pending AI runs but never write
   * AI results. */
  private static async assertAiExecutionGrant(tx: Prisma.TransactionClient, actor: Actor) {
    if (!actor.personalTokenId) {
      throw new BusinessError(403, commonErrorCodes.FORBIDDEN, 'AI result writes require a PAT.');
    }
    const rows = await tx.$queryRaw<{ allow_test_execution: boolean }[]>`
      SELECT allow_test_execution FROM personal_access_tokens
      WHERE id = ${actor.personalTokenId} AND user_id = ${actor.userId}
        AND tenant_id = ${actor.tenantId} AND revoked_at IS NULL
        AND expires_at > UTC_TIMESTAMP(3)`;
    if (!rows[0]?.allow_test_execution) {
      throw new BusinessError(403, commonErrorCodes.FORBIDDEN, 'Token lacks test execution grant.');
    }
  }

  private static canManage(
    actor: Actor,
    scope: { member: { role: string }; project: { leaderId: string } },
  ) {
    return (
      ['owner', 'admin'].includes(scope.member.role) ||
      (scope.project.leaderId === actor.userId && scope.project.leaderId !== '')
    );
  }

  // --- validity ---

  private static basisRevisionOf(snapshotJson: unknown): number {
    const value = snapshotJson as { testingSourceRevision?: number } | null;
    return typeof value?.testingSourceRevision === 'number' ? value.testingSourceRevision : -1;
  }

  private static validityOf(
    run: { basisId: string },
    requirement: RequirementStatusRow,
    snapshotRevision: number,
  ): z.infer<typeof dto.runValidity> {
    if (!requirement.currentTestBasisId || requirement.currentTestBasisId !== run.basisId) {
      return 'outdated';
    }
    if (requirement.testingSourceRevision !== snapshotRevision) return 'outdated';
    return 'current';
  }

  private async assertWritableContext(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    requirementId: string,
    run: { basisId: string },
  ) {
    const requirement = await tx.requirements.findFirst({
      where: { tenantId, projectId, id: requirementId },
      select: requirementStatusSelect,
    });
    if (!requirement) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    if (requirement.status === 'cancelled') {
      throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT, 'Requirement is cancelled.');
    }
    const snapshot = run.basisId
      ? await tx.testBasisSnapshots.findFirst({
          where: { id: run.basisId, requirementId },
          select: { snapshotJson: true },
        })
      : null;
    const validity = TestingRunsService.validityOf(
      run,
      requirement,
      TestingRunsService.basisRevisionOf(snapshot?.snapshotJson),
    );
    if (validity !== 'current') throw new BusinessError(409, 'SOURCE_CHANGED');
    if (
      snapshot &&
      (await this.snapshotSourcesChanged(
        tx,
        tenantId,
        projectId,
        requirementId,
        snapshot.snapshotJson,
      ))
    )
      throw new BusinessError(409, 'SOURCE_CHANGED');
    return requirement;
  }

  private async snapshotSourcesChanged(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    requirementId: string,
    snapshotJson: unknown,
  ) {
    const parsed = z
      .object({
        sources: z
          .array(
            z.object({
              kind: z.string(),
              documentId: z.string().nullable().optional(),
              contentRevision: z.number().nullable().optional(),
            }),
          )
          .optional(),
      })
      .safeParse(snapshotJson);
    if (!parsed.success) return true;
    const documentSources = (parsed.data.sources ?? []).filter(
      (source) => source.kind === 'document' && source.documentId,
    );
    if (!documentSources.length) return false;
    const resources = await tx.requirementResources.findMany({
      where: { tenantId, projectId, requirementId, category: 'prd', nodeType: 'file' },
      select: { id: true, contentRevision: true },
    });
    const revisions = new Map(resources.map((resource) => [resource.id, resource.contentRevision]));
    return documentSources.some(
      (source) => !source.documentId || revisions.get(source.documentId) !== source.contentRevision,
    );
  }

  // --- commands ---

  async create(
    actor: Actor,
    tenantId: string,
    projectId: string,
    body: z.infer<typeof dto.runCreate>,
    key: string,
  ) {
    return dbTransaction(
      this.db,
      async (tx) => {
        await this.access.project(actor, tenantId, projectId, { tx, write: true });
        if (actor.personalTokenId && body.channel !== 'ai')
          throw new BusinessError(
            403,
            commonErrorCodes.FORBIDDEN,
            'PAT runs must use the AI channel.',
          );
        if (body.channel === 'ai' && actor.personalTokenId)
          await TestingRunsService.assertAiExecutionGrant(tx, actor);
        return idempotent(
          tx,
          {
            tenantId,
            userId: actor.userId,
            scope: 'testing.run.create',
            key,
            method: 'POST',
            path: `/tenants/${tenantId}/projects/${projectId}/requirements/${body.requirementId}/test-runs`,
            body,
            validateReplay: async (result) => {
              const exists = await tx.testRuns.findFirst({
                where: { id: result.runId, tenantId, projectId },
                select: { id: true },
              });
              if (!exists) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
            },
          },
          z.strictObject({ runId: z.uuid(), status: dto.runStatus }),
          async () => {
            const requirement = await tx.requirements.findFirst({
              where: { tenantId, projectId, id: body.requirementId },
              select: {
                ...requirementStatusSelect,
                iterationId: true,
                version: true,
              },
            });
            if (!requirement) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
            if (requirement.status === 'cancelled') {
              throw new BusinessError(
                409,
                commonErrorCodes.STATE_CONFLICT,
                'Requirement is cancelled.',
              );
            }
            if (
              !requirement.currentTestBasisId ||
              requirement.currentTestBasisId !== body.basisId
            ) {
              throw new BusinessError(
                409,
                'TEST_BASIS_MISMATCH',
                'Run must pin the current basis.',
              );
            }
            const snapshot = await tx.testBasisSnapshots.findFirst({
              where: { id: body.basisId, requirementId: body.requirementId },
              select: { id: true, snapshotJson: true },
            });
            if (!snapshot) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
            const cases = await tx.testCases.findMany({
              where: {
                tenantId,
                projectId,
                requirementId: body.requirementId,
                id: { in: body.caseIds },
              },
              select: {
                id: true,
                version: true,
                clarityRevision: true,
                state: true,
                reviewedBasisId: true,
                stepsJson: true,
                title: true,
                code: true,
              },
            });
            if (cases.length !== body.caseIds.length) {
              throw new BusinessError(400, 'INVALID_VALUE', 'Unknown case in run selection.');
            }
            for (const c of cases) {
              if (c.state !== 'active' || c.reviewedBasisId !== body.basisId) {
                throw new BusinessError(
                  409,
                  'TEST_BASIS_MISMATCH',
                  `Case ${c.code} is retired or not reviewed against this basis.`,
                );
              }
              if (c.version !== body.caseVersions[c.id]) {
                throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
              }
            }
            const openClarifications = await tx.testCaseClarifications.count({
              where: {
                tenantId,
                projectId,
                requirementId: body.requirementId,
                state: 'open',
                caseId: { in: body.caseIds },
              },
            });
            if (openClarifications > 0) {
              throw new BusinessError(
                409,
                'STATE_CONFLICT',
                'Selected cases have open clarifications; resolve them first.',
              );
            }
            let iterationName: string | null = null;
            if (requirement.iterationId) {
              const iteration = await tx.iterations.findFirst({
                where: { tenantId, projectId, id: requirement.iterationId },
                select: { name: true },
              });
              iterationName = iteration?.name ?? null;
            }
            const runId = newId();
            const now = new Date();
            await tx.testRuns.create({
              data: {
                id: runId,
                tenantId,
                projectId,
                requirementId: body.requirementId,
                basisId: body.basisId,
                channel: body.channel,
                origin: actor.personalTokenId ? 'mcp' : 'web',
                ownerId: actor.userId,
                tokenId: actor.personalTokenId,
                iterationId: requirement.iterationId,
                iterationName,
                contextJson: body.context,
                contextHash: requestHash(body.context),
                status: 'pending',
                version: 0,
                createdBy: actor.userId,
                createdAt: now,
                updatedAt: now,
              },
            });
            await tx.testRunItems.createMany({
              data: cases.map((c) => ({
                id: newId(),
                tenantId,
                projectId,
                runId,
                caseId: c.id,
                caseVersion: c.version,
                clarityRevision: c.clarityRevision,
                caseSnapshotJson: { title: c.title, code: c.code, steps: c.stepsJson },
                status: 'not_run',
                version: 0,
                createdAt: now,
              })),
            });
            await writeAudit(tx, {
              tenantId,
              actorUserId: actor.userId,
              action: 'test_run.create',
              objectType: 'test_run',
              objectId: runId,
              metadata: {
                requirementId: body.requirementId,
                channel: body.channel,
                cases: cases.length,
              },
            });
            return { runId, status: 'pending' as const };
          },
        );
      },
      { maxWait: 200, timeout: 8000 },
    );
  }

  async get(actor: Actor, tenantId: string, projectId: string, runId: string) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const run = await tx.testRuns.findFirst({
        where: { tenantId, projectId, id: runId },
        select: runSummarySelect,
      });
      if (!run) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      const [items, requirement, snapshot] = await Promise.all([
        tx.testRunItems.findMany({
          where: { runId },
          orderBy: [{ caseId: 'asc' }],
          select: {
            id: true,
            runId: true,
            caseId: true,
            caseVersion: true,
            clarityRevision: true,
            caseSnapshotJson: true,
            status: true,
            version: true,
            observedMd: true,
            failedStepId: true,
            evidenceJson: true,
            startedAt: true,
            finishedAt: true,
          },
        }),
        tx.requirements.findFirst({
          where: { tenantId, projectId, id: run.requirementId },
          select: requirementStatusSelect,
        }),
        tx.testBasisSnapshots.findFirst({
          where: { tenantId, projectId, requirementId: run.requirementId, id: run.basisId },
          select: { snapshotJson: true },
        }),
      ]);
      const currentCases = await tx.testCases.findMany({
        where: { tenantId, projectId, id: { in: items.map((i) => i.caseId) } },
        select: { id: true, version: true, clarityRevision: true, state: true },
      });
      const caseState = new Map(currentCases.map((c) => [c.id, c]));
      const counts: Record<string, number> = {};
      for (const item of items) counts[item.status] = (counts[item.status] ?? 0) + 1;
      const basisValidity = requirement
        ? TestingRunsService.validityOf(
            run,
            requirement,
            TestingRunsService.basisRevisionOf(snapshot?.snapshotJson),
          )
        : 'unknown';
      const sourceChanged = snapshot
        ? await this.snapshotSourcesChanged(
            tx,
            tenantId,
            projectId,
            run.requirementId,
            snapshot.snapshotJson,
          )
        : true;
      const outdatedByItem = new Map(
        items.map((item) => {
          const current = caseState.get(item.caseId);
          return [
            item.id,
            sourceChanged ||
              basisValidity !== 'current' ||
              !current ||
              current.version !== item.caseVersion ||
              current.clarityRevision !== item.clarityRevision ||
              current.state !== 'active',
          ];
        }),
      );
      const validity =
        basisValidity === 'unknown' || sourceChanged || [...outdatedByItem.values()].some(Boolean)
          ? 'outdated'
          : 'current';
      return dto.runDetail.parse({
        ...runSummary(run),
        validity,
        resultCounts: counts,
        items: items.map((item) => {
          const snapshotValue = caseSnapshotSchema.parse(item.caseSnapshotJson);
          return dto.runItemResponse.parse({
            id: item.id,
            caseId: item.caseId,
            caseCode: snapshotValue?.code ?? null,
            caseTitle: snapshotValue?.title ?? null,
            steps: snapshotValue.steps,
            caseVersion: item.caseVersion,
            clarityRevision: item.clarityRevision,
            status: item.status,
            version: item.version,
            observedMd: item.observedMd,
            failedStepId: item.failedStepId,
            evidence: evidenceOf(item),
            startedAt: item.startedAt?.toISOString() ?? null,
            finishedAt: item.finishedAt?.toISOString() ?? null,
            outdated: outdatedByItem.get(item.id) ?? true,
          });
        }),
      });
    });
  }

  async list(
    actor: Actor,
    tenantId: string,
    projectId: string,
    query: z.infer<typeof dto.runQuery>,
  ) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const binding = {
        tenantId,
        projectId,
        resource: 'test-runs',
        requirementId: query.requirementId ?? null,
        channel: query.channel ?? null,
        status: query.status ?? null,
        ownerId: query.ownerId ?? null,
        iterationId: query.iterationId ?? null,
        contextHash: query.contextHash ?? null,
        sort: 'createdAt_desc_id_desc',
      };
      const cursor = decodeCursor(query.cursor, binding);
      const where: Prisma.TestRunsWhereInput = {
        tenantId,
        projectId,
        ...(query.requirementId ? { requirementId: query.requirementId } : {}),
        ...(query.channel ? { channel: query.channel } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.ownerId ? { ownerId: query.ownerId } : {}),
        ...(query.iterationId ? { iterationId: query.iterationId } : {}),
        ...(query.contextHash ? { contextHash: query.contextHash } : {}),
      };
      const position = cursor
        ? {
            OR: [{ createdAt: { lt: cursor.at } }, { createdAt: cursor.at, id: { lt: cursor.id } }],
          }
        : {};
      let rows: RunRow[];
      let hasMore: boolean;
      let lastCursor: { at: Date; id: string } | null;
      const validityFilter = query.validity;
      let total: number | null = null;
      if (validityFilter) {
        const candidates = await this.findValidRunPage(
          tx,
          tenantId,
          projectId,
          query,
          validityFilter,
          cursor,
        );
        const ids = candidates.map((candidate) => candidate.id);
        const loaded = ids.length
          ? await tx.testRuns.findMany({
              where: { tenantId, projectId, id: { in: ids } },
              select: runSummarySelect,
            })
          : [];
        const byId = new Map(loaded.map((row) => [row.id, row]));
        rows = candidates.flatMap((candidate) => {
          const row = byId.get(candidate.id);
          return row ? [row] : [];
        });
        hasMore = candidates.length > query.limit;
        const lastScanned = candidates.at(Math.min(candidates.length, query.limit) - 1);
        lastCursor = lastScanned ? { at: lastScanned.createdAt, id: lastScanned.id } : null;
        total = await this.countWithValidity(tx, tenantId, projectId, query, validityFilter);
      } else {
        rows = await tx.testRuns.findMany({
          where: { AND: [where, position] },
          select: runSummarySelect,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: query.limit + 1,
        });
        hasMore = rows.length > query.limit;
        const items = rows.slice(0, query.limit);
        rows = items;
        const last = items.at(-1);
        lastCursor = last ? { at: last.createdAt, id: last.id } : null;
      }
      return {
        items: rows.slice(0, query.limit).map(runSummary),
        total,
        pageInfo: {
          nextCursor: hasMore && lastCursor ? encodeCursor(lastCursor, binding) : null,
          hasMore,
        },
      };
    });
  }

  private async findValidRunPage(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    query: z.infer<typeof dto.runQuery>,
    validity: z.infer<typeof dto.runValidity>,
    cursor: { at: Date; id: string } | null,
  ): Promise<{ id: string; createdAt: Date }[]> {
    const itemOutdated = Prisma.sql`EXISTS (
      SELECT 1 FROM test_run_items i
      LEFT JOIN test_cases c ON c.id=i.case_id AND c.tenant_id=r.tenant_id AND c.project_id=r.project_id
      WHERE i.run_id=r.id
        AND (c.id IS NULL OR c.version<>i.case_version OR c.clarity_revision<>i.clarity_revision OR c.state<>'active')
    )`;
    const sourceOutdated = Prisma.sql`EXISTS (
      SELECT 1 FROM JSON_TABLE(
        COALESCE(s.snapshot_json, JSON_OBJECT()),
        '$.sources[*]' COLUMNS(
          kind VARCHAR(16) PATH '$.kind',
          document_id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci PATH '$.documentId' NULL ON EMPTY,
          content_revision INT PATH '$.contentRevision' NULL ON EMPTY
        )
      ) src
      LEFT JOIN requirement_resources rr
        ON rr.id=src.document_id AND rr.tenant_id=r.tenant_id AND rr.project_id=r.project_id AND rr.requirement_id=r.requirement_id
      WHERE src.kind='document' AND (rr.id IS NULL OR rr.content_revision<>src.content_revision)
    )`;
    const basisOutdated = Prisma.sql`(
      r.basis_id IS NULL OR s.id IS NULL OR q.current_test_basis_id IS NULL OR
      q.current_test_basis_id <> r.basis_id OR
      q.testing_source_revision <> COALESCE(
        CAST(JSON_UNQUOTE(JSON_EXTRACT(s.snapshot_json, '$.testingSourceRevision')) AS SIGNED),
        -1
      )
    )`;
    const validityPredicate =
      validity === 'unknown'
        ? Prisma.sql`r.basis_id IS NULL`
        : validity === 'current'
          ? Prisma.sql`NOT (${itemOutdated} OR ${sourceOutdated} OR ${basisOutdated})`
          : Prisma.sql`(${itemOutdated} OR ${sourceOutdated} OR ${basisOutdated})`;
    const position = cursor
      ? Prisma.sql`AND (r.created_at < ${cursor.at} OR (r.created_at = ${cursor.at} AND r.id < ${cursor.id}))`
      : Prisma.empty;
    return tx.$queryRaw<{ id: string; createdAt: Date }[]>`
      SELECT r.id, r.created_at AS createdAt
      FROM test_runs r
      JOIN requirements q ON q.id=r.requirement_id AND q.tenant_id=r.tenant_id AND q.project_id=r.project_id
      LEFT JOIN test_basis_snapshots s ON s.id=r.basis_id AND s.tenant_id=r.tenant_id AND s.project_id=r.project_id
      WHERE r.tenant_id=${tenantId} AND r.project_id=${projectId}
        AND (${query.requirementId ?? null} IS NULL OR r.requirement_id=${query.requirementId ?? null})
        AND (${query.channel ?? null} IS NULL OR r.channel=${query.channel ?? null})
        AND (${query.status ?? null} IS NULL OR r.status=${query.status ?? null})
        AND (${query.ownerId ?? null} IS NULL OR r.owner_id=${query.ownerId ?? null})
        AND (${query.iterationId ?? null} IS NULL OR r.iteration_id=${query.iterationId ?? null})
        AND (${query.contextHash ?? null} IS NULL OR r.context_hash=${query.contextHash ?? null})
        AND ${validityPredicate}
        ${position}
      ORDER BY r.created_at DESC, r.id DESC
      LIMIT ${query.limit + 1}`;
  }

  private async countWithValidity(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    query: z.infer<typeof dto.runQuery>,
    validity: z.infer<typeof dto.runValidity>,
  ): Promise<number> {
    if (validity === 'unknown') {
      const rows = await tx.$queryRaw<{ n: bigint }[]>`
        SELECT COUNT(*) AS n FROM test_runs r
        WHERE r.tenant_id = ${tenantId} AND r.project_id = ${projectId}
          AND r.basis_id IS NULL
          AND (${query.requirementId ?? null} IS NULL OR r.requirement_id = ${query.requirementId ?? null})
          AND (${query.channel ?? null} IS NULL OR r.channel = ${query.channel ?? null})
          AND (${query.status ?? null} IS NULL OR r.status = ${query.status ?? null})
          AND (${query.ownerId ?? null} IS NULL OR r.owner_id = ${query.ownerId ?? null})
          AND (${query.iterationId ?? null} IS NULL OR r.iteration_id = ${query.iterationId ?? null})
          AND (${query.contextHash ?? null} IS NULL OR r.context_hash = ${query.contextHash ?? null})`;
      return Number(rows[0]?.n ?? 0);
    }
    const itemOutdated = Prisma.sql`EXISTS (
            SELECT 1 FROM test_run_items i
            LEFT JOIN test_cases c ON c.id=i.case_id AND c.tenant_id=r.tenant_id AND c.project_id=r.project_id
            WHERE i.run_id=r.id
              AND (c.id IS NULL OR c.version<>i.case_version OR c.clarity_revision<>i.clarity_revision OR c.state<>'active')
          )`;
    const sourceOutdated = Prisma.sql`EXISTS (
            SELECT 1
            FROM JSON_TABLE(
              COALESCE(s.snapshot_json, JSON_OBJECT()),
              '$.sources[*]' COLUMNS(
                kind VARCHAR(16) PATH '$.kind',
                document_id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci PATH '$.documentId' NULL ON EMPTY,
                content_revision INT PATH '$.contentRevision' NULL ON EMPTY
              )
            ) src
            LEFT JOIN requirement_resources rr
              ON rr.id=src.document_id AND rr.tenant_id=r.tenant_id AND rr.project_id=r.project_id AND rr.requirement_id=r.requirement_id
            WHERE src.kind='document' AND (rr.id IS NULL OR rr.content_revision<>src.content_revision)
          )`;
    const basisOutdated = Prisma.sql`(
      r.basis_id IS NULL OR s.id IS NULL OR q.current_test_basis_id IS NULL OR q.current_test_basis_id <> r.basis_id OR
      q.testing_source_revision <> COALESCE(
        CAST(JSON_UNQUOTE(JSON_EXTRACT(s.snapshot_json, '$.testingSourceRevision')) AS SIGNED),
        -1
      )
    )`;
    const validityPredicate =
      validity === 'current'
        ? Prisma.sql`NOT (${itemOutdated} OR ${sourceOutdated} OR ${basisOutdated})`
        : Prisma.sql`(${itemOutdated} OR ${sourceOutdated} OR ${basisOutdated})`;
    const rows = await tx.$queryRaw<{ n: bigint }[]>`
      SELECT COUNT(*) AS n FROM test_runs r
      JOIN requirements q ON q.id = r.requirement_id AND q.tenant_id = r.tenant_id AND q.project_id = r.project_id
      LEFT JOIN test_basis_snapshots s ON s.id = r.basis_id AND s.tenant_id = r.tenant_id AND s.project_id = r.project_id
      WHERE r.tenant_id = ${tenantId} AND r.project_id = ${projectId}
        AND (${query.requirementId ?? null} IS NULL OR r.requirement_id = ${query.requirementId ?? null})
        AND (${query.channel ?? null} IS NULL OR r.channel = ${query.channel ?? null})
        AND (${query.status ?? null} IS NULL OR r.status = ${query.status ?? null})
        AND (${query.ownerId ?? null} IS NULL OR r.owner_id = ${query.ownerId ?? null})
        AND (${query.iterationId ?? null} IS NULL OR r.iteration_id = ${query.iterationId ?? null})
        AND (${query.contextHash ?? null} IS NULL OR r.context_hash = ${query.contextHash ?? null})
        AND ${validityPredicate}`;
    return Number(rows[0]?.n ?? 0);
  }

  /** Human start: JWT owner only, no lease semantics. */
  async start(
    actor: Actor,
    tenantId: string,
    projectId: string,
    runId: string,
    body: z.infer<typeof dto.runStart>,
    key: string,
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
            scope: 'testing.run.start',
            key,
            method: 'POST',
            path: `/tenants/${tenantId}/projects/${projectId}/test-runs/${runId}/start`,
            body,
            validateReplay: async () => {
              const exists = await tx.testRuns.findFirst({
                where: { id: runId, tenantId, projectId },
                select: { id: true },
              });
              if (!exists) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
            },
          },
          z.strictObject({ status: dto.runStatus, version: z.number().int() }),
          async () => {
            if (actor.personalTokenId)
              throw new BusinessError(
                403,
                commonErrorCodes.FORBIDDEN,
                'Human runs require a JWT session.',
              );
            const run = await this.lockRun(tx, tenantId, projectId, runId);
            if (run.channel !== 'human') {
              throw new BusinessError(
                409,
                commonErrorCodes.STATE_CONFLICT,
                'AI runs are claimed via MCP.',
              );
            }
            if (run.ownerId !== actor.userId) {
              throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
            }
            if (run.status !== 'pending') {
              throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
            }
            if (run.version !== body.version) {
              throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
            }
            await this.assertWritableContext(tx, tenantId, projectId, run.requirementId, run);
            await this.assertCurrentRunItems(tx, tenantId, projectId, runId);
            const changed = await tx.testRuns.updateMany({
              where: { id: runId, status: 'pending', version: body.version },
              data: { status: 'running', startedAt: new Date(), version: { increment: 1 } },
            });
            if (changed.count !== 1) throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
            await this.auditRun(tx, actor, tenantId, runId, 'test_run.start');
            return { status: 'running' as const, version: body.version + 1 };
          },
        );
      },
      { maxWait: 200, timeout: 8000 },
    );
  }

  /** Human finish: all items must already be terminal. */
  async finish(
    actor: Actor,
    tenantId: string,
    projectId: string,
    runId: string,
    body: z.infer<typeof dto.runFinish>,
    key: string,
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
            scope: 'testing.run.finish',
            key,
            method: 'POST',
            path: `/tenants/${tenantId}/projects/${projectId}/test-runs/${runId}/finish`,
            body,
            validateReplay: async () => {
              const exists = await tx.testRuns.findFirst({
                where: { id: runId, tenantId, projectId },
                select: { id: true },
              });
              if (!exists) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
            },
          },
          z.strictObject({ status: dto.runStatus, version: z.number().int() }),
          async () => {
            if (actor.personalTokenId)
              throw new BusinessError(
                403,
                commonErrorCodes.FORBIDDEN,
                'Human runs require a JWT session.',
              );
            const run = await this.lockRun(tx, tenantId, projectId, runId);
            if (run.channel !== 'human' || run.ownerId !== actor.userId) {
              throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
            }
            if (run.status !== 'running') {
              throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
            }
            if (run.version !== body.version) {
              throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
            }
            await this.assertWritableContext(tx, tenantId, projectId, run.requirementId, run);
            await this.assertCurrentRunItems(tx, tenantId, projectId, runId);
            const open = await tx.testRunItems.count({
              where: { runId, status: { notIn: TERMINAL_ITEM_STATUSES } },
            });
            if (open > 0) {
              throw new BusinessError(
                409,
                commonErrorCodes.STATE_CONFLICT,
                'Report every remaining item as blocked or skipped before finishing.',
              );
            }
            const changed = await tx.testRuns.updateMany({
              where: { id: runId, status: 'running', version: body.version },
              data: { status: 'finished', finishedAt: new Date(), version: { increment: 1 } },
            });
            if (changed.count !== 1) throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
            await this.auditRun(tx, actor, tenantId, runId, 'test_run.finish');
            return { status: 'finished' as const, version: body.version + 1 };
          },
        );
      },
      { maxWait: 200, timeout: 8000 },
    );
  }

  /** Owner or project manager cancels; channel-agnostic and audited. */
  async cancel(
    actor: Actor,
    tenantId: string,
    projectId: string,
    runId: string,
    body: z.infer<typeof dto.runCancel>,
    key: string,
  ) {
    return dbTransaction(
      this.db,
      async (tx) => {
        const scope = await this.access.project(actor, tenantId, projectId, { tx, write: true });
        return idempotent(
          tx,
          {
            tenantId,
            userId: actor.userId,
            scope: 'testing.run.cancel',
            key,
            method: 'POST',
            path: `/tenants/${tenantId}/projects/${projectId}/test-runs/${runId}/cancel`,
            body,
            validateReplay: async () => {
              const exists = await tx.testRuns.findFirst({
                where: { id: runId, tenantId, projectId },
                select: { id: true },
              });
              if (!exists) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
            },
          },
          z.strictObject({ status: dto.runStatus, version: z.number().int() }),
          async () => {
            const run = await this.lockRun(tx, tenantId, projectId, runId);
            if (run.channel === 'ai' && actor.personalTokenId)
              await TestingRunsService.assertAiExecutionGrant(tx, actor);
            if (run.ownerId !== actor.userId && !TestingRunsService.canManage(actor, scope)) {
              throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
            }
            if (run.status !== 'pending' && run.status !== 'running') {
              throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
            }
            if (run.version !== body.version) {
              throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
            }
            const changed = await tx.testRuns.updateMany({
              where: { id: runId, status: { in: ['pending', 'running'] }, version: body.version },
              data: { status: 'cancelled', finishedAt: new Date(), version: { increment: 1 } },
            });
            if (changed.count !== 1) throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
            await tx.testRunItems.updateMany({
              where: { runId, status: { notIn: TERMINAL_ITEM_STATUSES } },
              data: { status: 'interrupted', finishedAt: new Date(), version: { increment: 1 } },
            });
            await this.auditRun(tx, actor, tenantId, runId, 'test_run.cancel', {
              byManager: run.ownerId !== actor.userId,
            });
            return { status: 'cancelled' as const, version: body.version + 1 };
          },
        );
      },
      { maxWait: 200, timeout: 8000 },
    );
  }

  // --- AI channel (MCP) ---

  async claim(
    actor: Actor,
    tenantId: string,
    projectId: string,
    runId: string,
    body: z.infer<typeof dto.runClaim>,
    key: string,
  ) {
    return dbTransaction(
      this.db,
      async (tx) => {
        await this.access.project(actor, tenantId, projectId, { tx, write: true });
        await TestingRunsService.assertAiExecutionGrant(tx, actor);
        return idempotent(
          tx,
          {
            tenantId,
            userId: actor.userId,
            scope: 'testing.run.claim',
            key,
            method: 'POST',
            path: `/tenants/${tenantId}/projects/${projectId}/test-runs/${runId}/claim`,
            body,
            validateReplay: async () => {
              const exists = await tx.testRuns.findFirst({
                where: { id: runId, tenantId, projectId },
                select: { id: true },
              });
              if (!exists) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
            },
          },
          z.strictObject({
            status: z.literal('running'),
            leaseSeconds: z.number().int().positive(),
            version: z.number().int(),
          }),
          async () => {
            const run = await this.lockRun(tx, tenantId, projectId, runId);
            if (
              run.channel !== 'ai' ||
              run.ownerId !== actor.userId ||
              (run.tokenId !== null && run.tokenId !== actor.personalTokenId)
            ) {
              throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
            }
            if (run.status !== 'pending') {
              throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
            }
            if (run.version !== body.version) {
              throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
            }
            await this.assertWritableContext(tx, tenantId, projectId, run.requirementId, run);
            await this.assertCurrentRunItems(tx, tenantId, projectId, runId);
            const changed = await tx.$executeRaw`
          UPDATE test_runs SET status='running', claim_id=${body.claimId},
            token_id=COALESCE(token_id, ${actor.personalTokenId}),
            lease_expires_at=DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ${LEASE_SECONDS} SECOND),
            started_at=COALESCE(started_at, UTC_TIMESTAMP(3)),
            version=version+1, updated_at=UTC_TIMESTAMP(3)
          WHERE id=${runId} AND tenant_id=${tenantId} AND project_id=${projectId}
            AND status='pending' AND version=${body.version} AND owner_id=${actor.userId}
            AND (token_id IS NULL OR token_id=${actor.personalTokenId})`;
            if (changed !== 1) throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
            await this.auditRun(tx, actor, tenantId, runId, 'test_run.claim');
            return {
              status: 'running' as const,
              leaseSeconds: LEASE_SECONDS,
              version: body.version + 1,
            };
          },
        );
      },
      { maxWait: 200, timeout: 8000 },
    );
  }

  async heartbeat(
    actor: Actor,
    tenantId: string,
    projectId: string,
    runId: string,
    claimId: string,
  ) {
    return dbTransaction(
      this.db,
      async (tx) => {
        await this.access.project(actor, tenantId, projectId, { tx, write: true });
        await TestingRunsService.assertAiExecutionGrant(tx, actor);
        const changed = await tx.$executeRaw`
          UPDATE test_runs SET lease_expires_at=DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ${LEASE_SECONDS} SECOND),
            updated_at=UTC_TIMESTAMP(3)
          WHERE id=${runId} AND tenant_id=${tenantId} AND project_id=${projectId}
            AND status='running' AND claim_id=${claimId}
            AND owner_id=${actor.userId} AND token_id=${actor.personalTokenId}
            AND lease_expires_at > UTC_TIMESTAMP(3)`;
        if (changed !== 1) throw new BusinessError(409, 'LEASE_EXPIRED');
        const [row] = await tx.$queryRaw<{ version: number }[]>`
          SELECT version FROM test_runs
          WHERE id=${runId} AND tenant_id=${tenantId} AND project_id=${projectId}`;
        return { leaseSeconds: LEASE_SECONDS, version: Number(row?.version ?? 0) };
      },
      { maxWait: 200, timeout: 5000 },
    );
  }

  /** Report one item result. Human: JWT owner on a human run. AI: MCP token
   * with grant on an owned, claimed, leased run. Terminal states are final. */
  async reportResult(
    actor: Actor,
    tenantId: string,
    projectId: string,
    runId: string,
    itemId: string,
    body: z.infer<typeof dto.itemResultHuman>,
    key: string,
    claimId?: string,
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
            scope: 'testing.run.item-result',
            key,
            method: 'POST',
            path: `/tenants/${tenantId}/projects/${projectId}/test-runs/${runId}/items/${itemId}/result`,
            body,
            validateReplay: async () => {
              const exists = await tx.testRunItems.findFirst({
                where: { id: itemId, runId },
                select: { id: true },
              });
              if (!exists) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
            },
          },
          z.strictObject({ status: dto.itemStatus, version: z.number().int() }),
          async () => {
            const run = await this.lockRun(tx, tenantId, projectId, runId);
            const item = await tx.testRunItems.findFirst({
              where: { id: itemId, runId },
              select: {
                id: true,
                caseId: true,
                caseVersion: true,
                clarityRevision: true,
                caseSnapshotJson: true,
                status: true,
                version: true,
              },
            });
            if (!item) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
            await this.assertCurrentItem(
              tx,
              tenantId,
              projectId,
              item.caseId,
              item.caseVersion,
              item.clarityRevision,
            );
            if (run.channel === 'human') {
              if (actor.personalTokenId || run.ownerId !== actor.userId) {
                throw new BusinessError(
                  403,
                  commonErrorCodes.FORBIDDEN,
                  'Human results require the JWT owner.',
                );
              }
            } else {
              await TestingRunsService.assertAiExecutionGrant(tx, actor);
              if (
                !claimId ||
                run.ownerId !== actor.userId ||
                run.tokenId !== actor.personalTokenId
              ) {
                throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
              }
              const [lease] = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM test_runs WHERE id=${runId} AND status='running' AND claim_id IS NOT NULL
              AND claim_id=${claimId} AND tenant_id=${tenantId} AND project_id=${projectId}
              AND lease_expires_at > UTC_TIMESTAMP(3)`;
              if (!lease) throw new BusinessError(409, 'LEASE_EXPIRED');
            }
            if (run.status !== 'running') {
              throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
            }
            await this.assertWritableContext(tx, tenantId, projectId, run.requirementId, run);
            await this.assertCurrentRunItems(tx, tenantId, projectId, runId);
            if (TERMINAL_ITEM_STATUSES.includes(item.status)) {
              throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT, 'Result is terminal.');
            }
            if (item.version !== body.version) {
              throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
            }
            if (body.status === 'failed') {
              const snapshot = caseSnapshotSchema.parse(item.caseSnapshotJson);
              const stepIds = snapshot.steps.map((step) => step.stepId);
              if (!stepIds.includes(body.failedStepId)) {
                throw new BusinessError(
                  400,
                  'INVALID_VALUE',
                  'failedStepId is not part of the case.',
                );
              }
            }
            const now = new Date();
            const changed = await tx.testRunItems.updateMany({
              where: {
                id: itemId,
                runId,
                version: body.version,
                status: { notIn: TERMINAL_ITEM_STATUSES },
              },
              data: {
                status: body.status,
                observedMd: body.observedMd,
                failedStepId: body.status === 'failed' ? body.failedStepId : null,
                evidenceJson: body.evidence
                  ? { refs: body.evidence.refs, notesMd: body.evidence.notesMd ?? null }
                  : undefined,
                startedAt: item.status === 'not_run' ? now : undefined,
                finishedAt: now,
                version: { increment: 1 },
              },
            });
            if (changed.count !== 1) throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
            await this.auditRun(tx, actor, tenantId, runId, 'test_run.item_result', {
              itemId,
              status: body.status,
            });
            return { status: body.status, version: body.version + 1 };
          },
        );
      },
      { maxWait: 200, timeout: 8000 },
    );
  }

  /** AI finish: remaining items are explicitly blocked/skipped, never passed. */
  async finishAi(
    actor: Actor,
    tenantId: string,
    projectId: string,
    runId: string,
    body: z.infer<typeof dto.runFinishAi>,
    claimId: string,
    key: string,
  ) {
    return dbTransaction(
      this.db,
      async (tx) => {
        await this.access.project(actor, tenantId, projectId, { tx, write: true });
        await TestingRunsService.assertAiExecutionGrant(tx, actor);
        return idempotent(
          tx,
          {
            tenantId,
            userId: actor.userId,
            scope: 'testing.run.finish-ai',
            key,
            method: 'POST',
            path: `/tenants/${tenantId}/projects/${projectId}/test-runs/${runId}/finish-ai`,
            body: { ...body, claimId },
            validateReplay: async () => {
              const exists = await tx.testRuns.findFirst({
                where: { id: runId, tenantId, projectId },
                select: { id: true },
              });
              if (!exists) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
            },
          },
          z.strictObject({ status: z.literal('finished'), version: z.number().int() }),
          async () => {
            const run = await this.lockRun(tx, tenantId, projectId, runId);
            if (
              run.channel !== 'ai' ||
              run.ownerId !== actor.userId ||
              run.tokenId !== actor.personalTokenId
            ) {
              throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
            }
            if (run.status !== 'running') {
              throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
            }
            if (run.version !== body.version) {
              throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
            }
            if (!run.leaseExpiresAt || run.leaseExpiresAt.getTime() <= Date.now()) {
              throw new BusinessError(409, 'LEASE_EXPIRED');
            }
            await this.assertWritableContext(tx, tenantId, projectId, run.requirementId, run);
            const items = await tx.testRunItems.findMany({
              where: { runId, status: { notIn: TERMINAL_ITEM_STATUSES } },
              select: { id: true, caseId: true },
            });
            for (const item of items) {
              const remaining = body.remaining.find((r) => r.caseId === item.caseId);
              if (!remaining) {
                throw new BusinessError(
                  409,
                  commonErrorCodes.STATE_CONFLICT,
                  'Report every remaining item as blocked or skipped before finishing.',
                );
              }
              await tx.testRunItems.updateMany({
                where: { id: item.id, status: { notIn: TERMINAL_ITEM_STATUSES } },
                data: {
                  status: remaining.status,
                  observedMd: remaining.observedMd,
                  finishedAt: new Date(),
                  version: { increment: 1 },
                },
              });
            }
            const changed = await tx.$executeRaw`
          UPDATE test_runs SET status='finished', finished_at=UTC_TIMESTAMP(3),
            version=version+1, updated_at=UTC_TIMESTAMP(3)
          WHERE id=${runId} AND tenant_id=${tenantId} AND project_id=${projectId}
            AND status='running' AND claim_id=${claimId} AND version=${body.version}
            AND owner_id=${actor.userId} AND token_id=${actor.personalTokenId}
            AND lease_expires_at > UTC_TIMESTAMP(3)`;
            if (changed !== 1) throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
            await this.auditRun(tx, actor, tenantId, runId, 'test_run.finish_ai');
            return { status: 'finished' as const, version: body.version + 1 };
          },
        );
      },
      { maxWait: 200, timeout: 8000 },
    );
  }

  /** Expire AI leases whose client vanished; non-terminal items become interrupted. */
  @Interval(30000)
  async expireLeases(): Promise<void> {
    try {
      const expired = await this.db.$executeRaw`
        UPDATE test_runs SET status='interrupted', finished_at=UTC_TIMESTAMP(3), version=version+1, updated_at=UTC_TIMESTAMP(3)
        WHERE status='running' AND channel='ai' AND lease_expires_at IS NOT NULL
          AND lease_expires_at <= UTC_TIMESTAMP(3)`;
      if (expired > 0) {
        await this.db.$executeRaw`
          UPDATE test_run_items i JOIN test_runs r ON r.id = i.run_id
          SET i.status='interrupted', i.finished_at=UTC_TIMESTAMP(3), i.version=i.version+1
          WHERE r.status='interrupted' AND i.status IN ('not_run','running')`;
        this.logger.warn({ event: 'test_run.lease_expired', runs: expired });
      }
    } catch (error) {
      this.logger.warn({
        event: 'test_run.lease_expiry_failed',
        errorType: error instanceof Error ? error.name : 'UnknownError',
      });
    }
  }

  private async assertCurrentRunItems(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    runId: string,
  ) {
    const items = await tx.testRunItems.findMany({
      where: { runId, status: { notIn: TERMINAL_ITEM_STATUSES } },
      select: { caseId: true, caseVersion: true, clarityRevision: true },
    });
    const cases = await tx.testCases.findMany({
      where: { tenantId, projectId, id: { in: items.map((item) => item.caseId) } },
      select: { id: true, version: true, clarityRevision: true, state: true },
    });
    const byId = new Map(cases.map((item) => [item.id, item]));
    if (
      items.some((item) => {
        const current = byId.get(item.caseId);
        return (
          !current ||
          current.version !== item.caseVersion ||
          current.clarityRevision !== item.clarityRevision ||
          current.state !== 'active'
        );
      })
    )
      throw new BusinessError(409, 'SOURCE_CHANGED');
  }

  private async assertCurrentItem(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    caseId: string,
    caseVersion: number,
    clarityRevision: number,
  ) {
    const current = await tx.testCases.findFirst({
      where: { tenantId, projectId, id: caseId },
      select: { version: true, clarityRevision: true, state: true },
    });
    if (
      !current ||
      current.version !== caseVersion ||
      current.clarityRevision !== clarityRevision ||
      current.state !== 'active'
    )
      throw new BusinessError(409, 'SOURCE_CHANGED');
  }

  private async lockRun(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    runId: string,
  ): Promise<RunRow> {
    await tx.$queryRaw`SELECT id FROM test_runs WHERE id=${runId} AND tenant_id=${tenantId} FOR UPDATE`;
    const run = await tx.testRuns.findFirst({
      where: { tenantId, projectId, id: runId },
      select: runSummarySelect,
    });
    if (!run) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return run;
  }

  private async auditRun(
    tx: Prisma.TransactionClient,
    actor: Actor,
    tenantId: string,
    runId: string,
    action: string,
    metadata?: Prisma.InputJsonObject,
  ) {
    await writeAudit(tx, {
      tenantId,
      actorUserId: actor.userId,
      action,
      objectType: 'test_run',
      objectId: runId,
      metadata: metadata ?? {},
    });
  }
}
