import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { idempotent } from '../../common/utils/idempotency.js';
import { newId } from '../../common/utils/id.js';
import { writeAudit } from '../../common/utils/audit.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AiService } from '../ai/ai.service.js';
import { aiRequestStatus, aiRequestStatusValues } from '../ai/ai-request-status.js';
import { AiSettingsService } from '../ai/ai-settings.service.js';
import { templateVariables } from '../ai/templates.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { qualifiedAssignee } from '../work-items/work-item-policy.js';
import { nextTestCaseCode } from './testing-cases.service.js';
import {
  TestingAiContextService,
  testingAiCaptureSchema,
  type TestingAiCapture,
} from './testing-ai-context.service.js';
import { validateCaseModule } from './testing-module.js';
import * as dto from './dto/testing.dto.js';
import * as gen from './dto/testing-generation.dto.js';

const activeCasesPerRequirement = 200;
const testingFeatures = [
  'test_case_generation',
  'test_case_impact_analysis',
  'test_case_increment_generation',
] as const;

export function outputInstructions(schema: z.ZodType, rules: string) {
  return [
    '只返回一个完整 JSON 对象，不要 Markdown 代码围栏、说明文字或推理过程。',
    rules,
    '优先输出简洁且完整的结果；不要用长篇重复文字耗尽输出预算。beforeCase 与 targetCaseTitle 由服务端填充，不要输出。',
    '建议的 sourceRefs 使用 name/location；caseDraft.sourceRefs 使用 ref，二者字段不可混用。',
    '所有 sourceRefs.id 必须逐字复制合法来源映射中的 id，不得从资料正文或 HTML 属性中提取 ID，也不得改写 UUID。',
    `输出 JSON Schema：${JSON.stringify(z.toJSONSchema(schema, { io: 'input', reused: 'ref' }))}`,
  ].join('\n');
}

const requestParams = z.object({
  phase: z.enum(['initial', 'impact_analysis', 'incremental']),
  sourceSnapshot: z.object({
    sourceSnapshotId: z.string().nullable(),
    contentChangeRevision: z.number().int().nonnegative(),
    capture: testingAiCaptureSchema,
  }),
  analysisRequestId: z.string().uuid().optional(),
});

@Injectable()
export class TestingGenerationService {
  constructor(
    private readonly db: PrismaService,
    private readonly ai: AiService,
    private readonly settings: AiSettingsService,
    private readonly context: TestingAiContextService,
    private readonly access: AccessService,
  ) {}

  private variables(
    feature:
      'test_case_generation' | 'test_case_impact_analysis' | 'test_case_increment_generation',
    context: TestingAiCapture,
    extra: Record<string, string> = {},
  ) {
    const values = {
      project: JSON.stringify({
        name: context.project.name,
        description: context.project.description,
      }),
      requirement: JSON.stringify({
        id: context.requirement.id,
        title: context.requirement.title,
        descriptionMd: context.requirement.descriptionMd,
        acceptanceCriteriaMd: context.requirement.acceptanceCriteriaMd,
        changeSummary: context.changeSummary,
        sourceWarnings: context.warnings,
        allowedSources: [
          { kind: 'requirement', id: context.requirement.id, name: context.requirement.title },
          ...context.documents.map(({ id, kind, name }) => ({ id, kind, name })),
          ...context.historicalDocuments.map(({ id, kind, name }) => ({ id, kind, name })),
        ],
      }),
      documents: JSON.stringify(context.documents),
      business_modules: JSON.stringify(context.modules),
      existing_cases: JSON.stringify(context.cases),
      historical_documents: JSON.stringify({
        requirement: context.historicalRequirement,
        documents: context.historicalDocuments,
      }),
      impact_analysis: JSON.stringify(null),
      ...extra,
    };
    return Object.fromEntries(
      templateVariables[feature].map((name) => [name, values[name as keyof typeof values]]),
    );
  }

  private params(context: TestingAiCapture, phase: z.infer<typeof requestParams>['phase']) {
    return {
      phase,
      sourceSnapshot: {
        sourceSnapshotId: context.sourceSnapshotId,
        contentChangeRevision: context.contentChangeRevision,
        capture: context,
      },
    };
  }

  private assertSources(context: TestingAiCapture, refs: z.infer<typeof gen.sourceReference>[]) {
    const sources = new Map<string, 'requirement' | 'prd' | 'prototype'>([
      [context.requirement.id, 'requirement'],
      ...context.documents.map((item) => [item.id, item.kind] as const),
      ...context.historicalDocuments.map((item) => [item.id, item.kind] as const),
    ]);
    for (const ref of refs) {
      if (sources.get(ref.id) !== ref.kind)
        throw new BusinessError(502, 'AI_OUTPUT_INVALID', 'Unknown source reference.');
    }
  }

  private assertOutput(
    context: TestingAiCapture,
    output: z.infer<typeof gen.generationOutput>,
    phase: 'initial' | 'incremental',
  ) {
    const modules = new Set(context.modules.map((item) => item.id));
    const cases = new Map(context.cases.map((item) => [item.id, item]));
    for (const proposal of output.proposals) {
      if (
        proposal.operation !== 'retire' &&
        (!proposal.businessModuleId || !modules.has(proposal.businessModuleId))
      )
        throw new BusinessError(502, 'AI_OUTPUT_INVALID', 'Unknown business module.');
      if (phase === 'initial' && proposal.operation !== 'add')
        throw new BusinessError(502, 'AI_OUTPUT_INVALID', 'Initial generation may only add cases.');
      if (proposal.operation === 'add') {
        if (proposal.targetCaseId) throw new BusinessError(502, 'AI_OUTPUT_INVALID');
      } else if (
        !proposal.targetCaseId ||
        !cases.has(proposal.targetCaseId) ||
        (proposal.operation === 'update' && cases.get(proposal.targetCaseId)?.state !== 'active')
      ) {
        throw new BusinessError(502, 'AI_OUTPUT_INVALID', 'Unknown target test case.');
      }
      this.assertSources(context, proposal.sourceRefs);
      if (proposal.caseDraft) {
        if (proposal.caseDraft.businessModuleId !== proposal.businessModuleId)
          throw new BusinessError(502, 'AI_OUTPUT_INVALID', 'Draft module mismatch.');
        this.assertDraft(context, proposal.caseDraft);
      }
    }
  }

  private assertImpact(
    context: TestingAiCapture,
    output: z.infer<typeof gen.impactAnalysisOutput>,
  ) {
    const modules = new Set(context.modules.map((item) => item.id));
    const cases = new Set(context.cases.map((item) => item.id));
    for (const source of output.changedSources) this.assertSources(context, [source]);
    for (const impact of output.moduleImpacts) {
      if (!modules.has(impact.businessModuleId)) throw new BusinessError(502, 'AI_OUTPUT_INVALID');
      this.assertSources(context, impact.sourceRefs);
    }
    for (const issue of output.caseIssues) {
      if (!cases.has(issue.targetCaseId)) throw new BusinessError(502, 'AI_OUTPUT_INVALID');
      this.assertSources(context, issue.sourceRefs);
    }
  }

  private assertDraft(context: TestingAiCapture, draft: z.infer<typeof gen.caseDraft>) {
    if (!context.modules.some((module) => module.id === draft.businessModuleId))
      throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION, 'Invalid business module.');
    const validSources = new Map<string, string>([
      [context.requirement.id, 'requirement'],
      ...context.documents.map((source) => [source.id, source.kind] as const),
      ...context.historicalDocuments.map((source) => [source.id, source.kind] as const),
    ]);
    for (const ref of draft.sourceRefs) {
      if (validSources.get(ref.id) !== ref.kind)
        throw new BusinessError(
          400,
          commonErrorCodes.FIELD_VALIDATION,
          'Invalid source reference.',
        );
    }
  }

  /**
   * The model must not define the before image. It is derived from the immutable
   * capture so proposal review remains stable after the live test case changes.
   */
  private normalizeOutput(context: TestingAiCapture, output: z.infer<typeof gen.generationOutput>) {
    const cases = new Map(context.cases.map((item) => [item.id, item]));
    return {
      ...output,
      proposals: output.proposals.map((proposal) => {
        if (proposal.operation === 'retire' && proposal.targetCaseId) {
          const target = cases.get(proposal.targetCaseId);
          if (!target)
            throw new BusinessError(502, 'AI_OUTPUT_INVALID', 'Unknown target test case.');
          return {
            ...proposal,
            businessModuleId: target.businessModuleId,
            targetCaseTitle: target.title,
          };
        }
        if (proposal.operation !== 'update' || !proposal.targetCaseId) return proposal;
        const captured = cases.get(proposal.targetCaseId);
        if (!captured)
          throw new BusinessError(502, 'AI_OUTPUT_INVALID', 'Unknown target test case.');
        const beforeCase = gen.beforeCase.safeParse({
          businessModuleId: captured.businessModuleId,
          title: captured.title,
          priority: captured.priority,
          method: captured.method,
          preconditionMd: captured.preconditionMd,
          steps: captured.stepsJson,
          sourceRefs: captured.sourceRefsJson,
          applicabilityMd: captured.applicabilityMd,
        });
        if (!beforeCase.success)
          throw new BusinessError(502, 'AI_OUTPUT_INVALID', 'Invalid captured test case.');
        return { ...proposal, targetCaseTitle: captured.title, beforeCase: beforeCase.data };
      }),
    };
  }

  async generate(
    actor: Actor,
    tenantId: string,
    projectId: string,
    requirementId: string,
    body: z.infer<typeof gen.generationStart>,
    key: string,
  ) {
    if (body.mode === 'initial') {
      const context = await this.context.capture(actor, { tenantId, projectId, requirementId });
      if (!context.modules.length)
        throw new BusinessError(
          400,
          commonErrorCodes.FIELD_VALIDATION,
          '请先在需求详情维护业务模块。',
        );
      if (context.cases.length) throw new BusinessError(409, 'STATE_CONFLICT');
      const result = await this.ai.generate(actor, tenantId, {
        feature: 'test_case_generation',
        projectId,
        key,
        params: this.params(context, 'initial'),
        sourceRequirementId: requirementId,
        sourceVersion: context.contentChangeRevision,
        variables: this.variables('test_case_generation', context),
        outputSchema: gen.generationOutput,
        outputInstructions: outputInstructions(
          gen.generationOutput,
          '所有 operation 必须为 add；proposalId 自行分配且批内唯一，businessModuleId 必须同时填在建议与 caseDraft 中，且取提供的模块ID。',
        ),
        commit: async (tx, output, call) => {
          const normalized = this.normalizeOutput(context, output);
          output.proposals = normalized.proposals;
          this.assertOutput(context, output, 'initial');
          await tx.aiRequests.update({
            where: { id: call.requestId },
            data: { responseJson: output },
          });
        },
      });
      return {
        requestId: result.requestId,
        status: result.status === 'success' ? 'success' : 'processing',
        ...('result' in result ? { output: result.result } : {}),
      };
    }

    const analysis = await this.analysisFor(
      actor,
      tenantId,
      projectId,
      requirementId,
      body.analysisRequestId,
    );
    const context = analysis.capture;
    const result = await this.ai.generate(actor, tenantId, {
      feature: 'test_case_increment_generation',
      projectId,
      key,
      params: { ...this.params(context, 'incremental'), analysisRequestId: analysis.id },
      sourceRequirementId: requirementId,
      sourceVersion: context.contentChangeRevision,
      variables: this.variables('test_case_increment_generation', context, {
        impact_analysis: JSON.stringify(analysis.output),
      }),
      outputSchema: gen.generationOutput,
      outputInstructions: outputInstructions(
        gen.generationOutput,
        '仅 add、update、retire，每个 targetCaseId 最多一项。add/update 必须有 caseDraft 和合法业务模块；retire 不得有 caseDraft。',
      ),
      commit: async (tx, output, call) => {
        const normalized = this.normalizeOutput(context, output);
        output.proposals = normalized.proposals;
        this.assertOutput(context, output, 'incremental');
        await tx.aiRequests.update({
          where: { id: call.requestId },
          data: { responseJson: output },
        });
      },
    });
    return {
      requestId: result.requestId,
      status: result.status === 'success' ? 'success' : 'processing',
      ...('result' in result ? { output: result.result } : {}),
    };
  }

  async impactAnalysis(
    actor: Actor,
    tenantId: string,
    projectId: string,
    requirementId: string,
    key: string,
  ) {
    const context = await this.context.capture(actor, { tenantId, projectId, requirementId });
    const result = await this.ai.generate(actor, tenantId, {
      feature: 'test_case_impact_analysis',
      projectId,
      key,
      params: this.params(context, 'impact_analysis'),
      sourceRequirementId: requirementId,
      sourceVersion: context.contentChangeRevision,
      variables: this.variables('test_case_impact_analysis', context),
      outputSchema: gen.impactAnalysisOutput,
      outputInstructions: outputInstructions(
        gen.impactAnalysisOutput,
        '返回 summary、changedSources、moduleImpacts、caseIssues、questions，不返回完整测试用例。',
      ),
      commit: async (tx, output, call) => {
        this.assertImpact(context, output);
        await tx.aiRequests.update({
          where: { id: call.requestId },
          data: { responseJson: output },
        });
      },
    });
    return {
      requestId: result.requestId,
      status: result.status === 'success' ? 'success' : 'processing',
      ...('result' in result ? { output: result.result } : {}),
    };
  }

  private async analysisFor(
    actor: Actor,
    tenantId: string,
    projectId: string,
    requirementId: string,
    requestId: string,
  ) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const request = await tx.aiRequests.findFirst({
        where: {
          id: requestId,
          tenantId,
          projectId,
          userId: actor.userId,
          sourceRequirementId: requirementId,
          feature: 'test_case_impact_analysis',
          status: aiRequestStatusValues.success,
        },
        select: { id: true, responseJson: true, requestParamsJson: true },
      });
      if (!request) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      const output = gen.impactAnalysisOutput.safeParse(request.responseJson);
      if (!output.success) throw new BusinessError(409, 'AI_REQUEST_INVALIDATED');
      const params = requestParams.safeParse(request.requestParamsJson);
      if (!params.success || params.data.phase !== 'impact_analysis')
        throw new BusinessError(409, 'AI_REQUEST_INVALIDATED');
      return { id: request.id, output: output.data, capture: params.data.sourceSnapshot.capture };
    });
  }

  async confirm(
    actor: Actor,
    tenantId: string,
    projectId: string,
    requirementId: string,
    requestId: string,
    body: z.infer<typeof gen.generationConfirm>,
    key: string,
  ) {
    return this.settings.transaction((tx) =>
      idempotent(
        tx,
        {
          tenantId,
          userId: actor.userId,
          scope: 'testing.generation.confirm',
          key,
          method: 'POST',
          path: `/tenants/${tenantId}/projects/${projectId}/requirements/${requirementId}/test-case-generations/${requestId}/confirm`,
          body,
          validateReplay: async () => {
            await this.access.project(actor, tenantId, projectId, { tx, write: true });
            const exists = await tx.requirements.findFirst({
              where: { id: requirementId, tenantId, projectId },
              select: { id: true },
            });
            if (!exists) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          },
        },
        gen.generationConfirmResponse,
        async () => {
          await this.access.project(actor, tenantId, projectId, { tx, write: true });
          await tx.$queryRaw`SELECT id FROM requirements WHERE id=${requirementId} AND tenant_id=${tenantId} FOR UPDATE`;
          const requirement = await tx.requirements.findFirst({
            where: { id: requirementId, tenantId, projectId },
            select: { id: true, status: true, currentSourceSnapshotId: true },
          });
          if (!requirement) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          if (requirement.status === 'cancelled') throw new BusinessError(409, 'STATE_CONFLICT');
          const request = await tx.aiRequests.findFirst({
            where: {
              id: requestId,
              tenantId,
              projectId,
              userId: actor.userId,
              sourceRequirementId: requirementId,
              feature: { in: ['test_case_generation', 'test_case_increment_generation'] },
            },
            select: {
              id: true,
              status: true,
              confirmedAt: true,
              responseJson: true,
              requestParamsJson: true,
            },
          });
          if (!request) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          if (request.confirmedAt) throw new BusinessError(409, 'ALREADY_CONFIRMED');
          if (request.status !== aiRequestStatusValues.success)
            throw new BusinessError(409, 'AI_REQUEST_INVALIDATED');
          const output = gen.generationOutput.safeParse(request.responseJson);
          const params = requestParams.safeParse(request.requestParamsJson);
          if (
            !output.success ||
            !params.success ||
            !['initial', 'incremental'].includes(params.data.phase)
          )
            throw new BusinessError(409, 'AI_REQUEST_INVALIDATED');
          this.assertOutput(
            params.data.sourceSnapshot.capture,
            output.data,
            params.data.phase === 'initial' ? 'initial' : 'incremental',
          );
          const ids = new Set<string>();
          for (const selection of body.selections) {
            if (ids.has(selection.proposalId)) throw new BusinessError(400, 'AI_OUTPUT_INVALID');
            ids.add(selection.proposalId);
          }
          const selected = output.data.proposals.filter((proposal) => ids.has(proposal.proposalId));
          if (selected.length !== body.selections.length)
            throw new BusinessError(400, 'AI_OUTPUT_INVALID', 'Unknown proposal selected.');
          const caseIds = selected.flatMap((proposal) =>
            proposal.operation === 'add' || !proposal.targetCaseId ? [] : [proposal.targetCaseId],
          );
          if (new Set(caseIds).size !== caseIds.length)
            throw new BusinessError(400, 'AI_OUTPUT_INVALID', 'Duplicate proposal target.');
          const [modules, targets, activeCount] = await Promise.all([
            tx.requirementBusinessModules.findMany({
              where: { tenantId, projectId, requirementId },
              select: { id: true },
            }),
            tx.testCases.findMany({
              where: { tenantId, projectId, requirementId, id: { in: caseIds } },
              select: { id: true, state: true, version: true },
            }),
            tx.testCases.count({ where: { tenantId, projectId, requirementId, state: 'active' } }),
          ]);
          if (targets.length !== caseIds.length)
            throw new BusinessError(409, 'AI_REQUEST_INVALIDATED');
          for (const target of targets) {
            const captured = params.data.sourceSnapshot.capture.cases.find(
              (item) => item.id === target.id,
            );
            if (captured?.version === undefined || captured.version !== target.version)
              throw new BusinessError(
                409,
                commonErrorCodes.VERSION_CONFLICT,
                'Test cases changed after analysis. Run a new analysis before confirming.',
              );
          }
          const validModules = new Set(modules.map((module) => module.id));
          const additions = selected.filter((proposal) => proposal.operation === 'add').length;
          if (activeCount + additions > activeCasesPerRequirement)
            throw new BusinessError(409, 'TEST_CASE_LIMIT_EXCEEDED');
          const added: string[] = [];
          const updated: string[] = [];
          const retired: string[] = [];
          for (const selection of body.selections) {
            const proposal = selected.find((item) => item.proposalId === selection.proposalId);
            if (
              !proposal ||
              (proposal.operation !== 'retire' &&
                (!proposal.businessModuleId || !validModules.has(proposal.businessModuleId)))
            )
              throw new BusinessError(409, 'AI_REQUEST_INVALIDATED');
            if (proposal.operation === 'retire' && selection.caseDraft)
              throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION);
            const draft = selection.caseDraft ?? proposal.caseDraft;
            if ((proposal.operation === 'add' || proposal.operation === 'update') && !draft)
              throw new BusinessError(400, 'AI_OUTPUT_INVALID');
            if (draft && !validModules.has(draft.businessModuleId))
              throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION);
            if (draft) this.assertDraft(params.data.sourceSnapshot.capture, draft);
            if (proposal.operation === 'add' && draft) {
              const code = await nextTestCaseCode(tx, tenantId, projectId);
              await validateCaseModule(
                tx,
                tenantId,
                projectId,
                requirementId,
                draft.businessModuleId,
              );
              await qualifiedAssignee(tx, tenantId, projectId, actor.userId);
              const row = await tx.testCases.create({
                data: {
                  id: newId(),
                  tenantId,
                  projectId,
                  requirementId,
                  code,
                  title: draft.title,
                  businessModuleId: draft.businessModuleId,
                  assigneeId: actor.userId,
                  priority: draft.priority,
                  method: draft.method,
                  preconditionMd: draft.preconditionMd,
                  stepsJson: dto.normalizeTestCaseSteps(draft.steps),
                  sourceRefsJson: draft.sourceRefs,
                  applicabilityMd: draft.applicabilityMd,
                  state: 'active',
                  sourceSnapshotId: params.data.sourceSnapshot.sourceSnapshotId,
                  createdBy: actor.userId,
                  updatedBy: actor.userId,
                },
                select: { id: true },
              });
              added.push(row.id);
            } else if (proposal.operation === 'update' && proposal.targetCaseId && draft) {
              if (targets.find((target) => target.id === proposal.targetCaseId)?.state !== 'active')
                throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
              await validateCaseModule(
                tx,
                tenantId,
                projectId,
                requirementId,
                draft.businessModuleId,
              );
              await tx.testCases.update({
                where: { id: proposal.targetCaseId },
                data: {
                  title: draft.title,
                  businessModuleId: draft.businessModuleId,
                  priority: draft.priority,
                  method: draft.method,
                  preconditionMd: draft.preconditionMd,
                  stepsJson: dto.normalizeTestCaseSteps(draft.steps),
                  sourceRefsJson: draft.sourceRefs,
                  applicabilityMd: draft.applicabilityMd,
                  sourceSnapshotId: params.data.sourceSnapshot.sourceSnapshotId,
                  state: 'active',
                  executionStatus: 'pending',
                  version: { increment: 1 },
                  updatedBy: actor.userId,
                },
              });
              updated.push(proposal.targetCaseId);
            } else if (proposal.operation === 'retire' && proposal.targetCaseId) {
              if (targets.find((target) => target.id === proposal.targetCaseId)?.state === 'active')
                await tx.testCases.update({
                  where: { id: proposal.targetCaseId },
                  data: { state: 'retired', version: { increment: 1 }, updatedBy: actor.userId },
                });
              retired.push(proposal.targetCaseId);
            }
          }
          await tx.requirements.update({
            where: { id: requirementId },
            data: { lastTestGenerationSnapshotId: params.data.sourceSnapshot.sourceSnapshotId },
          });
          const changed = await tx.aiRequests.updateMany({
            where: { id: request.id, status: aiRequestStatusValues.success, confirmedAt: null },
            data: { confirmedAt: new Date() },
          });
          if (changed.count !== 1) throw new BusinessError(409, 'ALREADY_CONFIRMED');
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'ai.test_case_generation.confirm',
            objectType: 'ai_request',
            objectId: request.id,
            metadata: { added: added.length, updated: updated.length, retired: retired.length },
          });
          return {
            requestId: request.id,
            addedCaseIds: added,
            updatedCaseIds: updated,
            retiredCaseIds: retired,
          };
        },
      ),
    );
  }

  async request(
    actor: Actor,
    tenantId: string,
    projectId: string,
    requirementId: string,
    requestId: string,
  ) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const row = await tx.aiRequests.findFirst({
        where: {
          id: requestId,
          tenantId,
          projectId,
          userId: actor.userId,
          sourceRequirementId: requirementId,
          feature: { in: [...testingFeatures] },
        },
      });
      if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      const params = requestParams.safeParse(row.requestParamsJson);
      if (!params.success) throw new BusinessError(409, 'AI_REQUEST_INVALIDATED');
      const analysis =
        params.data.phase === 'impact_analysis'
          ? gen.impactAnalysisOutput.safeParse(row.responseJson)
          : null;
      const output =
        params.data.phase === 'impact_analysis'
          ? null
          : gen.generationOutput.safeParse(row.responseJson);
      return {
        requestId: row.id,
        phase: params.data.phase,
        status: aiRequestStatus.parse(row.status),
        errorCode: row.errorCode ?? null,
        confirmedAt: row.confirmedAt?.toISOString() ?? null,
        sourceWarnings: params.data.sourceSnapshot.capture.warnings,
        ...(analysis?.success ? { analysis: analysis.data } : {}),
        ...(output?.success ? { output: output.data } : {}),
      };
    });
  }
}
