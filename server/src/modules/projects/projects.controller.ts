import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  SerializeOptions,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags, ApiHeader, ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { ProjectsService } from './projects.service.js';
import {
  projectCreateSchema,
  projectPatchSchema,
  versionSchema,
  transferSchema,
  addMemberSchema,
  removeMemberSchema,
  listSchema,
  candidatesSchema,
  projectResponseSchema,
  projectListSchema,
  memberResponseSchema,
  memberListSchema,
} from './dto/projects.dto.js';

@ApiTags('projects')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId/projects')
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Post()
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiOperation({ operationId: 'createProject' })
  @ApiResponse({ status: 201, standardSchema: projectResponseSchema })
  @SerializeOptions({ schema: projectResponseSchema })
  create(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Body({ schema: projectCreateSchema }) body: z.infer<typeof projectCreateSchema>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.projects.create(actor, tid, body, key);
  }
  @Get()
  @ApiOperation({ operationId: 'listProjects' })
  @ApiResponse({ status: 200, standardSchema: projectListSchema })
  @SerializeOptions({ schema: projectListSchema })
  list(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Query({ schema: listSchema }) query: z.infer<typeof listSchema>,
  ) {
    return this.projects.list(actor, tid, query);
  }
  @Get(':projectId')
  @ApiOperation({ operationId: 'getProject' })
  @ApiResponse({ status: 200, standardSchema: projectResponseSchema })
  @SerializeOptions({ schema: projectResponseSchema })
  get(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) pid: string,
  ) {
    return this.projects.get(actor, tid, pid);
  }
  @Get(':projectId/management')
  @ApiOperation({ operationId: 'getProjectManagement' })
  @ApiResponse({ status: 200, standardSchema: projectResponseSchema })
  @SerializeOptions({ schema: projectResponseSchema })
  management(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) pid: string,
  ) {
    return this.projects.get(actor, tid, pid, true);
  }
  @Patch(':projectId')
  @ApiOperation({ operationId: 'updateProject' })
  @ApiResponse({ status: 200, standardSchema: projectResponseSchema })
  @SerializeOptions({ schema: projectResponseSchema })
  patch(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) pid: string,
    @Body({ schema: projectPatchSchema }) body: z.infer<typeof projectPatchSchema>,
  ) {
    return this.projects.patch(actor, tid, pid, body);
  }
  @Post(':projectId/archive')
  @HttpCode(200)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiOperation({ operationId: 'archiveProject' })
  @ApiResponse({ status: 200, standardSchema: projectResponseSchema })
  @SerializeOptions({ schema: projectResponseSchema })
  archive(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) pid: string,
    @Body({ schema: versionSchema }) body: z.infer<typeof versionSchema>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.projects.lifecycle(actor, tid, pid, body.version, 'archive', key);
  }
  @Post(':projectId/restore')
  @HttpCode(200)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiOperation({ operationId: 'restoreProject' })
  @ApiResponse({ status: 200, standardSchema: projectResponseSchema })
  @SerializeOptions({ schema: projectResponseSchema })
  restore(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) pid: string,
    @Body({ schema: versionSchema }) body: z.infer<typeof versionSchema>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.projects.lifecycle(actor, tid, pid, body.version, 'restore', key);
  }
  @Get(':projectId/members')
  @ApiOperation({ operationId: 'listProjectMembers' })
  @ApiResponse({ status: 200, standardSchema: memberListSchema })
  @SerializeOptions({ schema: memberListSchema })
  members(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) pid: string,
    @Query({ schema: candidatesSchema }) query: z.infer<typeof candidatesSchema>,
  ) {
    return this.projects.members(actor, tid, pid, query);
  }
  @Get(':projectId/member-candidates')
  @ApiOperation({ operationId: 'listProjectMemberCandidates' })
  @ApiResponse({ status: 200, standardSchema: memberListSchema })
  @SerializeOptions({ schema: memberListSchema })
  candidates(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) pid: string,
    @Query({ schema: candidatesSchema }) query: z.infer<typeof candidatesSchema>,
  ) {
    return this.projects.members(actor, tid, pid, query, true);
  }
  @Post(':projectId/members')
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiOperation({ operationId: 'addProjectMember' })
  @ApiResponse({ status: 201, standardSchema: memberResponseSchema })
  @SerializeOptions({ schema: memberResponseSchema })
  add(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) pid: string,
    @Body({ schema: addMemberSchema }) body: z.infer<typeof addMemberSchema>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.projects.addMember(actor, tid, pid, body.userId, key);
  }
  @Post(':projectId/leader-transfer')
  @HttpCode(200)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiOperation({ operationId: 'transferProjectLeader' })
  @ApiResponse({ status: 200, standardSchema: projectResponseSchema })
  @SerializeOptions({ schema: projectResponseSchema })
  transfer(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) pid: string,
    @Body({ schema: transferSchema }) body: z.infer<typeof transferSchema>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.projects.transfer(actor, tid, pid, body.targetUserId, body.version, key);
  }
  @Delete(':projectId/members/:userId')
  @HttpCode(204)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiOperation({ operationId: 'removeProjectMember' })
  @ApiResponse({ status: 204, description: 'Membership revoked' })
  async remove(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) pid: string,
    @Param('userId', new ParseUUIDPipe({ version: '7' })) uid: string,
    @Query({ schema: removeMemberSchema }) query: z.infer<typeof removeMemberSchema>,
    @Headers('idempotency-key') key: string,
  ) {
    await this.projects.remove(actor, tid, pid, uid, query.confirmUnassign ?? false, key);
  }
}
