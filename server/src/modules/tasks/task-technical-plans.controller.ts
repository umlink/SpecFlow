import { Body, Controller, Get, Headers, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import { projectItemParams } from '../../common/dto/project-params.dto.js';
import type { ProjectItemParams } from '../../common/dto/project-params.dto.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { TaskTechnicalPlansService } from './task-technical-plans.service.js';
import * as dto from './dto/task-technical-plans.dto.js';
@ApiBearerAuth()
@ApiTags('task-technical-plans')
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId')
export class TaskTechnicalPlansController {
  constructor(private readonly plans: TaskTechnicalPlansService) {}
  @Get('tasks/:id/technical-plan')
  @ApiEndpoint({
    operationId: 'getTaskTechnicalPlan',
    status: 200,
    response: dto.technicalPlanResponse,
  })
  get(@CurrentActor() actor: Actor, @Param({ schema: projectItemParams }) p: ProjectItemParams) {
    return this.plans.get(actor, p.tenantId, p.projectId, p.id);
  }
  @Post('tasks/:id/technical-plan')
  @ApiEndpoint({
    operationId: 'saveTaskTechnicalPlan',
    status: 200,
    response: dto.technicalPlanResponse,
  })
  @ApiIdempotencyHeader()
  save(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams }) p: ProjectItemParams,
    @Body({ schema: dto.saveTechnicalPlan }) body: z.infer<typeof dto.saveTechnicalPlan>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.plans.save(actor, p.tenantId, p.projectId, p.id, body, key);
  }
  @Get('requirements/:id/task-plans')
  @ApiEndpoint({
    operationId: 'listRequirementTaskPlans',
    status: 200,
    response: dto.requirementPlansResponse,
  })
  list(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams }) p: ProjectItemParams,
    @Query({ schema: dto.technicalPlansQuery }) query: z.infer<typeof dto.technicalPlansQuery>,
  ) {
    return this.plans.list(actor, p.tenantId, p.projectId, p.id, query);
  }
}
