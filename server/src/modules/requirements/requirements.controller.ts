import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { projectScopeParams, projectItemParams } from '../../common/dto/project-params.dto.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { RequirementsService } from './requirements.service.js';
import * as dto from './dto/requirements.dto.js';
import { historyQuery, historyResponse } from '../work-items/work-item.dto.js';
@ApiBearerAuth()
@ApiTags('requirements')
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId/requirements')
export class RequirementsController {
  constructor(private readonly requirements: RequirementsService) {}
  @Get('')
  @ApiEndpoint({ operationId: 'listRequirements', status: 200, response: dto.requirementList })
  listRequirements(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId, projectId }: z.infer<typeof projectScopeParams>,
    @Query({ schema: dto.requirementQuery }) query: z.infer<typeof dto.requirementQuery>,
  ) {
    return this.requirements.list(actor, tenantId, projectId, query);
  }
  @Get(':id')
  @ApiEndpoint({ operationId: 'getRequirement', status: 200, response: dto.requirementResponse })
  getRequirement(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
  ) {
    return this.requirements.get(actor, tenantId, projectId, id);
  }
  @Get(':id/task-summary')
  @ApiEndpoint({
    operationId: 'getRequirementTaskSummary',
    status: 200,
    response: dto.requirementTaskSummary,
  })
  taskSummary(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
  ) {
    return this.requirements.taskSummary(actor, tenantId, projectId, id);
  }
  @Post('')
  @ApiEndpoint({ operationId: 'createRequirement', status: 200, response: dto.requirementResponse })
  @ApiIdempotencyHeader()
  createRequirement(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId, projectId }: z.infer<typeof projectScopeParams>,
    @Body({ schema: dto.requirementCreate }) body: z.infer<typeof dto.requirementCreate>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.requirements.create(actor, tenantId, projectId, body, key);
  }
  @Patch(':id')
  @ApiEndpoint({
    operationId: 'updateRequirement',
    status: 200,
    response: dto.requirementUpdateResult,
  })
  updateRequirement(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Body({ schema: dto.requirementPatch }) body: z.infer<typeof dto.requirementPatch>,
  ) {
    return this.requirements.patch(actor, tenantId, projectId, id, body);
  }
  @Get(':id/history')
  @ApiEndpoint({ operationId: 'getRequirementHistory', status: 200, response: historyResponse })
  getRequirementHistory(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Query({ schema: historyQuery }) query: z.infer<typeof historyQuery>,
  ) {
    return this.requirements.history(actor, tenantId, projectId, id, query);
  }
}
