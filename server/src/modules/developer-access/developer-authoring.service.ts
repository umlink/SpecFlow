import { Injectable } from '@nestjs/common';
import type { Multipart } from '@fastify/multipart';
import { BusinessError } from '../../common/errors/business-error.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { AttachmentsService } from '../attachments/attachments.service.js';
import type { Actor } from '../identity/actor.js';
import { RequirementResourcesService } from '../requirements/requirement-resources.service.js';
import { resourceCreate, resourceReplace } from '../requirements/dto/requirement-resources.dto.js';
import { requirementCreate, requirementPatch } from '../requirements/dto/requirements.dto.js';
import { RequirementsService } from '../requirements/requirements.service.js';
import * as dto from './developer-authoring.dto.js';

@Injectable()
export class DeveloperAuthoringService {
  constructor(
    private readonly requirements: RequirementsService,
    private readonly resources: RequirementResourcesService,
    private readonly attachments: AttachmentsService,
  ) {}

  private tenant(actor: Actor) {
    if (!actor.tenantId) throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    return actor.tenantId;
  }

  createRequirement(actor: Actor, input: dto.CreateRequirementInput) {
    const body = requirementCreate.parse({
      title: input.title,
      descriptionMd: input.descriptionMd ?? null,
      acceptanceCriteriaMd: input.acceptanceCriteriaMd ?? null,
      priority: input.priority,
      assigneeId: actor.userId,
      iterationId: input.iterationId ?? null,
      attachments: { mountIds: [] },
    });
    return this.requirements.create(
      actor,
      this.tenant(actor),
      input.projectId,
      body,
      input.idempotencyKey,
    );
  }

  updateRequirement(actor: Actor, input: dto.UpdateRequirementInput) {
    const { projectId, requirementId, expectedVersion, idempotencyKey, ...changes } = input;
    return this.requirements.patch(
      actor,
      this.tenant(actor),
      projectId,
      requirementId,
      requirementPatch.parse({ ...changes, version: expectedVersion }),
      idempotencyKey,
    );
  }

  replaceResource(actor: Actor, input: dto.ReplaceResourceInput) {
    return this.resources.replace(
      actor,
      {
        tenantId: this.tenant(actor),
        projectId: input.projectId,
        requirementId: input.requirementId,
      },
      input.resourceId,
      resourceReplace.parse({
        version: input.expectedVersion,
        treeVersion: input.treeVersion,
        attachmentId: input.attachmentId,
      }),
      input.idempotencyKey,
    );
  }

  createResource(actor: Actor, input: dto.CreateResourceInput) {
    const body = resourceCreate.parse({
      category: input.category,
      nodeType: 'file',
      name: input.name,
      parentId: null,
      attachmentId: input.attachmentId,
      treeVersion: input.treeVersion,
    });
    return this.resources.create(
      actor,
      {
        tenantId: this.tenant(actor),
        projectId: input.projectId,
        requirementId: input.requirementId,
      },
      body,
      input.idempotencyKey,
    );
  }

  uploadResource(
    actor: Actor,
    query: dto.ResourceUploadQuery,
    parts: AsyncIterableIterator<Multipart>,
    signal: AbortSignal,
  ) {
    return this.attachments.upload(actor, this.tenant(actor), query.projectId, parts, signal, {
      requirementId: query.requirementId,
      category: query.category,
    });
  }
}
