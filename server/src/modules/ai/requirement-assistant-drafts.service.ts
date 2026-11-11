import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { idempotent } from '../../common/utils/idempotency.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { RequirementResourcesService } from '../requirements/requirement-resources.service.js';
import type { ResourceScope } from '../requirements/requirement-resources.service.js';
import { AiBreakdownService } from './ai-breakdown.service.js';
import { BreakdownContextService } from './breakdown-context.service.js';
import * as dto from './dto/requirement-assistant-drafts.dto.js';

type Sql = Prisma.TransactionClient;
@Injectable()
export class RequirementAssistantDraftsService {
  constructor(
    private readonly db: PrismaService,
    private readonly resources: RequirementResourcesService,
    private readonly access: AccessService,
    private readonly context: BreakdownContextService,
    private readonly breakdown: AiBreakdownService,
  ) {}
  private async owned(tx: Sql, actor: Actor, scope: ResourceScope, cid: string) {
    const row = await tx.requirementAiConversations.findFirst({
      where: { ...scope, id: cid, ownerId: actor.userId, deletedAt: null },
    });
    if (!row) throw new BusinessError(404, 'NOT_FOUND');
    return row;
  }
  private edited(
    current: z.infer<typeof dto.assistantDraftSet>,
    body: z.infer<typeof dto.assistantDraftSave>,
  ) {
    const ids = new Set(body.drafts.map((d) => d.draftId));
    if (
      ids.size !== body.drafts.length ||
      new Set(body.selectedDraftIds).size !== body.selectedDraftIds.length ||
      body.selectedDraftIds.some((id) => !ids.has(id))
    )
      throw new BusinessError(400, 'FIELD_VALIDATION');
    const drafts = body.drafts.map((draft) => {
      const source = current.drafts.find((d) => d.draftId === draft.draftId);
      if (!source) throw new BusinessError(409, 'VERSION_CONFLICT');
      return { ...draft, sourceIds: source.sourceIds };
    });
    return { ...current, drafts, selectedDraftIds: body.selectedDraftIds };
  }
  async get(actor: Actor, scope: ResourceScope, cid: string) {
    return this.db.$transaction(async (tx) => {
      await this.resources.parent(tx, actor, scope);
      const row = await this.owned(tx, actor, scope, cid);
      const draftSet =
        row.currentDraftJson === null ? null : dto.assistantDraftSet.parse(row.currentDraftJson);
      let changed = false;
      if (draftSet?.state === 'pending') {
        try {
          const facts = await this.context.capture(
            tx,
            actor,
            scope,
            draftSet.sourceVersion,
            draftSet.sourceSnapshot.selectedPrds,
            { includeLinkedTasks: true, includePrototypes: true, readOnly: true },
          );
          changed = facts.contextHash !== draftSet.sourceSnapshot.contextHash;
        } catch (error) {
          if (!(error instanceof BusinessError) || error.getStatus() !== 409) throw error;
          changed = true;
        }
      }
      return {
        draftVersion: row.draftVersion,
        draftSet,
        sourceState: changed ? ('changed' as const) : ('current' as const),
        changedReasons: changed ? ['需求、资料或已有任务已变化，请重新生成任务草稿。'] : [],
      };
    });
  }
  async save(
    actor: Actor,
    scope: ResourceScope,
    cid: string,
    body: z.infer<typeof dto.assistantDraftSave>,
  ) {
    await this.db.$transaction(async (tx) => {
      await this.resources.parent(tx, actor, scope, true);
      const row = await this.owned(tx, actor, scope, cid);
      if (row.inFlightRequestId) throw new BusinessError(409, 'CONVERSATION_BUSY');
      if (row.draftVersion !== body.draftVersion) throw new BusinessError(409, 'VERSION_CONFLICT');
      if (row.currentDraftJson === null) throw new BusinessError(409, 'STATE_CONFLICT');
      const current = dto.assistantDraftSet.parse(row.currentDraftJson);
      if (current.state !== 'pending') throw new BusinessError(409, 'ALREADY_CONFIRMED');
      const edited = this.edited(current, body);
      const result = await tx.requirementAiConversations.updateMany({
        where: {
          id: cid,
          draftVersion: body.draftVersion,
          inFlightRequestId: null,
          deletedAt: null,
        },
        data: { currentDraftJson: edited, draftVersion: { increment: 1 } },
      });
      if (result.count !== 1) throw new BusinessError(409, 'VERSION_CONFLICT');
    });
    return this.get(actor, scope, cid);
  }
  async confirm(
    actor: Actor,
    scope: ResourceScope,
    cid: string,
    body: z.infer<typeof dto.assistantDraftConfirm>,
    key: string,
  ) {
    return this.db.$transaction(async (tx) => {
      // Project exclusivity precedes requirement/conversation locks, as in the existing confirmation.
      await this.access.project(actor, scope.tenantId, scope.projectId, {
        tx,
        write: true,
        exclusiveProject: true,
      });
      await this.owned(tx, actor, scope, cid);
      return idempotent(
        tx,
        {
          tenantId: scope.tenantId,
          userId: actor.userId,
          scope: 'ai.assistant.confirm',
          key,
          method: 'POST',
          path: `${scope.projectId}/${scope.requirementId}/${cid}/draft-set/confirm`,
          body,
        },
        dto.assistantConfirmResponse,
        async () => {
          const row = await this.owned(tx, actor, scope, cid);
          if (row.inFlightRequestId) throw new BusinessError(409, 'CONVERSATION_BUSY');
          if (row.draftVersion !== body.draftVersion)
            throw new BusinessError(409, 'VERSION_CONFLICT');
          if (row.currentDraftJson === null) throw new BusinessError(409, 'STATE_CONFLICT');
          const current = dto.assistantDraftSet.parse(row.currentDraftJson);
          if (current.state !== 'pending') throw new BusinessError(409, 'ALREADY_CONFIRMED');
          if (current.sourceRequestId !== body.sourceRequestId)
            throw new BusinessError(409, 'VERSION_CONFLICT');
          const edited = this.edited(current, body);
          const selected = edited.selectedDraftIds
            .map((id) => edited.drafts.find((d) => d.draftId === id))
            .filter((d) => d !== undefined);
          if (!selected.length) throw new BusinessError(400, 'FIELD_VALIDATION');
          const result = await this.breakdown.confirmInTransaction(
            tx,
            actor,
            scope.tenantId,
            scope.projectId,
            scope.requirementId,
            {
              requestId: current.sourceRequestId,
              sourceVersion: current.sourceVersion,
              tasks: selected.map(({ draftId: _id, sourceIds: _sources, ...task }) => ({
                ...task,
                attachments: { mountIds: [] },
              })),
              confirmCompletedRequirement: body.confirmCompletedRequirement,
            },
            key,
            cid,
          );
          const confirmation = dto.draftConfirmation.parse({
            confirmedAt: new Date().toISOString(),
            createdTasks: result.createdTasks.map((task, index) => ({
              draftId: selected[index]?.draftId,
              id: task.id,
              code: task.code,
            })),
          });
          const changed = await tx.requirementAiConversations.updateMany({
            where: {
              id: cid,
              draftVersion: body.draftVersion,
              inFlightRequestId: null,
              deletedAt: null,
            },
            data: {
              currentDraftJson: { ...edited, state: 'confirmed', confirmation },
              draftVersion: { increment: 1 },
            },
          });
          if (changed.count !== 1) throw new BusinessError(409, 'VERSION_CONFLICT');
          const message = await tx.requirementAiMessages.findFirst({
            where: {
              id: current.sourceMessageId,
              conversationId: cid,
              aiRequestId: current.sourceRequestId,
              role: 'assistant',
              status: 'completed',
            },
          });
          if (!message) throw new BusinessError(409, 'AI_REQUEST_INVALIDATED');
          const payload = dto.assistantPayload.parse(message.payloadJson);
          await tx.requirementAiMessages.update({
            where: { id: message.id },
            data: { payloadJson: { ...payload, confirmation } },
          });
          return { draftVersion: body.draftVersion + 1, confirmation };
        },
      );
    });
  }
}
