import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { dbTransaction } from '../../common/utils/db-transaction.js';
import { idempotent } from '../../common/utils/idempotency.js';
import { newId } from '../../common/utils/id.js';
import { writeAudit } from '../../common/utils/audit.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import { RequirementResourcesService } from '../requirements/requirement-resources.service.js';
import type { Actor } from '../identity/actor.js';
import { basisHash, testingStrategyVersion } from './testing-source-revision.js';
import * as dto from './dto/testing.dto.js';

type BasisPoint = z.infer<typeof dto.basisPoint>;
type CoverageIssue = z.infer<typeof dto.coverageIssue>;
type SourceRef = z.infer<typeof dto.basisSources>[number];

const snapshotSelect = {
  id: true,
  seq: true,
  parentBasisId: true,
  basisHash: true,
  snapshotJson: true,
  coverageIssuesJson: true,
  origin: true,
  actorId: true,
  createdAt: true,
} satisfies Prisma.TestBasisSnapshotsSelect;
type SnapshotRow = Prisma.TestBasisSnapshotsGetPayload<{ select: typeof snapshotSelect }>;

type StoredSnapshot = {
  strategyVersion: number;
  title: string;
  descriptionMd: string | null;
  acceptanceCriteriaMd: string | null;
  points: BasisPoint[];
  sources: SourceRef[];
  requirementVersion: number;
  testingSourceRevision: number;
  testingRevision: number;
  documentSnapshots: {
    resourceId: string;
    contentRevision: number;
    sha256: string;
    markdown: string;
  }[];
};

function parseSnapshot(row: SnapshotRow): StoredSnapshot {
  const value = row.snapshotJson as unknown;
  return z
    .object({
      strategyVersion: z.number(),
      title: z.string(),
      descriptionMd: z.string().nullable(),
      acceptanceCriteriaMd: z.string().nullable(),
      points: z.array(dto.basisPoint),
      sources: dto.basisSources,
      requirementVersion: z.number().int(),
      testingSourceRevision: z.number().int(),
      testingRevision: z.number().int().nonnegative().default(0),
      documentSnapshots: z
        .array(
          z.object({
            resourceId: z.string(),
            contentRevision: z.number().int().nonnegative(),
            sha256: z.string().length(64),
            markdown: z.string(),
          }),
        )
        .default([]),
    })
    .parse(value);
}

const requirementContentSelect = {
  id: true,
  title: true,
  descriptionMd: true,
  acceptanceCriteriaMd: true,
  status: true,
  version: true,
  testingRevision: true,
  testingSourceRevision: true,
  currentTestBasisId: true,
} satisfies Prisma.RequirementsSelect;
type RequirementRow = Prisma.RequirementsGetPayload<{ select: typeof requirementContentSelect }>;

@Injectable()
export class TestingBasisService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly resources: RequirementResourcesService,
  ) {}

  /** Resolve the requirement content that feeds hashing; PRD sources are only
   * referenced by id+revision in v1 (their bodies stay in the documents store). */
  private static currentSources(
    row: RequirementRow,
    sources: SourceRef[],
    resources: { id: string; contentRevision: number }[] = [],
  ) {
    const revisions = new Map(resources.map((resource) => [resource.id, resource.contentRevision]));
    return sources.map((source) =>
      source.kind === 'requirement'
        ? { kind: 'requirement' as const, contentRevision: row.testingSourceRevision }
        : {
            kind: 'document' as const,
            documentId: source.documentId ?? null,
            contentRevision:
              source.documentId && revisions.has(source.documentId)
                ? revisions.get(source.documentId)
                : null,
          },
    );
  }

  async get(actor: Actor, tenantId: string, projectId: string, requirementId: string) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const requirement = await tx.requirements.findFirst({
        where: { tenantId, projectId, id: requirementId },
        select: requirementContentSelect,
      });
      if (!requirement) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      const latest = await tx.testBasisSnapshots.findFirst({
        where: { tenantId, projectId, requirementId },
        orderBy: [{ seq: 'desc' }],
        select: snapshotSelect,
      });
      const stored = latest ? parseSnapshot(latest) : null;
      const resources = await tx.requirementResources.findMany({
        where: { tenantId, projectId, requirementId, category: 'prd', nodeType: 'file' },
        select: { id: true, contentRevision: true },
      });
      const sources = TestingBasisService.currentSources(
        requirement,
        stored?.sources ?? [{ kind: 'requirement' }],
        resources,
      );
      const currentHash = basisHash(requirement, sources);
      return dto.testBasisResponse.parse({
        testingRevision: requirement.testingRevision,
        id: latest?.id ?? null,
        seq: latest?.seq ?? null,
        basisHash: latest?.basisHash ?? null,
        origin: (latest?.origin as 'human' | 'ai' | undefined) ?? null,
        createdAt: latest?.createdAt.toISOString() ?? null,
        sourceRevisions: {
          testingSourceRevision: requirement.testingSourceRevision,
          sources,
        },
        currentBasisHash: currentHash,
        contentChanged: latest ? currentHash !== latest.basisHash : true,
        points: stored?.points ?? null,
        coverageIssues: z
          .array(dto.coverageIssue)
          .parse(latest?.coverageIssuesJson ?? []) satisfies CoverageIssue[],
      });
    });
  }

  /** Human confirmation of the baseline and its coverage mapping. Immutable
   * snapshot; moves requirements.currentTestBasisId and bumps testingRevision. */
  async confirm(
    actor: Actor,
    tenantId: string,
    projectId: string,
    requirementId: string,
    body: z.infer<typeof dto.testBasisConfirmation>,
    idempotencyKey?: string,
  ) {
    await this.access.project(actor, tenantId, projectId, { write: true });
    const documentSnapshots = await Promise.all(
      body.sources
        .filter((source) => source.kind === 'document' && source.documentId)
        .map((source) =>
          this.resources.text(
            actor,
            { tenantId, projectId, requirementId },
            source.documentId!,
            'prd',
            new AbortController().signal,
          ),
        ),
    );
    return dbTransaction(
      this.db,
      (tx) =>
        idempotent(
          tx,
          {
            tenantId,
            userId: actor.userId,
            scope: 'testing.basis.confirm',
            key: idempotencyKey ?? newId(),
            method: 'POST',
            path: `/tenants/${tenantId}/projects/${projectId}/requirements/${requirementId}/test-basis-confirmations`,
            body,
          },
          z.strictObject({
            basisId: z.uuid(),
            seq: z.number().int().nonnegative(),
            basisHash: z.string().length(64),
            testingRevision: z.number().int().nonnegative(),
          }),
          async () => {
            await this.access.project(actor, tenantId, projectId, { tx, write: true });
            // Serialize concurrent confirmations so basis seq allocation is stable.
            await tx.$queryRaw`SELECT id FROM requirements WHERE id = ${requirementId} AND tenant_id = ${tenantId} FOR UPDATE`;
            const requirement = await tx.requirements.findFirst({
              where: { tenantId, projectId, id: requirementId },
              select: requirementContentSelect,
            });
            if (!requirement) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
            if (
              body.testingRevision !== undefined &&
              body.testingRevision !== requirement.testingRevision
            )
              throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
            if (
              body.expectedBasisId !== undefined &&
              body.expectedBasisId !== requirement.currentTestBasisId
            )
              throw new BusinessError(409, 'TEST_BASIS_MISMATCH');
            if (requirement.status === 'cancelled') {
              throw new BusinessError(
                409,
                commonErrorCodes.STATE_CONFLICT,
                'Requirement is cancelled.',
              );
            }

            const resources = await tx.requirementResources.findMany({
              where: { tenantId, projectId, requirementId, category: 'prd', nodeType: 'file' },
              select: { id: true, contentRevision: true },
            });
            const currentResources = new Map(
              resources.map((resource) => [resource.id, resource.contentRevision]),
            );
            const sourceKeys = new Set<string>();
            for (const source of body.sources) {
              const key =
                source.kind === 'requirement'
                  ? 'requirement'
                  : `document:${source.documentId ?? ''}:${source.contentRevision ?? ''}`;
              if (sourceKeys.has(key))
                throw new BusinessError(
                  400,
                  commonErrorCodes.FIELD_VALIDATION,
                  'Duplicate source.',
                );
              sourceKeys.add(key);
              if (
                source.kind === 'document' &&
                (!source.documentId ||
                  source.contentRevision === null ||
                  source.contentRevision === undefined ||
                  currentResources.get(source.documentId) !== source.contentRevision)
              )
                throw new BusinessError(409, 'SOURCE_CHANGED');
            }
            const documentSources = new Set(
              body.sources
                .filter((source) => source.kind === 'document' && source.documentId)
                .map((source) => source.documentId!),
            );
            for (const point of body.points) {
              if (
                point.source === 'document' &&
                (!point.documentId || !documentSources.has(point.documentId))
              )
                throw new BusinessError(
                  400,
                  commonErrorCodes.FIELD_VALIDATION,
                  'Point source is not selected.',
                );
            }

            const sources = body.sources.map((source) =>
              source.kind === 'requirement'
                ? {
                    kind: 'requirement' as const,
                    contentRevision: requirement.testingSourceRevision,
                  }
                : {
                    kind: 'document' as const,
                    documentId: source.documentId ?? null,
                    contentRevision: source.contentRevision ?? null,
                  },
            );
            const hash = basisHash(requirement, sources);
            const snapshot: StoredSnapshot = {
              strategyVersion: testingStrategyVersion,
              title: requirement.title,
              descriptionMd: requirement.descriptionMd,
              acceptanceCriteriaMd: requirement.acceptanceCriteriaMd,
              points: body.points,
              sources: body.sources,
              testingRevision: requirement.testingRevision + 1,
              requirementVersion: requirement.version,
              testingSourceRevision: requirement.testingSourceRevision,
              documentSnapshots,
            };
            const seq = await nextBasisSeq(tx, requirementId);
            const basisId = newId();
            await tx.testBasisSnapshots.create({
              data: {
                id: basisId,
                tenantId,
                projectId,
                requirementId,
                seq,
                parentBasisId: requirement.currentTestBasisId,
                basisHash: hash,
                snapshotJson: { ...snapshot, resolvedCoverageIssues: body.resolvedCoverageIssues },
                coverageIssuesJson: body.coverageIssues,
                origin: 'human',
                actorId: actor.userId,
                requestId: body.requestId ?? null,
              },
            });
            await tx.requirements.update({
              where: { id: requirementId },
              data: {
                currentTestBasisId: basisId,
                testingRevision: { increment: 1 },
              },
            });
            await writeAudit(tx, {
              tenantId,
              actorUserId: actor.userId,
              action: 'test_basis.confirm',
              objectType: 'requirement',
              objectId: requirementId,
              metadata: { basisId, seq, points: body.points.length },
            });
            return {
              basisId,
              seq,
              basisHash: hash,
              testingRevision: requirement.testingRevision + 1,
            };
          },
        ),
      { maxWait: 200, timeout: 8000 },
    );
  }

  /** Loading a stored basis for run freezing; verifies it still belongs to the scope. */
  async loadBasis(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    requirementId: string,
    basisId: string,
  ): Promise<StoredSnapshot & { id: string; basisHash: string }> {
    const row = await tx.testBasisSnapshots.findFirst({
      where: { tenantId, projectId, requirementId, id: basisId },
      select: snapshotSelect,
    });
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    const stored = parseSnapshot(row);
    return { ...stored, id: row.id, basisHash: row.basisHash };
  }
}

export async function nextBasisSeq(
  tx: Prisma.TransactionClient,
  requirementId: string,
): Promise<number> {
  const [row] = await tx.$queryRaw<{ seq: bigint | number }[]>`
    SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM test_basis_snapshots WHERE requirement_id = ${requirementId}`;
  return Number(row?.seq ?? 1);
}
