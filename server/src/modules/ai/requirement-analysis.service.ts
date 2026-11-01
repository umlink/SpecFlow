import { ConfigService } from '@nestjs/config';
import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import type { RequirementAiConversations } from '@prisma/client';
import { BusinessError } from '../../common/errors/business-error.js';
import { idempotent, requestHash } from '../../common/utils/idempotency.js';
import { newId } from '../../common/utils/id.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import type { Actor } from '../identity/actor.js';
import { RequirementResourcesService } from '../requirements/requirement-resources.service.js';
import type { ResourceScope } from '../requirements/requirement-resources.service.js';
import { AiService } from './ai.service.js';
import type { AiGenerationStream } from './ai.service.js';
import { aiRequestStatusValues } from './ai-request-status.js';
import { analysisPreview } from './analysis-preview.js';
import { aiStreamResponse } from './ai-stream-response.js';
import { modelMarkdown } from './ai-input.js';
import * as dto from './dto/requirement-analysis.dto.js';
import { z } from 'zod';

type Sql = Prisma.TransactionClient;
const outputConversation = (row: RequirementAiConversations) =>
  dto.analysisConversation.parse({ ...row, updatedAt: row.updatedAt.toISOString() });

@Injectable()
export class RequirementAnalysisService {
  private readonly logger = new Logger(RequirementAnalysisService.name);
  constructor(
    private readonly db: PrismaService,
    private readonly resources: RequirementResourcesService,
    private readonly ai: AiService,
    private readonly config: ConfigService,
  ) {}

  private async conversation(tx: Sql, actor: Actor, scope: ResourceScope, id: string) {
    const row = await tx.requirementAiConversations.findFirst({
      where: { ...scope, id, ownerId: actor.userId, deletedAt: null },
    });
    if (!row) throw new BusinessError(404, 'NOT_FOUND');
    return row;
  }
  private async reconcile(tx: Sql, conversation: RequirementAiConversations) {
    if (!conversation.inFlightRequestId) return conversation;
    const rows = z
      .array(
        z.object({
          id: z.string(),
          status: z.string(),
          deadlineAt: z.date(),
          errorCode: z.string().nullable(),
        }),
      )
      .parse(
        await tx.$queryRaw`SELECT id,status,deadline_at AS deadlineAt,error_code AS errorCode FROM ai_requests WHERE id=${conversation.inFlightRequestId} FOR SHARE`,
      );
    const request = rows[0];
    if (request?.status === aiRequestStatusValues.processing && request.deadlineAt > new Date())
      return conversation;
    const cancelled = request?.errorCode === 'AI_CANCELLED';
    const status = cancelled ? 'cancelled' : request?.status === 'invalid' ? 'invalid' : 'failed';
    await tx.requirementAiMessages.updateMany({
      where: {
        conversationId: conversation.id,
        aiRequestId: conversation.inFlightRequestId,
        status: 'pending',
      },
      data: { status, completedAt: new Date() },
    });
    const released = await tx.requirementAiConversations.updateMany({
      where: { id: conversation.id, inFlightRequestId: conversation.inFlightRequestId },
      data: { inFlightRequestId: null, version: { increment: 1 } },
    });
    return released.count
      ? { ...conversation, inFlightRequestId: null, version: conversation.version + 1 }
      : conversation;
  }
  async list(actor: Actor, scope: ResourceScope, query: z.infer<typeof dto.analysisQuery>) {
    return this.db.$transaction(async (tx) => {
      await this.resources.parent(tx, actor, scope);
      if (query.cursor) await this.conversation(tx, actor, scope, query.cursor);
      const rows = await tx.requirementAiConversations.findMany({
        where: { ...scope, ownerId: actor.userId, deletedAt: null },
        orderBy: { id: 'desc' },
        take: query.limit + 1,
        ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      });
      return {
        items: rows.slice(0, query.limit).map(outputConversation),
        nextCursor: rows.length > query.limit ? (rows[query.limit - 1]?.id ?? null) : null,
      };
    });
  }
  async create(
    actor: Actor,
    scope: ResourceScope,
    body: z.infer<typeof dto.analysisCreate>,
    key: string,
  ) {
    return this.db.$transaction(async (tx) => {
      await this.resources.parent(tx, actor, scope, true);
      return idempotent(
        tx,
        {
          tenantId: scope.tenantId,
          userId: actor.userId,
          scope: 'requirement.analysis.create',
          key,
          method: 'POST',
          path: scope.projectId + '/' + scope.requirementId + '/analysis',
          body,
          validateReplay: async (row) => {
            await this.conversation(tx, actor, scope, row.id);
          },
        },
        dto.analysisConversation,
        async () =>
          outputConversation(
            await tx.requirementAiConversations.create({
              data: { id: newId(), ...scope, ownerId: actor.userId, title: body.title },
            }),
          ),
      );
    });
  }
  async messages(
    actor: Actor,
    scope: ResourceScope,
    cid: string,
    query: z.infer<typeof dto.analysisQuery>,
  ) {
    return this.db.$transaction(async (tx) => {
      await this.resources.parent(tx, actor, scope);
      const conversation = await this.reconcile(tx, await this.conversation(tx, actor, scope, cid));
      if (
        query.cursor &&
        !(await tx.requirementAiMessages.findFirst({
          where: {
            id: query.cursor,
            conversationId: cid,
            tenantId: scope.tenantId,
            projectId: scope.projectId,
          },
        }))
      )
        throw new BusinessError(404, 'NOT_FOUND');
      const rows = await tx.requirementAiMessages.findMany({
        where: { conversationId: cid, tenantId: scope.tenantId, projectId: scope.projectId },
        orderBy: { sequence: 'desc' },
        take: query.limit + 1,
        ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      });
      return {
        conversation: outputConversation(conversation),
        items: rows
          .slice(0, query.limit)
          .reverse()
          .map((row) =>
            dto.analysisMessage.parse({
              ...row,
              sourceManifest: row.sourceManifestJson,
              createdAt: row.createdAt.toISOString(),
            }),
          ),
        nextCursor: rows.length > query.limit ? (rows[query.limit - 1]?.id ?? null) : null,
      };
    });
  }
  async request(actor: Actor, scope: ResourceScope, cid: string, rid: string) {
    await this.db.$transaction(async (tx) => {
      await this.resources.parent(tx, actor, scope);
      await this.conversation(tx, actor, scope, cid);
      if (
        !(await tx.requirementAiMessages.findFirst({
          where: { conversationId: cid, aiRequestId: rid },
        }))
      )
        throw new BusinessError(404, 'NOT_FOUND');
    });
    const request = await this.ai.request(actor, scope.tenantId, scope.projectId, {
      id: rid,
      feature: 'requirement_analysis',
    });
    return this.db.$transaction(async (tx) => {
      await this.resources.parent(tx, actor, scope);
      await this.reconcile(tx, await this.conversation(tx, actor, scope, cid));
      const message = await tx.requirementAiMessages.findFirst({
        where: { conversationId: cid, aiRequestId: rid, role: 'assistant' },
      });
      return {
        requestId: rid,
        status: request.status,
        messageId: message?.id ?? null,
        errorCode: request.errorCode ?? null,
      };
    });
  }
  private async context(
    actor: Actor,
    scope: ResourceScope,
    cid: string,
    body: z.infer<typeof dto.analysisInput>,
  ) {
    const seed = await this.db.$transaction(async (tx) => {
      const parent = await this.resources.parent(tx, actor, scope);
      const conversation = await this.reconcile(tx, await this.conversation(tx, actor, scope, cid));
      if (
        parent.version !== body.context.requirementVersion ||
        parent.prdVersion !== body.context.prdVersion
      )
        throw new BusinessError(409, 'SOURCE_CHANGED');
      const nodes = await tx.requirementResources.findMany({
        where: { ...scope, category: 'prd', nodeType: 'file' },
        orderBy: { id: 'asc' },
      });
      const chosen =
        body.context.mode === 'all'
          ? nodes
          : nodes.filter((n) =>
              body.context.documents?.some(
                (s) => s.resourceId === n.id && s.contentRevision === n.contentRevision,
              ),
            );
      if (
        body.context.mode === 'selected' &&
        (chosen.length !== body.context.documents?.length ||
          new Set(body.context.documents.map((d) => d.resourceId)).size !== chosen.length)
      )
        throw new BusinessError(409, 'SOURCE_CHANGED');
      return { parent, chosen, conversation };
    });
    const documents: Array<{
      sourceId: string;
      name: string;
      markdown: string;
      headings: ReturnType<typeof import('../requirements/resource-headings.js').resourceHeadings>;
    }> = [];
    const sources: z.infer<typeof dto.analysisSource>[] = [];
    const description = modelMarkdown(seed.parent.descriptionMd);
    const acceptanceCriteria = modelMarkdown(seed.parent.acceptanceCriteriaMd);
    sources.push({
      sourceId: 'brief',
      resourceId: null,
      name: '需求简要说明',
      contentRevision: seed.parent.version,
      attachmentId: null,
      sha256: requestHash({ description, acceptanceCriteria }),
      headings: [],
    });
    for (const node of seed.chosen) {
      const text = await this.resources.text(
        actor,
        scope,
        node.id,
        'prd',
        AbortSignal.timeout(30000),
      );
      if (text.contentRevision !== node.contentRevision)
        throw new BusinessError(409, 'SOURCE_CHANGED');
      const sourceId = node.id;
      documents.push({
        sourceId,
        name: node.name,
        markdown: modelMarkdown(text.markdown),
        headings: text.headings,
      });
      sources.push({
        sourceId,
        resourceId: node.id,
        name: node.name,
        contentRevision: node.contentRevision,
        attachmentId: node.attachmentId,
        sha256: text.sha256,
        headings: text.headings,
      });
    }
    const contextHash = requestHash({
      requirementVersion: seed.parent.version,
      title: seed.parent.title,
      description,
      acceptanceCriteria,
      mode: body.context.mode,
      sources: sources.map(({ sourceId, contentRevision, sha256 }) => ({
        sourceId,
        contentRevision,
        sha256,
      })),
    });
    const history = await this.db.$transaction(async (tx) => {
      await this.resources.parent(tx, actor, scope);
      await this.conversation(tx, actor, scope, cid);
      const rows = await tx.requirementAiMessages.findMany({
        where: { conversationId: cid, tenantId: scope.tenantId, projectId: scope.projectId },
        orderBy: { sequence: 'desc' },
        take: 200,
      });
      const latest = rows.findIndex((row) => row.contextHash !== contextHash);
      const segment = (latest < 0 ? rows : rows.slice(0, latest)).reverse();
      const completedReplies = new Set(
        segment
          .filter((row) => row.role === 'assistant' && row.status === 'completed')
          .map((row) => row.replyToId),
      );
      return segment
        .filter(
          (row) =>
            row.status === 'completed' &&
            (row.role === 'assistant' || completedReplies.has(row.id)),
        )
        .map((row) => ({ role: row.role, content: modelMarkdown(row.contentMd) }));
    });
    return {
      ...seed,
      contextHash,
      manifest: dto.analysisManifest.parse({
        requirementVersion: seed.parent.version,
        prdVersion: seed.parent.prdVersion,
        mode: body.context.mode,
        sources,
      }),
      variables: {
        requirement: JSON.stringify({
          sourceId: 'brief',
          title: seed.parent.title,
          descriptionMd: description,
          acceptanceCriteriaMd: acceptanceCriteria,
        }),
        documents: JSON.stringify(documents),
        history: JSON.stringify(history),
        question: body.question,
      },
    };
  }
  async send(
    actor: Actor,
    scope: ResourceScope,
    cid: string,
    body: z.infer<typeof dto.analysisInput>,
    key: string,
    stream?: AiGenerationStream,
  ) {
    const facts = await this.context(actor, scope, cid, body);
    const validate = async (tx: Sql) => {
      const parent = await this.resources.parent(tx, actor, scope, true);
      await this.conversation(tx, actor, scope, cid);
      if (
        parent.version !== body.context.requirementVersion ||
        parent.prdVersion !== body.context.prdVersion
      )
        throw new BusinessError(409, 'SOURCE_CHANGED');
    };
    try {
      const generated = await this.ai.generate(actor, scope.tenantId, {
        feature: 'requirement_analysis',
        projectId: scope.projectId,
        key,
        stream,
        sourceRequirementId: scope.requirementId,
        sourceVersion: body.context.requirementVersion,
        params: {
          conversationId: cid,
          conversationVersion: body.conversationVersion,
          questionHash: requestHash(body.question),
          contextHash: facts.contextHash,
        },
        variables: facts.variables,
        outputSchema: dto.analysisOutput.refine((result) =>
          result.citations.every((c) =>
            facts.manifest.sources.some(
              (s) =>
                s.sourceId === c.sourceId &&
                (!c.headingId || s.headings.some((h) => h.id === c.headingId)),
            ),
          ),
        ),
        outputInstructions:
          'Return JSON with answerMd as the FIRST field: {"answerMd":"Markdown analysis, distinguishing facts/suggestions/questions","citations":[{"sourceId":"one of the provided source identifiers","headingId":"optional provided heading ID"}]}. Cite only supplied documents. No tools, actions, HTML execution or invented sources.',
        validateSource: validate,
        prepare: async (tx, rid) => {
          const conversation = await this.reconcile(
            tx,
            await this.conversation(tx, actor, scope, cid),
          );
          if (conversation.inFlightRequestId) throw new BusinessError(409, 'CONVERSATION_BUSY');
          if (conversation.version !== body.conversationVersion)
            throw new BusinessError(409, 'VERSION_CONFLICT');
          if (conversation.nextSequence > 200)
            throw new BusinessError(409, 'CONVERSATION_LIMIT_EXCEEDED');
          const changed = await tx.requirementAiConversations.updateMany({
            where: {
              id: cid,
              version: body.conversationVersion,
              inFlightRequestId: null,
              deletedAt: null,
            },
            data: {
              inFlightRequestId: rid,
              nextSequence: { increment: 2 },
              version: { increment: 1 },
            },
          });
          if (changed.count !== 1) throw new BusinessError(409, 'CONVERSATION_BUSY');
          const questionId = newId();
          await tx.requirementAiMessages.createMany({
            data: [
              {
                id: questionId,
                conversationId: cid,
                tenantId: scope.tenantId,
                projectId: scope.projectId,
                sequence: conversation.nextSequence,
                role: 'user',
                contentMd: body.question,
                aiRequestId: rid,
                status: 'completed',
                contextHash: facts.contextHash,
                sourceManifestJson: facts.manifest,
              },
              {
                id: newId(),
                conversationId: cid,
                tenantId: scope.tenantId,
                projectId: scope.projectId,
                sequence: conversation.nextSequence + 1,
                role: 'assistant',
                contentMd: '',
                aiRequestId: rid,
                replyToId: questionId,
                status: 'pending',
                contextHash: facts.contextHash,
                sourceManifestJson: facts.manifest,
              },
            ],
          });
        },
        commit: async (tx, result, { requestId }) => {
          const changed = await tx.requirementAiConversations.updateMany({
            where: {
              id: cid,
              ownerId: actor.userId,
              deletedAt: null,
              inFlightRequestId: requestId,
            },
            data: { inFlightRequestId: null, version: { increment: 1 } },
          });
          if (changed.count !== 1) throw new BusinessError(409, 'AI_REQUEST_INVALIDATED');
          const saved = await tx.requirementAiMessages.updateMany({
            where: {
              conversationId: cid,
              aiRequestId: requestId,
              role: 'assistant',
              status: 'pending',
            },
            data: {
              contentMd: result.answerMd,
              status: 'completed',
              sourceManifestJson: { ...facts.manifest, citations: result.citations },
              completedAt: new Date(),
            },
          });
          if (saved.count !== 1) throw new BusinessError(409, 'AI_REQUEST_INVALIDATED');
        },
      });
      return this.request(actor, scope, cid, generated.requestId);
    } catch (error) {
      await this.db.$transaction(async (tx) => {
        const conversation = await tx.requirementAiConversations.findFirst({
          where: { ...scope, id: cid, ownerId: actor.userId, deletedAt: null },
        });
        if (conversation) await this.reconcile(tx, conversation);
      });
      throw error;
    }
  }
  async stream(
    actor: Actor,
    scope: ResourceScope,
    cid: string,
    body: z.infer<typeof dto.analysisInput>,
    key: string,
  ) {
    // Reject unauthorized streams before sending HTTP headers or creating any model request.
    await this.db.$transaction(async (tx) => {
      await this.resources.parent(tx, actor, scope, true);
      await this.conversation(tx, actor, scope, cid);
    });
    return aiStreamResponse(
      dto.analysisStreamEvent,
      (stream) => this.send(actor, scope, cid, body, key, stream),
      (content) => {
        const text = analysisPreview(content);
        return text ? { type: 'preview', text } : null;
      },
    );
  }

  async cancel(actor: Actor, scope: ResourceScope, cid: string, rid: string) {
    await this.db.$transaction(async (tx) => {
      await this.resources.parent(tx, actor, scope, true);
      const conversation = await this.conversation(tx, actor, scope, cid);
      if (
        !(await tx.requirementAiMessages.findFirst({
          where: { conversationId: cid, aiRequestId: rid },
        }))
      )
        throw new BusinessError(404, 'NOT_FOUND');
      await tx.aiRequests.updateMany({
        where: {
          id: rid,
          tenantId: scope.tenantId,
          userId: actor.userId,
          feature: 'requirement_analysis',
          status: aiRequestStatusValues.processing,
        },
        data: {
          status: aiRequestStatusValues.invalid,
          errorCode: 'AI_CANCELLED',
          finishedAt: new Date(),
        },
      });
      await this.reconcile(tx, conversation);
    });
    this.ai.abortRequest(rid);
    return this.request(actor, scope, cid, rid);
  }
  async delete(actor: Actor, scope: ResourceScope, cid: string, version: number) {
    let rid: string | null = null;
    await this.db.$transaction(async (tx) => {
      await this.resources.parent(tx, actor, scope, true);
      const conversation = await this.conversation(tx, actor, scope, cid);
      if (conversation.version !== version) throw new BusinessError(409, 'VERSION_CONFLICT');
      rid = conversation.inFlightRequestId;
      if (rid)
        await tx.aiRequests.updateMany({
          where: { id: rid, status: aiRequestStatusValues.processing },
          data: {
            status: aiRequestStatusValues.invalid,
            errorCode: 'SOURCE_DELETED',
            finishedAt: new Date(),
          },
        });
      await tx.requirementAiMessages.deleteMany({
        where: { conversationId: cid, tenantId: scope.tenantId, projectId: scope.projectId },
      });
      await tx.requirementAiConversations.update({
        where: { id: cid },
        data: { deletedAt: new Date(), inFlightRequestId: null, version: { increment: 1 } },
      });
    });
    if (rid) this.ai.abortRequest(rid);
  }
  @Interval(10000)
  async recoverPending() {
    if (this.config.get<string>('NODE_ENV') === 'test') return;
    try {
      const rows = z
        .array(z.object({ id: z.string() }))
        .parse(
          await this.db
            .$queryRaw`SELECT c.id FROM requirement_ai_conversations c JOIN ai_requests r ON r.id=c.in_flight_request_id WHERE c.deleted_at IS NULL AND (r.status<>'processing' OR r.deadline_at<=UTC_TIMESTAMP(3)) LIMIT 100`,
        );
      for (const row of rows)
        await this.db.$transaction(async (tx) => {
          const conversation = await tx.requirementAiConversations.findUnique({
            where: { id: row.id },
          });
          if (conversation) await this.reconcile(tx, conversation);
        });
    } catch (error) {
      this.logger.warn({
        event: 'analysis.recovery.failed',
        errorType: error instanceof Error ? error.name : 'UnknownError',
      });
    }
  }
}
