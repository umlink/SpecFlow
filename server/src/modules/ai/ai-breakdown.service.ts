import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { businessCodeReplay } from '../work-items/business-code.js';
import { Injectable, HttpException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { idempotent, requestHash } from '../../common/utils/idempotency.js';
import { writeAudit } from '../../common/utils/audit.js';
import { runHeavyQuery } from '../../common/utils/query-budget.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { TasksService } from '../tasks/tasks.service.js';
import { openIteration } from '../work-items/work-item-policy.js';
import { AiService } from './ai.service.js';
import type { AiGenerationStream } from './ai.service.js';
import { aiRequestStatusValues } from './ai-request-status.js';
import { aiStreamResponse } from './ai-stream-response.js';
import { analysisPreview } from './analysis-preview.js';
import { AiSettingsService } from './ai-settings.service.js';
import { BreakdownContextService, breakdownSnapshot } from './breakdown-context.service.js';
import {
  breakdownOutput,
  breakdownStreamEvent,
  confirmBreakdownResponse,
} from './dto/breakdown.dto.js';
import type { breakdownBody, confirmBreakdownBody } from './dto/breakdown.dto.js';

const sourceCounter = z
  .union([z.number().int(), z.bigint()])
  .transform(Number)
  .pipe(z.number().int().nonnegative().max(4294967295));
const sourceSchema = z.object({
  id: z.string(),
  status: z.string(),
  version: sourceCounter,
  iterationId: z.string().nullable(),
});

@Injectable()
export class AiBreakdownService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly ai: AiService,
    private readonly settings: AiSettingsService,
    private readonly tasks: TasksService,
    private readonly context: BreakdownContextService,
  ) {}

  private async source(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    id: string,
    version: number,
    exclusive = false,
  ) {
    const lock = exclusive ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`;
    const [row] = z
      .array(sourceSchema)
      .parse(
        await tx.$queryRaw`SELECT id,status,version,iteration_id AS iterationId FROM requirements WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id=${id} ${lock}`,
      );
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    if (row.status === 'cancelled') throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
    if (row.version !== version) throw new BusinessError(409, 'SOURCE_CHANGED');
    return row;
  }
  async generate(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    body: z.infer<typeof breakdownBody>,
    key: string,
    stream?: AiGenerationStream,
  ) {
    const scope = { tenantId, projectId, requirementId: id };
    const facts = await runHeavyQuery(tenantId, () =>
      this.context.build(actor, scope, body.sourceVersion, body.selectedPrds, body.messages),
    );
    const outputSchema = breakdownOutput.superRefine((output, ctx) => {
      try {
        this.context.validateOutput(output, facts.sources, facts.tasks);
      } catch {
        ctx.addIssue({
          code: 'custom',
          message: 'Invalid source, task coverage or duplicate draft',
        });
      }
    });
    const result = await this.ai.generate(actor, tenantId, {
      feature: 'breakdown',
      projectId,
      key,
      stream,
      params: {
        sourceRequirementId: id,
        sourceVersion: body.sourceVersion,
        sourceSnapshot: facts.snapshot,
        historyHash: requestHash(body.messages),
      },
      sourceRequirementId: id,
      sourceVersion: body.sourceVersion,
      variables: facts.variables,
      outputSchema,
      outputInstructions:
        'Return only JSON {"answerMd":"Markdown reply to the latest user message","questions":["question"],"drafts":[{"title":"string <=200 characters","descriptionMd":"Markdown or null, include source references, acceptance suggestions and remaining scope","priority":"P0|P1|P2|P3","estimateHours":"positive decimal <=9999.99 or null","sourceIds":["brief or supplied document ID"]}],"assessment":[{"requirement":"business outcome","coverage":"covered|partial|uncovered|uncertain","taskIds":["provided task ID"],"sourceIds":["brief or provided document ID"],"explanation":"coverage, overlap or clarification rationale"}]}. answerMd MUST be the first field. Answer the latest user message directly; use earlier turns only as conversation history. When this turn changes the task plan, return the COMPLETE current set of 0 to 8 incremental drafts (not a delta); when the user only asks a question and the plan is unchanged, return an empty drafts array. Zero drafts is valid when already covered or clarification is needed. Evaluate the separately supplied acceptanceCriteriaMd together with the description; missing or conflicting criteria require clarification, not invented acceptance. Compare ALL provided existing tasks including their descriptions; cancelled tasks do not provide active coverage, and done does not prove acceptance. Do not duplicate existing work. Only provided source/task IDs are valid. Explain contradictions and remaining scope, never claim full dynamic HTML or image understanding. No assignee, iteration, status, tools or automatic writes.',
      validateSource: async (tx) => {
        await this.source(tx, tenantId, projectId, id, body.sourceVersion);
        await this.context.validate(tx, actor, scope, body.sourceVersion, facts.snapshot);
      },
      commit: async (tx, output, context) => {
        await tx.aiRequests.update({
          where: { id: context.requestId },
          data: { generatedDraftCount: output.drafts.length },
        });
      },
    });
    if (!result.replayed)
      return {
        requestId: result.requestId,
        sourceVersion: body.sourceVersion,
        status: aiRequestStatusValues.success,
        ...result.result,
        sources: facts.sources,
        contextHash: facts.contextHash,
        staticPrototypeOnly: true as const,
      };
    if (result.status === aiRequestStatusValues.processing)
      return {
        requestId: result.requestId,
        sourceVersion: body.sourceVersion,
        status: aiRequestStatusValues.processing,
      };
    const code =
      result.status === aiRequestStatusValues.success
        ? 'TEMPORARY_RESULT_UNAVAILABLE'
        : (result.errorCode ?? 'AI_REQUEST_INVALIDATED');
    throw new HttpException(
      {
        code,
        aiRequestId: result.requestId,
        detail: 'Use a new operation after reviewing the current requirement.',
      },
      result.status === aiRequestStatusValues.failed ? (code === 'AI_TIMEOUT' ? 504 : 502) : 409,
    );
  }
  async stream(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    body: z.infer<typeof breakdownBody>,
    key: string,
  ) {
    await this.settings.transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx, write: true });
      await this.source(tx, tenantId, projectId, id, body.sourceVersion);
    });
    return aiStreamResponse(
      breakdownStreamEvent,
      (stream) => this.generate(actor, tenantId, projectId, id, body, key, stream),
      (content) => {
        const text = analysisPreview(content);
        return text ? { type: 'preview', text } : null;
      },
    );
  }
  async request(actor: Actor, tenantId: string, projectId: string, id: string, key: string) {
    const requestId = await this.settings.transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const row = await tx.aiRequests.findFirst({
        where: {
          tenantId,
          projectId,
          userId: actor.userId,
          sourceRequirementId: id,
          feature: 'breakdown',
          requestKey: key,
        },
      });
      if (!row) throw new BusinessError(404, 'NOT_FOUND');
      return row.id;
    });
    const result = await this.ai.request(actor, tenantId, projectId, {
      id: requestId,
      feature: 'breakdown',
    });
    return {
      requestId: result.requestId,
      status: result.status,
      errorCode: result.errorCode ?? null,
      resultUnavailable: result.resultUnavailable ?? false,
    };
  }
  async cancel(actor: Actor, tenantId: string, projectId: string, id: string, requestId: string) {
    const key = await this.settings.transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx, write: true });
      const row = await tx.aiRequests.findFirst({
        where: {
          id: requestId,
          tenantId,
          projectId,
          userId: actor.userId,
          sourceRequirementId: id,
          feature: 'breakdown',
        },
      });
      if (!row) throw new BusinessError(404, 'NOT_FOUND');
      await tx.aiRequests.updateMany({
        where: { id: row.id, status: aiRequestStatusValues.processing },
        data: {
          status: aiRequestStatusValues.invalid,
          errorCode: 'AI_CANCELLED',
          finishedAt: new Date(),
        },
      });
      return row.requestKey;
    });
    this.ai.abortRequest(requestId);
    return this.request(actor, tenantId, projectId, id, key);
  }
  async confirm(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    body: z.infer<typeof confirmBreakdownBody>,
    key: string,
  ) {
    return this.settings.transaction((tx) =>
      this.confirmInTransaction(tx, actor, tenantId, projectId, id, body, key),
    );
  }
  async confirmInTransaction(
    tx: Prisma.TransactionClient,
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    body: z.infer<typeof confirmBreakdownBody>,
    key: string,
    conversationId?: string,
  ) {
    // Serialize only this short confirmation against project writes so the task-set check and creation are atomic.
    await this.access.project(actor, tenantId, projectId, {
      tx,
      write: true,
      exclusiveProject: true,
    });
    const settings = await this.settings.lockSettings(tx, tenantId);
    if (!settings.aiEnabled) throw new BusinessError(409, 'AI_DISABLED');
    const hint = await tx.requirements.findFirst({
      where: { tenantId, projectId, id },
      select: { iterationId: true },
    });
    if (!hint) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    await openIteration(tx, tenantId, projectId, hint.iterationId);
    const source = await this.source(tx, tenantId, projectId, id, body.sourceVersion, true);
    if (source.iterationId !== hint.iterationId) throw new BusinessError(409, 'SOURCE_CHANGED');
    if (source.status === 'done' && !body.confirmCompletedRequirement)
      throw new BusinessError(409, 'CONFIRMATION_REQUIRED');
    const request = await tx.aiRequests.findFirst({
      where: {
        id: body.requestId,
        tenantId,
        projectId,
        userId: actor.userId,
        feature: 'breakdown',
        sourceRequirementId: id,
      },
    });
    if (!request) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    const binding = z
      .object({ conversationId: z.string().optional() })
      .parse(request.requestParamsJson);
    if (binding.conversationId && binding.conversationId !== conversationId)
      throw new BusinessError(409, 'STATE_CONFLICT', '请通过会话中的当前草稿确认创建。');
    if (request.sourceVersion !== body.sourceVersion)
      throw new BusinessError(409, 'SOURCE_CHANGED');
    const feature = await tx.aiFeatureConfigs.findFirst({
      where: { id: request.featureConfigId ?? '', tenantId, enabled: true },
    });
    const provider = await tx.aiProviders.findFirst({
      where: { id: request.providerId ?? '', tenantId, enabled: true },
    });
    if (!feature || !provider) throw new BusinessError(409, 'AI_NOT_CONFIGURED');
    return idempotent(
      tx,
      {
        tenantId,
        userId: actor.userId,
        scope: 'ai.breakdown.confirm',
        upgradeReplay: async (value) => {
          const result = z
            .object({ createdTasks: z.array(z.unknown()) })
            .passthrough()
            .parse(value);
          return {
            ...result,
            createdTasks: await Promise.all(
              result.createdTasks.map(businessCodeReplay(tx, tenantId, projectId, 'T')),
            ),
          };
        },
        key,
        method: 'POST',
        path: `/tenants/${tenantId}/projects/${projectId}/requirements/${id}/confirm-breakdown`,
        body: { ...body, confirmCompletedRequirement: body.confirmCompletedRequirement ?? false },
        validateReplay: async (result) => {
          const count = await tx.tasks.count({
            where: {
              tenantId,
              projectId,
              id: { in: result.createdTasks.map((task) => task.id) },
            },
          });
          if (count !== result.createdTasks.length)
            throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
        },
      },
      confirmBreakdownResponse,
      async () => {
        if (request.confirmedAt) throw new BusinessError(409, 'ALREADY_CONFIRMED');
        if (request.status !== 'success') throw new BusinessError(409, 'AI_REQUEST_INVALIDATED');
        if (!request.generatedDraftCount || body.tasks.length > request.generatedDraftCount)
          throw new BusinessError(
            409,
            'STATE_CONFLICT',
            '本次评估没有可创建草稿，或所选数量超出本次生成结果。',
          );
        const parsed = z
          .object({ sourceSnapshot: breakdownSnapshot })
          .safeParse(request.requestParamsJson);
        if (!parsed.success) throw new BusinessError(409, 'SOURCE_CHANGED');
        const current = await this.context.validate(
          tx,
          actor,
          { tenantId, projectId, requirementId: id },
          body.sourceVersion,
          parsed.data.sourceSnapshot,
        );
        const titles = new Set(
          current.tasks
            .filter((t) => t.status !== 'cancelled')
            .map((t) => t.title.normalize('NFKC').trim().toLocaleLowerCase()),
        );
        for (const task of body.tasks) {
          const title = task.title.normalize('NFKC').trim().toLocaleLowerCase();
          if (titles.has(title))
            throw new BusinessError(
              409,
              'STATE_CONFLICT',
              '任务标题与已有任务或所选草稿重复，请核对。',
            );
          titles.add(title);
        }
        const created = [];
        for (const input of body.tasks) {
          if (input.requirementId !== undefined && input.requirementId !== id)
            throw new BusinessError(400, 'TASK_REQUIREMENT_MISMATCH');
          if (input.iterationId !== undefined && input.iterationId !== source.iterationId)
            throw new BusinessError(400, 'TASK_ITERATION_MISMATCH');
          created.push(
            await this.tasks.createInTransaction(tx, actor, tenantId, projectId, {
              ...input,
              requirementId: id,
              iterationId: source.iterationId,
              confirmCompletedRequirement: body.confirmCompletedRequirement ?? false,
            }),
          );
        }
        const changed = await tx.aiRequests.updateMany({
          where: {
            id: request.id,
            status: aiRequestStatusValues.success,
            confirmedAt: null,
            sourceVersion: body.sourceVersion,
          },
          data: { confirmedAt: new Date() },
        });
        if (changed.count !== 1) throw new BusinessError(409, 'ALREADY_CONFIRMED');
        await writeAudit(tx, {
          tenantId,
          actorUserId: actor.userId,
          action: 'ai.breakdown.confirm',
          objectType: 'ai_request',
          objectId: request.id,
          metadata: { createdTaskIds: created.map((task) => task.id) },
        });
        return { requestId: request.id, createdTasks: created };
      },
    );
  }
}
