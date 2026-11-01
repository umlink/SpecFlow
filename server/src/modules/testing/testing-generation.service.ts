import { HttpException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { idempotent } from '../../common/utils/idempotency.js';
import { writeAudit } from '../../common/utils/audit.js';
import { newId } from '../../common/utils/id.js';
import { runHeavyQuery } from '../../common/utils/query-budget.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { AiService } from '../ai/ai.service.js';
import type { AiGenerationStream } from '../ai/ai.service.js';
import { aiRequestStatus, aiRequestStatusValues } from '../ai/ai-request-status.js';
import { AiSettingsService } from '../ai/ai-settings.service.js';
import { RequirementResourcesService } from '../requirements/requirement-resources.service.js';
import { aiStreamResponse } from '../ai/ai-stream-response.js';
import { basisHash, testingStrategyVersion } from './testing-source-revision.js';
import { nextBasisSeq } from './testing-basis.service.js';
import { nextTestCaseCode } from './testing-cases.service.js';
import * as dto from './dto/testing.dto.js';
import * as gen from './dto/testing-generation.dto.js';

type BasisPoint = z.infer<typeof dto.basisPoint>;
type CoverageIssue = z.infer<typeof dto.coverageIssue>;
type CaseRef = { id: string; version: number; state?: string };

const INPUT_LIMIT = 1024 * 1024;
const ACTIVE_CASES_PER_REQUIREMENT = 200;
const snapshotSelect = {
  id: true,
  seq: true,
  basisHash: true,
  snapshotJson: true,
  coverageIssuesJson: true,
  origin: true,
  createdAt: true,
} satisfies Prisma.TestBasisSnapshotsSelect;
type SnapshotRow = Prisma.TestBasisSnapshotsGetPayload<{ select: typeof snapshotSelect }>;

const storedPoints = z.object({
  strategyVersion: z.number(),
  points: z.array(dto.basisPoint),
  sources: dto.basisSources,
  testingRevision: z.number().int().nonnegative().optional(),
});

const requirementSelect = {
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
type RequirementRow = Prisma.RequirementsGetPayload<{ select: typeof requirementSelect }>;

/** Stream protocol: started / completed / error; no partial preview because the
 * payload is a strict JSON document. */
export const generationStreamEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('started'), requestId: z.uuid() }),
  z.object({ type: z.literal('reset') }),
  z.object({ type: z.literal('completed'), result: gen.generationStartResponse }),
  z.object({
    type: z.literal('error'),
    status: z.number().int(),
    code: z.number().int(),
    requestId: z.uuid().nullable(),
  }),
]);

export type GenerationRunResult =
  | { kind: 'up_to_date' }
  | { kind: 'replay'; requestId: string; status: string; errorCode?: string | null }
  | { kind: 'success'; requestId: string; output: z.infer<typeof gen.generationOutput> };

@Injectable()
export class TestingGenerationService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly ai: AiService,
    private readonly settings: AiSettingsService,
    private readonly resources: RequirementResourcesService,
  ) {}

  private async loadContext(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    requirementId: string,
  ) {
    const requirement = await tx.requirements.findFirst({
      where: { tenantId, projectId, id: requirementId },
      select: requirementSelect,
    });
    if (!requirement) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    const [snapshot, cases, clarifications, resources] = await Promise.all([
      requirement.currentTestBasisId
        ? tx.testBasisSnapshots.findFirst({
            where: { tenantId, projectId, requirementId, id: requirement.currentTestBasisId },
            select: snapshotSelect,
          })
        : Promise.resolve(null),
      tx.testCases.findMany({
        where: { tenantId, projectId, requirementId },
        select: {
          id: true,
          code: true,
          title: true,
          state: true,
          priority: true,
          method: true,
          stepsJson: true,
          sourceRefsJson: true,
          reviewedBasisId: true,
          version: true,
          clarityRevision: true,
          updatedAt: true,
        },
        orderBy: { code: 'asc' },
      }),
      tx.testCaseClarifications.findMany({
        where: { tenantId, projectId, requirementId, state: 'open' },
        select: { id: true, caseId: true, issueType: true, questionMd: true },
        orderBy: { createdAt: 'desc' },
      }),
      tx.requirementResources.findMany({
        where: { tenantId, projectId, requirementId, category: 'prd', nodeType: 'file' },
        select: { id: true, contentRevision: true },
      }),
    ]);
    return { requirement, snapshot, cases, clarifications, resources };
  }

  private static currentHash(
    requirement: RequirementRow,
    snapshot: SnapshotRow | null,
    resources: { id: string; contentRevision: number }[] = [],
  ): { hash: string; sources: unknown } {
    const stored = snapshot
      ? storedPoints.parse(snapshot.snapshotJson)
      : {
          strategyVersion: testingStrategyVersion,
          points: [] as BasisPoint[],
          sources: [{ kind: 'requirement' as const }],
        };
    const resourceRevisions = new Map(
      resources.map((resource) => [resource.id, resource.contentRevision]),
    );
    const sources = stored.sources.map((source) =>
      source.kind === 'requirement'
        ? { kind: 'requirement', contentRevision: requirement.testingSourceRevision }
        : {
            kind: 'document',
            documentId: source.documentId ?? null,
            contentRevision:
              source.documentId && resourceRevisions.has(source.documentId)
                ? resourceRevisions.get(source.documentId)
                : null,
          },
    );
    return { hash: basisHash(requirement, sources), sources };
  }

  /** Non-streaming entry: the same idempotency key replays the same request. */
  async generate(
    actor: Actor,
    tenantId: string,
    projectId: string,
    requirementId: string,
    body: z.infer<typeof gen.generationStart>,
    key: string,
  ) {
    const result = await this.run(actor, tenantId, projectId, requirementId, body, key);
    if (result.kind === 'up_to_date') {
      return { requestId: null, status: 'up_to_date' as const };
    }
    if (result.kind === 'replay') {
      if (result.status === aiRequestStatusValues.processing) {
        return { requestId: result.requestId, status: aiRequestStatusValues.processing };
      }
      const code =
        result.status === aiRequestStatusValues.success
          ? 'TEMPORARY_RESULT_UNAVAILABLE'
          : (result.errorCode ?? 'AI_REQUEST_INVALIDATED');
      throw new HttpException(
        { code, aiRequestId: result.requestId, detail: 'Use a new generation request.' },
        409,
      );
    }
    return { requestId: result.requestId, status: aiRequestStatusValues.success, ...result.output };
  }

  /** SSE entry: same lifecycle as breakdown streaming. */
  stream(
    actor: Actor,
    tenantId: string,
    projectId: string,
    requirementId: string,
    body: z.infer<typeof gen.generationStart>,
    key: string,
  ) {
    return aiStreamResponse(
      generationStreamEvent,
      (stream) =>
        this.run(actor, tenantId, projectId, requirementId, body, key, stream).then((result) => {
          if (result.kind === 'up_to_date')
            return { requestId: null, status: 'up_to_date' as const };
          if (result.kind === 'replay') {
            if (result.status === aiRequestStatusValues.processing) {
              return { requestId: result.requestId, status: aiRequestStatusValues.processing };
            }
            const code =
              result.status === aiRequestStatusValues.success
                ? 'TEMPORARY_RESULT_UNAVAILABLE'
                : (result.errorCode ?? 'AI_REQUEST_INVALIDATED');
            throw new HttpException({ code, aiRequestId: result.requestId }, 409);
          }
          return {
            requestId: result.requestId,
            status: aiRequestStatusValues.success,
            ...result.output,
          };
        }),
      () => null,
    );
  }

  private async run(
    actor: Actor,
    tenantId: string,
    projectId: string,
    requirementId: string,
    body: z.infer<typeof gen.generationStart>,
    key: string,
    stream?: AiGenerationStream,
  ): Promise<GenerationRunResult> {
    const facts = await runHeavyQuery(tenantId, () =>
      this.db.$transaction(async (tx) => {
        await this.access.project(actor, tenantId, projectId, { tx });
        return this.loadContext(tx, tenantId, projectId, requirementId);
      }),
    );
    const { requirement, snapshot } = facts;
    if (requirement.status === 'cancelled') {
      throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT, 'Requirement is cancelled.');
    }
    if (
      requirement.version !== body.sourceVersion ||
      requirement.testingRevision !== body.testingRevision
    ) {
      throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
    }
    if ((requirement.currentTestBasisId ?? null) !== body.expectedBasisId) {
      throw new BusinessError(409, 'SOURCE_CHANGED');
    }
    const { hash } = TestingGenerationService.currentHash(requirement, snapshot, facts.resources);
    const activeCases = facts.cases.filter((c) => c.state === 'active');
    const openClarifications = facts.clarifications;
    const coverageIssues = z
      .array(dto.coverageIssue)
      .parse(snapshot?.coverageIssuesJson ?? []) satisfies CoverageIssue[];
    const snapshotTestingRevision = snapshot
      ? storedPoints.parse(snapshot.snapshotJson).testingRevision
      : undefined;
    // Same content, same case set, no open questions: nothing worth a model call.
    if (
      !body.force &&
      snapshot &&
      snapshotTestingRevision === body.testingRevision &&
      activeCases.every((item) => item.reviewedBasisId === snapshot.id) &&
      hash === snapshot.basisHash &&
      openClarifications.length === 0 &&
      coverageIssues.length === 0
    ) {
      return { kind: 'up_to_date' };
    }

    const requirementText = [
      `# ${requirement.title}`,
      requirement.descriptionMd ?? '',
      requirement.acceptanceCriteriaMd ? `## 验收标准\n${requirement.acceptanceCriteriaMd}` : '',
    ].join('\n');
    const baselineText = snapshot
      ? JSON.stringify({
          basisId: snapshot.id,
          seq: snapshot.seq,
          origin: snapshot.origin,
          points: storedPoints.parse(snapshot.snapshotJson).points,
        })
      : '首次分析：尚无已确认基线。';
    const caseText = JSON.stringify(
      facts.cases.map((c) => ({
        id: c.id,
        code: c.code,
        title: c.title,
        state: c.state,
        priority: c.priority,
        method: c.method,
        steps: c.stepsJson,
        sourceRefs: c.sourceRefsJson,
        reviewedBasisId: c.reviewedBasisId,
        version: c.version,
      })),
    );
    const gaps = JSON.stringify({
      coverageIssues,
      unmappedCases: activeCases.filter((c) => !c.reviewedBasisId).map((c) => c.id),
    });
    const clarificationText = openClarifications.length
      ? JSON.stringify(openClarifications)
      : '无未澄清标注。';
    const storedSources: z.infer<typeof dto.basisSources> = snapshot
      ? storedPoints.parse(snapshot.snapshotJson).sources
      : [{ kind: 'requirement' as const }];
    const documentSources = storedSources.filter((source) => source.kind === 'document');
    const signal = stream?.signal ?? new AbortController().signal;
    const documents = documentSources.length
      ? await Promise.all(
          documentSources.map(async (source) => {
            if (
              !source.documentId ||
              source.contentRevision === null ||
              source.contentRevision === undefined
            )
              throw new BusinessError(409, 'SOURCE_CHANGED');
            const document = await this.resources.text(
              actor,
              { tenantId, projectId, requirementId },
              source.documentId,
              'prd',
              signal,
            );
            if (document.contentRevision !== source.contentRevision)
              throw new BusinessError(409, 'SOURCE_CHANGED');
            return {
              resourceId: document.resourceId,
              contentRevision: document.contentRevision,
              sha256: document.sha256,
              markdown: document.markdown,
            };
          }),
        )
      : [];
    const documentsText = documents.length
      ? JSON.stringify(documents)
      : '[未选择PRD资料：仅依据需求正文与验收标准]';
    const variables = {
      requirement: requirementText,
      baseline: baselineText,
      documents: documentsText,
      existing_cases: caseText,
      coverage_gaps: gaps,
      clarifications: clarificationText,
    };
    if (
      Buffer.byteLength(
        requirementText + baselineText + documentsText + caseText + gaps + clarificationText,
        'utf8',
      ) > INPUT_LIMIT
    ) {
      throw new BusinessError(
        400,
        'AI_INPUT_TOO_LARGE',
        'Input exceeds 1MiB; narrow the selection.',
      );
    }

    const points: BasisPoint[] = snapshot ? storedPoints.parse(snapshot.snapshotJson).points : [];
    const outputSchema = gen.generationOutput.superRefine((candidate, ctx) => {
      try {
        this.assertOutputReferences(
          candidate,
          facts.cases.map((c) => ({ id: c.id, version: c.version, state: c.state })),
          points,
          storedSources,
        );
      } catch {
        ctx.addIssue({ code: 'custom', message: 'Invalid proposal references' });
      }
    });
    const result = await this.ai.generate(actor, tenantId, {
      feature: 'test_case_generation',
      projectId,
      key,
      stream,
      params: {
        sourceRequirementId: requirementId,
        sourceVersion: body.sourceVersion,
        baselineId: requirement.currentTestBasisId,
        testingRevision: body.testingRevision,
        basisHash: hash,
        sourceSnapshot: {
          points,
          openClarifications: openClarifications.length,
          activeCases: activeCases.length,
        },
      },
      sourceRequirementId: requirementId,
      sourceVersion: body.sourceVersion,
      variables,
      outputSchema,
      outputInstructions:
        '返回JSON {"analysisComplete":boolean,"basisPoints":[{"pointId":"...","kind":"acceptance|scenario|constraint","source":"requirement|document","documentId":string|null,"quote":"..."}],"sourceRefs":[{"kind":"basis_point|document","id":"...","ref":"..."}],"coverage":[{"pointId":string|null,"caseIds":["用例ID"],"status":"covered|partial|uncovered|uncertain","reason":"..."}],"questions":["..."],"proposals":[{"proposalId":"...","operation":"add|update|retire|reuse","targetCaseId":"用例ID或null","expectedCaseVersion":int|null,"sourceRefs":[...],"reason":"...","caseDraft":{"title":...,"priority":"P0-P3","method":"api|browser|script|manual","steps":[{"action":"...","expected":"可判定预期"}],"sourceRefs":[...]}}]}。basisPoints仅引用已选需求/PRD来源；仅引用服务端提供的用例ID和资料ID；最多30条建议；未分析完整时 analysisComplete=false。',
      validateSource: async (tx) => {
        const current = await this.loadContext(tx, tenantId, projectId, requirementId);
        const { hash: currentHash } = TestingGenerationService.currentHash(
          current.requirement,
          current.snapshot,
          current.resources,
        );
        if (current.requirement.version !== body.sourceVersion) {
          throw new BusinessError(409, 'SOURCE_CHANGED');
        }
        if (current.requirement.testingRevision !== body.testingRevision)
          throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
        if ((current.requirement.currentTestBasisId ?? null) !== body.expectedBasisId) {
          throw new BusinessError(409, 'SOURCE_CHANGED');
        }
        if (currentHash !== hash) throw new BusinessError(409, 'SOURCE_CHANGED');
      },
      // Persist proposals so confirmation can validate selected IDs and edited drafts.
      commit: async (tx, output, context) => {
        await tx.aiRequests.update({
          where: { id: context.requestId },
          data: { responseJson: output },
        });
      },
    });
    if (!result.replayed) {
      return {
        kind: 'success',
        requestId: result.requestId,
        output: result.result,
      };
    }
    return {
      kind: 'replay',
      requestId: result.requestId,
      status: result.status,
      errorCode: result.errorCode,
    };
  }

  /** Proposals may only reference server-provided cases and basis points. */
  private assertDocumentSources(
    sources: z.infer<typeof dto.basisSources>,
    resources: { id: string; contentRevision: number }[],
  ) {
    const current = new Map(resources.map((resource) => [resource.id, resource.contentRevision]));
    for (const source of sources) {
      if (source.kind !== 'document') continue;
      if (
        !source.documentId ||
        source.contentRevision === null ||
        source.contentRevision === undefined ||
        current.get(source.documentId) !== source.contentRevision
      )
        throw new BusinessError(409, 'SOURCE_CHANGED');
    }
  }

  private assertSourceRefs(
    refs: z.infer<typeof dto.caseSourceRefs>,
    pointIds: Set<string>,
    sourceIds: Set<string>,
  ) {
    for (const ref of refs) {
      if (ref.kind === 'basis_point' && !pointIds.has(ref.id))
        throw new BusinessError(400, 'AI_OUTPUT_INVALID', 'Unknown basis point reference.');
      if (ref.kind === 'document' && !sourceIds.has(ref.id))
        throw new BusinessError(400, 'AI_OUTPUT_INVALID', 'Unknown document reference.');
    }
  }

  private assertOutputReferences(
    output: z.infer<typeof gen.generationOutput>,
    cases: CaseRef[],
    points: BasisPoint[],
    sources: z.infer<typeof dto.basisSources>,
  ) {
    const caseIds = new Set(cases.map((item) => item.id));
    const pointIds = new Set([
      ...points.map((point) => point.pointId),
      ...output.basisPoints.map((point) => point.pointId),
    ]);
    const sourceIds = new Set(
      sources
        .filter((source) => source.kind === 'document' && source.documentId)
        .map((source) => source.documentId!),
    );
    this.assertSourceRefs(output.sourceRefs, pointIds, sourceIds);
    for (const point of output.basisPoints) {
      if (point.source === 'document' && (!point.documentId || !sourceIds.has(point.documentId)))
        throw new BusinessError(400, 'AI_OUTPUT_INVALID', 'Unknown basis point document source.');
    }
    for (const coverage of output.coverage) {
      if (coverage.pointId !== null && !pointIds.has(coverage.pointId))
        throw new BusinessError(400, 'AI_OUTPUT_INVALID', 'Unknown coverage point.');
      if (coverage.caseIds.some((caseId) => !caseIds.has(caseId)))
        throw new BusinessError(400, 'AI_OUTPUT_INVALID', 'Unknown coverage case.');
    }
    for (const proposal of output.proposals) {
      this.assertSourceRefs(proposal.sourceRefs, pointIds, sourceIds);
      if (proposal.caseDraft)
        this.assertSourceRefs(proposal.caseDraft.sourceRefs, pointIds, sourceIds);
    }
    this.assertProposalReferences(output, cases, points, sourceIds);
  }

  private assertProposalReferences(
    output: z.infer<typeof gen.generationOutput>,
    cases: CaseRef[],
    points: BasisPoint[],
    sourceIds?: Set<string>,
  ) {
    const caseVersions = new Map(cases.map((c) => [c.id, c.version]));
    const caseStates = new Map(cases.map((c) => [c.id, c.state]));
    const pointIds = new Set([
      ...points.map((p) => p.pointId),
      ...output.basisPoints.map((p) => p.pointId),
    ]);
    for (const proposal of output.proposals) {
      if (proposal.operation !== 'add') {
        if (!proposal.targetCaseId || !caseVersions.has(proposal.targetCaseId)) {
          throw new BusinessError(400, 'AI_OUTPUT_INVALID', 'Unknown target case.');
        }
        if (caseVersions.get(proposal.targetCaseId) !== proposal.expectedCaseVersion) {
          throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
        }
        if (proposal.operation !== 'retire' && caseStates.get(proposal.targetCaseId) === 'retired')
          throw new BusinessError(
            409,
            commonErrorCodes.STATE_CONFLICT,
            'Retired cases require explicit restore.',
          );
      }
      for (const ref of [...proposal.sourceRefs, ...(proposal.caseDraft?.sourceRefs ?? [])]) {
        if (ref.kind === 'basis_point' && !pointIds.has(ref.id)) {
          throw new BusinessError(400, 'AI_OUTPUT_INVALID', 'Unknown basis point reference.');
        }
        if (ref.kind === 'document' && sourceIds && !sourceIds.has(ref.id)) {
          throw new BusinessError(400, 'AI_OUTPUT_INVALID', 'Unknown document reference.');
        }
      }
    }
  }

  /** Atomic confirmation: versions, baseline, permissions, idempotency, applied
   * selections, new snapshot and audit in one transaction. */
  async confirm(
    actor: Actor,
    tenantId: string,
    projectId: string,
    requirementId: string,
    body: z.infer<typeof gen.generationConfirm>,
    key: string,
  ) {
    return this.settings.transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, {
        tx,
        write: true,
        exclusiveProject: true,
      });
      const settings = await this.settings.lockSettings(tx, tenantId);
      if (!settings.aiEnabled) throw new BusinessError(409, 'AI_DISABLED');
      return idempotent(
        tx,
        {
          tenantId,
          userId: actor.userId,
          scope: 'testing.generation.confirm',
          key,
          method: 'POST',
          path: `/tenants/${tenantId}/projects/${projectId}/requirements/${requirementId}/test-case-generations/${body.requestId}/confirm`,
          body,
          validateReplay: async () => {
            if (
              !(await tx.requirements.findFirst({
                where: { tenantId, projectId, id: requirementId },
                select: { id: true },
              }))
            )
              throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          },
        },
        gen.generationConfirmResponse,
        async () => {
          await tx.$queryRaw`SELECT id FROM requirements WHERE id = ${requirementId} AND tenant_id = ${tenantId} FOR UPDATE`;
          const requirement = await tx.requirements.findFirst({
            where: { tenantId, projectId, id: requirementId },
            select: requirementSelect,
          });
          if (!requirement) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          if (requirement.status === 'cancelled')
            throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
          if (requirement.testingRevision !== body.testingRevision) {
            throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
          }
          if ((requirement.currentTestBasisId ?? null) !== body.expectedBasisId) {
            throw new BusinessError(409, 'SOURCE_CHANGED');
          }
          const request = await tx.aiRequests.findFirst({
            where: {
              id: body.requestId,
              tenantId,
              projectId,
              userId: actor.userId,
              feature: 'test_case_generation',
              sourceRequirementId: requirementId,
            },
          });
          if (!request) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          if (request.confirmedAt) throw new BusinessError(409, 'ALREADY_CONFIRMED');
          if (request.status !== 'success') {
            throw new BusinessError(409, 'AI_REQUEST_INVALIDATED');
          }
          const requestSource = z
            .object({
              baselineId: z.uuid().nullable(),
              testingRevision: z.number().int().nonnegative(),
              basisHash: z.string().length(64),
            })
            .safeParse(request.requestParamsJson);
          if (!requestSource.success) throw new BusinessError(409, 'AI_REQUEST_INVALIDATED');
          if (requestSource.data.testingRevision !== requirement.testingRevision)
            throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
          if (requestSource.data.baselineId !== requirement.currentTestBasisId)
            throw new BusinessError(409, 'SOURCE_CHANGED');
          const output = gen.generationOutput.safeParse(request.responseJson ?? undefined);
          if (!output.success) throw new BusinessError(409, 'AI_REQUEST_INVALIDATED');
          const selected = new Set(body.selections.map((s) => s.proposalId));
          const proposals = output.data.proposals.filter((p) => selected.has(p.proposalId));
          if (body.selections.length !== proposals.length) {
            throw new BusinessError(400, 'AI_OUTPUT_INVALID', 'Unknown proposal selected.');
          }
          const cases = await tx.testCases.findMany({
            where: { tenantId, projectId, requirementId },
            select: { id: true, version: true, state: true },
          });
          const snapshotRow = requirement.currentTestBasisId
            ? await tx.testBasisSnapshots.findFirst({
                where: { id: requirement.currentTestBasisId },
                select: snapshotSelect,
              })
            : null;
          const points: BasisPoint[] = snapshotRow
            ? storedPoints.parse(snapshotRow.snapshotJson).points
            : [];
          const snapshotSources = snapshotRow
            ? storedPoints.parse(snapshotRow.snapshotJson).sources
            : [{ kind: 'requirement' as const }];
          const resources = await tx.requirementResources.findMany({
            where: { tenantId, projectId, requirementId, category: 'prd', nodeType: 'file' },
            select: { id: true, contentRevision: true },
          });
          this.assertDocumentSources(snapshotSources, resources);
          const { hash } = TestingGenerationService.currentHash(
            requirement,
            snapshotRow,
            resources,
          );
          if (requestSource.data.basisHash !== hash) throw new BusinessError(409, 'SOURCE_CHANGED');
          this.assertOutputReferences(output.data, cases, points, snapshotSources);
          const sourceIds = new Set(
            snapshotSources
              .filter((source) => source.kind === 'document' && source.documentId)
              .map((source) => source.documentId!),
          );
          const selectedPoints = body.points.length
            ? body.points
            : output.data.basisPoints.length
              ? output.data.basisPoints
              : points;
          const pointIds = new Set(selectedPoints.map((point) => point.pointId));

          const added: string[] = [];
          const updated: string[] = [];
          const retired: string[] = [];
          const reused: string[] = [];
          const basisSeq = await nextBasisSeq(tx, requirementId);
          const basisId = newId();
          const now = new Date();
          const applySelections = async () => {
            for (const selection of body.selections) {
              const proposal = proposals.find((p) => p.proposalId === selection.proposalId);
              if (!proposal) continue;
              const draft = selection.caseDraft ?? proposal.caseDraft;
              if (draft)
                this.assertSourceRefs(
                  !selection.caseDraft && proposal.sourceRefs.length
                    ? proposal.sourceRefs
                    : draft.sourceRefs,
                  pointIds,
                  sourceIds,
                );
              if ((proposal.operation === 'add' || proposal.operation === 'update') && !draft) {
                throw new BusinessError(400, 'AI_OUTPUT_INVALID', 'Missing case draft.');
              }
              if (proposal.operation === 'add') {
                if (!draft) {
                  throw new BusinessError(400, 'AI_OUTPUT_INVALID', 'Missing case draft.');
                }
                const activeCount = await tx.testCases.count({
                  where: { tenantId, projectId, requirementId, state: 'active' },
                });
                if (activeCount >= ACTIVE_CASES_PER_REQUIREMENT) {
                  throw new BusinessError(409, 'TEST_CASE_LIMIT_EXCEEDED');
                }
                const code = await nextTestCaseCode(tx, tenantId, projectId);
                const row = await tx.testCases.create({
                  data: {
                    id: newId(),
                    tenantId,
                    projectId,
                    requirementId,
                    code,
                    title: draft.title,
                    objectiveMd: draft.objectiveMd,
                    priority: draft.priority,
                    method: draft.method,
                    preconditionMd: draft.preconditionMd,
                    testDataMd: draft.testDataMd,
                    stepsJson: dto.normalizeTestCaseSteps(draft.steps),
                    sourceRefsJson:
                      !selection.caseDraft && proposal.sourceRefs.length
                        ? proposal.sourceRefs
                        : draft.sourceRefs,
                    applicabilityMd: draft.applicabilityMd,
                    state: 'active',
                    originBasisId: requirement.currentTestBasisId,
                    reviewedBasisId: basisId,
                    createdBy: actor.userId,
                    updatedBy: actor.userId,
                  },
                  select: { id: true },
                });
                added.push(row.id);
              } else if (proposal.operation === 'update') {
                if (
                  !draft ||
                  !proposal.targetCaseId ||
                  proposal.expectedCaseVersion === null ||
                  proposal.expectedCaseVersion === undefined
                ) {
                  throw new BusinessError(400, 'AI_OUTPUT_INVALID');
                }
                const changed = await tx.testCases.updateMany({
                  where: {
                    id: proposal.targetCaseId,
                    tenantId,
                    projectId,
                    requirementId,
                    version: proposal.expectedCaseVersion,
                  },
                  data: {
                    title: draft.title,
                    objectiveMd: draft.objectiveMd,
                    priority: draft.priority,
                    method: draft.method,
                    preconditionMd: draft.preconditionMd,
                    testDataMd: draft.testDataMd,
                    stepsJson: dto.normalizeTestCaseSteps(draft.steps),
                    sourceRefsJson:
                      !selection.caseDraft && proposal.sourceRefs.length
                        ? proposal.sourceRefs
                        : draft.sourceRefs,
                    applicabilityMd: draft.applicabilityMd,
                    reviewedBasisId: basisId,
                    state: 'active',
                    version: { increment: 1 },
                    clarityRevision: { increment: 1 },
                    updatedBy: actor.userId,
                  },
                });
                if (changed.count !== 1) {
                  throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
                }
                updated.push(proposal.targetCaseId);
              } else if (proposal.operation === 'retire') {
                if (
                  !proposal.targetCaseId ||
                  proposal.expectedCaseVersion === null ||
                  proposal.expectedCaseVersion === undefined
                ) {
                  throw new BusinessError(400, 'AI_OUTPUT_INVALID');
                }
                const changed = await tx.testCases.updateMany({
                  where: {
                    id: proposal.targetCaseId,
                    tenantId,
                    projectId,
                    requirementId,
                    version: proposal.expectedCaseVersion,
                  },
                  data: { state: 'retired', version: { increment: 1 }, updatedBy: actor.userId },
                });
                if (changed.count !== 1) {
                  throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
                }
                retired.push(proposal.targetCaseId);
              } else {
                if (
                  !proposal.targetCaseId ||
                  proposal.expectedCaseVersion === null ||
                  proposal.expectedCaseVersion === undefined
                ) {
                  throw new BusinessError(400, 'AI_OUTPUT_INVALID');
                }
                const changed = await tx.testCases.updateMany({
                  where: {
                    id: proposal.targetCaseId,
                    tenantId,
                    projectId,
                    requirementId,
                    version: proposal.expectedCaseVersion,
                  },
                  data: { reviewedBasisId: basisId, updatedBy: actor.userId },
                });
                if (changed.count !== 1) {
                  throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
                }
                reused.push(proposal.targetCaseId);
              }
            }
          };

          const coverageIssues: CoverageIssue[] = [
            ...z.array(dto.coverageIssue).parse(snapshotRow?.coverageIssuesJson ?? []),
            ...(!output.data.analysisComplete
              ? [
                  {
                    pointId: null,
                    kind: 'unassessed_source' as const,
                    reason: '本次AI未完成全部来源评估，请继续分析或人工复核。',
                  },
                ]
              : []),
            ...output.data.coverage
              .filter((c) => c.status !== 'covered')
              .map((c) => ({
                pointId: c.pointId,
                kind:
                  c.status === 'uncertain'
                    ? ('unconfirmed_point' as const)
                    : ('uncovered_point' as const),
                reason: c.reason,
              })),
            ...output.data.proposals
              .filter((proposal) => !selected.has(proposal.proposalId))
              .map((proposal) => ({
                pointId: proposal.sourceRefs.find((ref) => ref.kind === 'basis_point')?.id ?? null,
                kind: 'unconfirmed_point' as const,
                reason: `未采纳建议 ${proposal.proposalId}：${proposal.reason}`.slice(0, 2000),
              })),
          ];
          for (const point of selectedPoints) {
            if (
              point.source === 'document' &&
              (!point.documentId || !sourceIds.has(point.documentId))
            )
              throw new BusinessError(
                400,
                'AI_OUTPUT_INVALID',
                'Unknown point document reference.',
              );
          }
          await tx.testBasisSnapshots.create({
            data: {
              id: basisId,
              tenantId,
              projectId,
              requirementId,
              seq: basisSeq,
              parentBasisId: requirement.currentTestBasisId,
              basisHash: hash,
              snapshotJson: {
                strategyVersion: testingStrategyVersion,
                points: selectedPoints,
                sources: snapshotSources,
                testingRevision: requirement.testingRevision + 1,
                requirementVersion: requirement.version,
                testingSourceRevision: requirement.testingSourceRevision,
                title: requirement.title,
                descriptionMd: requirement.descriptionMd,
                acceptanceCriteriaMd: requirement.acceptanceCriteriaMd,
                documentSnapshots:
                  snapshotRow &&
                  typeof snapshotRow.snapshotJson === 'object' &&
                  snapshotRow.snapshotJson !== null &&
                  'documentSnapshots' in snapshotRow.snapshotJson
                    ? ((snapshotRow.snapshotJson as { documentSnapshots?: unknown })
                        .documentSnapshots ?? [])
                    : [],
                resolvedCoverageIssues: body.resolvedCoverageIssues,
              },
              coverageIssuesJson: coverageIssues.filter(
                (issue) =>
                  !body.resolvedCoverageIssues.some(
                    (resolved) =>
                      resolved.pointId === issue.pointId && resolved.kind === issue.kind,
                  ),
              ),
              origin: 'ai',
              actorId: actor.userId,
              requestId: request.id,
            },
          });
          // MySQL checks reviewedBasisId immediately; create its snapshot before
          // applying case changes. The whole confirmation remains one transaction.
          await applySelections();
          await tx.requirements.update({
            where: { id: requirementId },
            data: { currentTestBasisId: basisId, testingRevision: { increment: 1 } },
          });
          const changed = await tx.aiRequests.updateMany({
            where: {
              id: request.id,
              status: aiRequestStatusValues.success,
              confirmedAt: null,
            },
            data: { confirmedAt: now },
          });
          if (changed.count !== 1) throw new BusinessError(409, 'ALREADY_CONFIRMED');
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'ai.test_case_generation.confirm',
            objectType: 'ai_request',
            objectId: request.id,
            metadata: {
              basisId,
              added: added.length,
              updated: updated.length,
              retired: retired.length,
              reused: reused.length,
            },
          });
          return {
            requestId: request.id,
            basisId,
            testingRevision: requirement.testingRevision + 1,
            addedCaseIds: added,
            updatedCaseIds: updated,
            retiredCaseIds: retired,
            reusedCaseIds: reused,
          };
        },
      );
    });
  }

  /** Replay of a finished request owned by the caller. */
  async request(
    actor: Actor,
    tenantId: string,
    projectId: string,
    requirementId: string,
    requestId: string,
  ) {
    return this.settings.transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const row = await tx.aiRequests.findFirst({
        where: {
          id: requestId,
          tenantId,
          projectId,
          userId: actor.userId,
          feature: 'test_case_generation',
          sourceRequirementId: requirementId,
        },
      });
      if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      const output =
        row.status === aiRequestStatusValues.success
          ? gen.generationOutput.safeParse(row.responseJson ?? undefined)
          : null;
      return {
        requestId: row.id,
        status: aiRequestStatus.parse(row.status),
        errorCode: row.errorCode ?? null,
        confirmedAt: row.confirmedAt?.toISOString() ?? null,
        ...(output?.success ? { output: output.data } : {}),
      };
    });
  }
}
