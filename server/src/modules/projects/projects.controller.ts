import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import { uuidV7PathSchema, projectScopeParams } from '../../common/dto/project-params.dto.js';
import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { ProjectsService } from './projects.service.js';
import { ProjectWebhookService } from './project-webhook.service.js';
import {
  projectWebhookResponse,
  updateProjectWebhook,
  testProjectWebhook,
  webhookTestResponse,
} from './dto/project-webhook.dto.js';
import { ProjectCodingRulesService } from './project-coding-rules.service.js';
import {
  projectCodingRulesResponse,
  updateProjectCodingRules,
} from './dto/project-coding-rules.dto.js';
import {
  projectCreateSchema,
  projectPatchSchema,
  versionSchema,
  transferSchema,
  addMemberSchema,
  memberRoleSchema,
  removeMemberSchema,
  listSchema,
  candidatesSchema,
  projectResponseSchema,
  projectListSchema,
  memberResponseSchema,
  memberListSchema,
  managedMemberListSchema,
} from './dto/projects.dto.js';
const memberParams = projectScopeParams.extend({ userId: uuidV7PathSchema });

@ApiTags('projects')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId/projects')
export class ProjectsController {
  constructor(
    private readonly projects: ProjectsService,
    private readonly codingRules: ProjectCodingRulesService,
    private readonly webhook: ProjectWebhookService,
  ) {}

  @Get(':projectId/webhook')
  @ApiEndpoint({ operationId: 'getProjectWebhook', status: 200, response: projectWebhookResponse })
  getWebhook(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams }) params: z.infer<typeof projectScopeParams>,
  ) {
    return this.webhook.get(actor, params);
  }

  @Patch(':projectId/webhook')
  @ApiEndpoint({ operationId: 'saveProjectWebhook', status: 200, response: projectWebhookResponse })
  saveWebhook(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams }) params: z.infer<typeof projectScopeParams>,
    @Body({ schema: updateProjectWebhook }) body: z.infer<typeof updateProjectWebhook>,
  ) {
    return this.webhook.save(actor, params, body);
  }

  @Post(':projectId/webhook/test')
  @ApiEndpoint({ operationId: 'testProjectWebhook', status: 200, response: webhookTestResponse })
  testWebhook(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams }) params: z.infer<typeof projectScopeParams>,
    @Body({ schema: testProjectWebhook }) body: z.infer<typeof testProjectWebhook>,
  ) {
    return this.webhook.test(actor, params, body);
  }

  @Get(':projectId/coding-rules')
  @ApiEndpoint({
    operationId: 'getProjectCodingRules',
    status: 200,
    response: projectCodingRulesResponse,
  })
  getCodingRules(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams }) params: z.infer<typeof projectScopeParams>,
  ) {
    return this.codingRules.get(actor, params.tenantId, params.projectId);
  }

  @Patch(':projectId/coding-rules')
  @ApiEndpoint({
    operationId: 'saveProjectCodingRules',
    status: 200,
    response: projectCodingRulesResponse,
  })
  saveCodingRules(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams }) params: z.infer<typeof projectScopeParams>,
    @Body({ schema: updateProjectCodingRules }) body: z.infer<typeof updateProjectCodingRules>,
  ) {
    return this.codingRules.save(actor, params.tenantId, params.projectId, body);
  }

  @Post()
  @ApiIdempotencyHeader()
  @ApiEndpoint({ operationId: 'createProject', status: 200, response: projectResponseSchema })
  create(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
    @Body({ schema: projectCreateSchema }) body: z.infer<typeof projectCreateSchema>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.projects.create(actor, tid, body, key);
  }
  @Get()
  @ApiEndpoint({ operationId: 'listProjects', status: 200, response: projectListSchema })
  list(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
    @Query({ schema: listSchema }) query: z.infer<typeof listSchema>,
  ) {
    return this.projects.list(actor, tid, query);
  }
  @Get(':projectId')
  @ApiEndpoint({ operationId: 'getProject', status: 200, response: projectResponseSchema })
  get(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId: tid, projectId: pid }: z.infer<typeof projectScopeParams>,
  ) {
    return this.projects.get(actor, tid, pid);
  }
  @Get(':projectId/management')
  @ApiEndpoint({
    operationId: 'getProjectManagement',
    status: 200,
    response: projectResponseSchema,
  })
  management(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId: tid, projectId: pid }: z.infer<typeof projectScopeParams>,
  ) {
    return this.projects.get(actor, tid, pid, true);
  }
  @Patch(':projectId')
  @ApiEndpoint({ operationId: 'updateProject', status: 200, response: projectResponseSchema })
  patch(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId: tid, projectId: pid }: z.infer<typeof projectScopeParams>,
    @Body({ schema: projectPatchSchema }) body: z.infer<typeof projectPatchSchema>,
  ) {
    return this.projects.patch(actor, tid, pid, body);
  }
  @Post(':projectId/archive')
  @ApiIdempotencyHeader()
  @ApiEndpoint({ operationId: 'archiveProject', status: 200, response: projectResponseSchema })
  archive(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId: tid, projectId: pid }: z.infer<typeof projectScopeParams>,
    @Body({ schema: versionSchema }) body: z.infer<typeof versionSchema>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.projects.lifecycle(actor, tid, pid, body.version, 'archive', key);
  }
  @Post(':projectId/restore')
  @ApiIdempotencyHeader()
  @ApiEndpoint({ operationId: 'restoreProject', status: 200, response: projectResponseSchema })
  restore(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId: tid, projectId: pid }: z.infer<typeof projectScopeParams>,
    @Body({ schema: versionSchema }) body: z.infer<typeof versionSchema>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.projects.lifecycle(actor, tid, pid, body.version, 'restore', key);
  }
  @Get(':projectId/members')
  @ApiEndpoint({
    operationId: 'listProjectMembers',
    status: 200,
    response: managedMemberListSchema,
  })
  members(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId: tid, projectId: pid }: z.infer<typeof projectScopeParams>,
    @Query({ schema: candidatesSchema }) query: z.infer<typeof candidatesSchema>,
  ) {
    return this.projects.members(actor, tid, pid, query);
  }
  @Get(':projectId/member-candidates')
  @ApiEndpoint({
    operationId: 'listProjectMemberCandidates',
    status: 200,
    response: memberListSchema,
  })
  candidates(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId: tid, projectId: pid }: z.infer<typeof projectScopeParams>,
    @Query({ schema: candidatesSchema }) query: z.infer<typeof candidatesSchema>,
  ) {
    return this.projects.members(actor, tid, pid, query, true);
  }
  @Get(':projectId/member-add-candidates')
  @ApiEndpoint({
    operationId: 'listProjectMemberAddCandidates',
    status: 200,
    response: memberListSchema,
  })
  addCandidates(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId, projectId }: z.infer<typeof projectScopeParams>,
    @Query({ schema: candidatesSchema }) query: z.infer<typeof candidatesSchema>,
  ) {
    return this.projects.addCandidates(actor, tenantId, projectId, query);
  }
  @Post(':projectId/members')
  @ApiIdempotencyHeader()
  @ApiEndpoint({ operationId: 'addProjectMember', status: 200, response: memberResponseSchema })
  add(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId: tid, projectId: pid }: z.infer<typeof projectScopeParams>,
    @Body({ schema: addMemberSchema }) body: z.infer<typeof addMemberSchema>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.projects.addMember(actor, tid, pid, body.userId, key);
  }
  @Patch(':projectId/members/:userId/role')
  @ApiIdempotencyHeader()
  @ApiEndpoint({
    operationId: 'updateProjectMemberRole',
    status: 200,
    response: memberResponseSchema,
  })
  updateMemberRole(
    @CurrentActor() actor: Actor,
    @Param({ schema: memberParams })
    { tenantId, projectId, userId }: z.infer<typeof memberParams>,
    @Body({ schema: memberRoleSchema }) body: z.infer<typeof memberRoleSchema>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.projects.updateMemberRole(actor, tenantId, projectId, userId, body, key);
  }

  @Post(':projectId/leader-transfer')
  @ApiIdempotencyHeader()
  @ApiEndpoint({
    operationId: 'transferProjectLeader',
    status: 200,
    response: projectResponseSchema,
  })
  transfer(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId: tid, projectId: pid }: z.infer<typeof projectScopeParams>,
    @Body({ schema: transferSchema }) body: z.infer<typeof transferSchema>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.projects.transfer(actor, tid, pid, body.targetUserId, body.version, key);
  }
  @Delete(':projectId/members/:userId')
  @ApiIdempotencyHeader()
  @ApiEndpoint({
    operationId: 'removeProjectMember',
    status: 204,
    responseDescription: 'Membership revoked',
  })
  async remove(
    @CurrentActor() actor: Actor,
    @Param({ schema: memberParams })
    { tenantId: tid, projectId: pid, userId: uid }: z.infer<typeof memberParams>,
    @Query({ schema: removeMemberSchema }) query: z.infer<typeof removeMemberSchema>,
    @Headers('idempotency-key') key: string,
  ) {
    await this.projects.remove(actor, tid, pid, uid, query.confirmUnassign ?? false, key);
  }
}
