import { BreakdownContextService } from './breakdown-context.service.js';
import { breakdownOutput } from './dto/breakdown.dto.js';
import { assistantDraftSet, assistantPayload } from './dto/requirement-assistant-drafts.dto.js';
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
    private readonly breakdownContext: BreakdownContextService,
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
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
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
              payload: row.payloadJson,
              createdAt: row.createdAt.toISOString(),
            }),
          ),
        nextCursor: rows.length > query.limit ? (rows[query.limit - 1]?.id ?? null) : null,
      };
    });
  }
  async request(actor: Actor, scope: ResourceScope, cid: string, rid: string) {
    const intent = await this.db.$transaction(async (tx) => {
      await this.resources.parent(tx, actor, scope);
      await this.conversation(tx, actor, scope, cid);
      const message = await tx.requirementAiMessages.findFirst({
        where: { conversationId: cid, aiRequestId: rid },
      });
      if (!message) throw new BusinessError(404, 'NOT_FOUND');
      return message.intent === 'breakdown' ? ('breakdown' as const) : ('discussion' as const);
    });
    const request = await this.ai.request(actor, scope.tenantId, scope.projectId, {
      id: rid,
      feature: intent === 'breakdown' ? 'breakdown' : 'requirement_analysis',
    });
    return this.db.$transaction(async (tx) => {
      await this.resources.parent(tx, actor, scope);
      const conversation = await this.reconcile(tx, await this.conversation(tx, actor, scope, cid));
      const message = await tx.requirementAiMessages.findFirst({
        where: { conversationId: cid, aiRequestId: rid, role: 'assistant' },
      });
      return {
        requestId: rid,
        intent,
        conversationVersion: conversation.version,
        draftVersion: conversation.draftVersion,
        status: request.status,
        messageId: message?.id ?? null,
        errorCode: request.errorCode ?? null,
      };
    });
  }
  private operationPath(scope: ResourceScope, cid: string) {
    return `${scope.projectId}/${scope.requirementId}/${cid}/messages`;
  }
  private async registered(
    actor: Actor,
    scope: ResourceScope,
    cid: string,
    key: string,
    body?: z.infer<typeof dto.analysisInput>,
  ) {
    return this.db.$transaction(async (tx) => {
      await this.resources.parent(tx, actor, scope);
      await this.conversation(tx, actor, scope, cid);
      const entry = await tx.idempotencyKeys.findFirst({
        where: {
          tenantId: scope.tenantId,
          userId: actor.userId,
          scope: 'ai.assistant.message',
          key,
        },
      });
      if (entry && entry.expiresAt > new Date()) {
        if (
          body &&
          entry.requestHash !==
            requestHash({
              method: 'POST',
              path: this.operationPath(scope, cid),
              body: { inputHash: requestHash(body) },
            })
        )
          throw new BusinessError(409, 'IDEMPOTENCY_CONFLICT');
        const result = z
          .object({ requestId: z.string(), conversationId: z.string() })
          .parse(entry.responseJson);
        if (result.conversationId !== cid) throw new BusinessError(409, 'IDEMPOTENCY_CONFLICT');
        return result.requestId;
      }
      const requests = await tx.aiRequests.findMany({
        where: {
          tenantId: scope.tenantId,
          projectId: scope.projectId,
          userId: actor.userId,
          sourceRequirementId: scope.requirementId,
          feature: { in: ['requirement_analysis', 'breakdown'] },
          requestKey: key,
        },
      });
      for (const row of requests) {
        const bound = await tx.requirementAiMessages.findFirst({
          where: { conversationId: cid, aiRequestId: row.id },
        });
        if (!bound) continue;
        const params = z.object({ inputHash: z.string().optional() }).parse(row.requestParamsJson);
        if (body && params.inputHash !== requestHash(body))
          throw new BusinessError(409, 'IDEMPOTENCY_CONFLICT');
        return row.id;
      }
      return null;
    });
  }
  async requestByKey(actor: Actor, scope: ResourceScope, cid: string, key: string) {
    const id = await this.registered(actor, scope, cid, key);
    if (!id) throw new BusinessError(404, 'NOT_FOUND');
    return this.request(actor, scope, cid, id);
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
      if (chosen.length > 50) throw new BusinessError(400, 'AI_INPUT_TOO_LARGE');
      return { parent, chosen, conversation };
    });
    const options = {
      includeLinkedTasks: body.intent === 'breakdown' || Boolean(body.context.includeLinkedTasks),
      includePrototypes: body.intent === 'breakdown' || Boolean(body.context.includePrototypes),
      discussion: body.intent !== 'breakdown',
    };
    const extra =
      options.includeLinkedTasks || options.includePrototypes || body.intent === 'breakdown'
        ? await this.breakdownContext.build(
            actor,
            scope,
            seed.parent.version,
            seed.chosen.map((n) => ({ resourceId: n.id, contentRevision: n.contentRevision })),
            [],
            options,
          )
        : null;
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
    let bytes = Buffer.byteLength(description + acceptanceCriteria, 'utf8');
    for (const node of seed.chosen) {
      const text =
        extra?.prdTexts.get(node.id) ??
        (await this.resources.text(actor, scope, node.id, 'prd', AbortSignal.timeout(30000)));
      if (text.contentRevision !== node.contentRevision)
        throw new BusinessError(409, 'SOURCE_CHANGED');
      bytes += Buffer.byteLength(text.markdown, 'utf8');
      if (bytes > 512 * 1024) throw new BusinessError(400, 'AI_INPUT_TOO_LARGE');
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
    const historyBasisHash = requestHash({
      requirementVersion: seed.parent.version,
      prdVersion: seed.parent.prdVersion,
      mode: body.context.mode,
      documents: seed.chosen.map((n) => ({ resourceId: n.id, contentRevision: n.contentRevision })),
    });
    const history = await this.db.$transaction(async (tx) => {
      await this.resources.parent(tx, actor, scope);
      await this.conversation(tx, actor, scope, cid);
      const rows = await tx.requirementAiMessages.findMany({
        where: { conversationId: cid, tenantId: scope.tenantId, projectId: scope.projectId },
        orderBy: { sequence: 'desc' },
        take: 200,
      });
      const latest = rows.findIndex((row) => {
        const manifest = dto.analysisManifest.safeParse(row.sourceManifestJson);
        if (!manifest.success) return true;
        const basis =
          manifest.data.historyBasisHash ??
          requestHash({
            requirementVersion: manifest.data.requirementVersion,
            prdVersion: manifest.data.prdVersion,
            mode: manifest.data.mode,
            documents: manifest.data.sources
              .filter((s) => s.resourceId)
              .map((s) => ({ resourceId: s.resourceId, contentRevision: s.contentRevision }))
              .sort((a, b) => (a.resourceId ?? '').localeCompare(b.resourceId ?? '')),
          });
        return basis !== historyBasisHash;
      });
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
        .map((row) => {
          const payload = assistantPayload.safeParse(row.payloadJson);
          return {
            role: row.role,
            content: modelMarkdown(row.contentMd),
            ...(payload.success && payload.data.intent === 'breakdown'
              ? {
                  generatedDrafts: payload.data.output.drafts.map((draft) => ({
                    ...draft,
                    title: modelMarkdown(draft.title),
                    descriptionMd: modelMarkdown(draft.descriptionMd ?? null),
                  })),
                }
              : {}),
          };
        });
    });
    if (extra) {
      for (const source of extra.sources.filter((s) => s.category === 'prototype'))
        sources.push({ ...source, attachmentId: null, sha256: '', headings: [] });
      for (const task of extra.tasks)
        sources.push({
          sourceId: task.id,
          category: 'task',
          taskId: task.id,
          resourceId: null,
          name: task.title,
          contentRevision: task.version,
          attachmentId: null,
          sha256: requestHash(task),
          headings: [],
        });
    }
    const currentDraft =
      seed.conversation.currentDraftJson === null
        ? null
        : assistantDraftSet.parse(seed.conversation.currentDraftJson);
    const variables = {
      ...(extra?.variables ?? {}),
      requirement: JSON.stringify({
        sourceId: 'brief',
        title: seed.parent.title,
        descriptionMd: description,
        acceptanceCriteriaMd: acceptanceCriteria,
      }),
      documents: extra?.variables.documents ?? JSON.stringify(documents),
      project: extra?.variables.project ?? '[未采用项目背景]',
      linked_tasks: extra?.variables.linked_tasks ?? '[]',
      current_drafts: JSON.stringify(
        currentDraft?.state === 'pending'
          ? currentDraft.drafts.map((d) => ({
              ...d,
              descriptionMd: modelMarkdown(d.descriptionMd ?? null),
            }))
          : [],
      ),
      history: JSON.stringify(history),
      question: body.question,
    };
    if (Buffer.byteLength(JSON.stringify(variables), 'utf8') > 512 * 1024)
      throw new BusinessError(400, 'AI_INPUT_TOO_LARGE');
    return {
      ...seed,
      extra,
      options,
      variables,
      contextHash: extra?.contextHash ?? contextHash,
      manifest: dto.analysisManifest.parse({
        historyBasisHash,
        requirementVersion: seed.parent.version,
        prdVersion: seed.parent.prdVersion,
        mode: body.context.mode,
        sources,
      }),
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
    const registered = await this.registered(actor, scope, cid, key, body);
    if (registered) return this.request(actor, scope, cid, registered);
    const facts = await this.context(actor, scope, cid, body);
    const validate = async (tx: Sql) => {
      const parent = await this.resources.parent(tx, actor, scope, true);
      await this.conversation(tx, actor, scope, cid);
      if (
        parent.version !== body.context.requirementVersion ||
        parent.prdVersion !== body.context.prdVersion
      )
        throw new BusinessError(409, 'SOURCE_CHANGED');
      if (facts.extra) {
        const current = await this.breakdownContext.capture(
          tx,
          actor,
          scope,
          parent.version,
          facts.extra.snapshot.selectedPrds,
          facts.options,
        );
        if (current.contextHash !== facts.extra.contextHash)
          throw new BusinessError(409, 'SOURCE_CHANGED');
      }
    };
    const validatePreview = facts.extra
      ? validate
      : async (tx: Sql) => {
          // AccessService has already checked this project. Read only the two source
          // versions and conversation ownership, without repeating auth or locking the requirement.
          const [current] = z
            .array(
              z.object({
                version: z.union([z.number(), z.bigint()]).transform(Number),
                prdVersion: z.union([z.number(), z.bigint()]).transform(Number),
              }),
            )
            .parse(
              await tx.$queryRaw`
          SELECT r.version, r.prd_version AS prdVersion
          FROM requirements r
          JOIN requirement_ai_conversations c ON c.requirement_id=r.id AND c.tenant_id=r.tenant_id
            AND c.project_id=r.project_id AND c.id=${cid} AND c.owner_id=${actor.userId} AND c.deleted_at IS NULL
          WHERE r.id=${scope.requirementId} AND r.tenant_id=${scope.tenantId} AND r.project_id=${scope.projectId}`,
            );
          if (!current) throw new BusinessError(404, 'NOT_FOUND');
          if (
            current.version !== body.context.requirementVersion ||
            current.prdVersion !== body.context.prdVersion
          )
            throw new BusinessError(409, 'SOURCE_CHANGED');
        };
    try {
      const generated = await this.ai.generate(actor, scope.tenantId, {
        feature: body.intent === 'breakdown' ? 'breakdown' : 'requirement_analysis',
        projectId: scope.projectId,
        key,
        stream,
        sourceRequirementId: scope.requirementId,
        sourceVersion: body.context.requirementVersion,
        params: {
          inputHash: requestHash(body),
          ...(facts.extra ? { sourceSnapshot: facts.extra.snapshot } : {}),
          conversationId: cid,
          conversationVersion: body.conversationVersion,
          questionHash: requestHash(body.question),
          contextHash: facts.contextHash,
        },
        variables: facts.variables,
        outputSchema: breakdownOutput
          .extend({ citations: z.array(dto.analysisCitation).default([]) })
          .superRefine((result, ctx) => {
            const valid = result.citations.every((c) =>
              facts.manifest.sources.some(
                (s) =>
                  s.sourceId === c.sourceId &&
                  (!c.headingId || s.headings.some((h) => h.id === c.headingId)),
              ),
            );
            if (!valid) ctx.addIssue({ code: 'custom', message: 'Invalid citation' });
            if (body.intent === 'breakdown' && facts.extra) {
              try {
                this.breakdownContext.validateOutput(
                  result,
                  facts.extra.sources,
                  facts.extra.tasks,
                );
              } catch {
                ctx.addIssue({ code: 'custom', message: 'Invalid draft sources or coverage' });
              }
            } else if (result.drafts.length)
              ctx.addIssue({ code: 'custom', message: 'Discussion cannot generate drafts' });
          }),
        outputInstructions:
          body.intent === 'breakdown'
            ? 'Return JSON with answerMd FIRST, questions (up to 20), drafts (COMPLETE set of 0 to 8, each with title, descriptionMd, priority, estimateHours and sourceIds), assessment (requirement,coverage covered|partial|uncovered|uncertain,taskIds,sourceIds,explanation), citations (sourceId,optional headingId). Generate the complete incremental draft set based on discussion and saved current_drafts; 0 is valid if clarification is needed or covered. Only supplied source/task IDs; no assignee, tools or automatic writes. Draft titles must not duplicate active tasks. Separate acceptanceCriteriaMd is required context, not proof of acceptance.'
            : 'Return JSON with answerMd FIRST and citations [{sourceId,headingId?}]. Explain the requirement and saved task drafts, answer follow-up questions, distinguish source facts, user conversation supplements, suggestions and unresolved questions. Do not return task drafts, execute tools, write documents or invent sources.',
        validateSource: validate,
        validatePreview,
        prepare: async (tx, rid) => {
          const conversation = await this.reconcile(
            tx,
            await this.conversation(tx, actor, scope, cid),
          );
          const registration = await idempotent(
            tx,
            {
              tenantId: scope.tenantId,
              userId: actor.userId,
              scope: 'ai.assistant.message',
              key,
              method: 'POST',
              path: this.operationPath(scope, cid),
              body: { inputHash: requestHash(body) },
            },
            z.object({ requestId: z.string(), conversationId: z.string() }),
            () => Promise.resolve({ requestId: rid, conversationId: cid }),
          );
          if (registration.requestId !== rid) throw new BusinessError(409, 'CONVERSATION_BUSY');
          if (
            conversation.draftVersion !== facts.conversation.draftVersion ||
            (body.draftVersion !== undefined && conversation.draftVersion !== body.draftVersion)
          )
            throw new BusinessError(409, 'VERSION_CONFLICT');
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
                intent: body.intent,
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
                intent: body.intent,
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
          const message = await tx.requirementAiMessages.findFirst({
            where: {
              conversationId: cid,
              aiRequestId: requestId,
              role: 'assistant',
              status: 'pending',
            },
          });
          if (!message) throw new BusinessError(409, 'AI_REQUEST_INVALIDATED');
          const draftSet =
            body.intent === 'breakdown' && facts.extra
              ? assistantDraftSet.parse({
                  schemaVersion: 1,
                  sourceRequestId: requestId,
                  sourceMessageId: message.id,
                  sourceVersion: body.context.requirementVersion,
                  sourceSnapshot: facts.extra.snapshot,
                  state: 'pending',
                  confirmation: null,
                  drafts: result.drafts.map((d) => ({ ...d, draftId: newId(), assigneeId: null })),
                  selectedDraftIds: [],
                })
              : null;
          if (draftSet) draftSet.selectedDraftIds = draftSet.drafts.map((d) => d.draftId);
          const changed = await tx.requirementAiConversations.updateMany({
            where: {
              id: cid,
              ownerId: actor.userId,
              deletedAt: null,
              inFlightRequestId: requestId,
            },
            data: {
              inFlightRequestId: null,
              version: { increment: 1 },
              ...(draftSet ? { currentDraftJson: draftSet, draftVersion: { increment: 1 } } : {}),
            },
          });
          if (draftSet)
            await tx.aiRequests.update({
              where: { id: requestId },
              data: { generatedDraftCount: result.drafts.length },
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
              payloadJson: assistantPayload.parse({
                schemaVersion: 1,
                intent: body.intent,
                output: result,
                confirmation: null,
              }),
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
      const conflict =
        error instanceof BusinessError &&
        z.object({ code: z.literal('CONVERSATION_BUSY') }).safeParse(error.getResponse()).success;
      if (conflict) {
        const recovered = await this.registered(actor, scope, cid, key, body);
        if (recovered) return this.request(actor, scope, cid, recovered);
      }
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
      { durable: true },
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
          feature: { in: ['requirement_analysis', 'breakdown'] },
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
        data: {
          deletedAt: new Date(),
          currentDraftJson: Prisma.DbNull,
          inFlightRequestId: null,
          version: { increment: 1 },
        },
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
