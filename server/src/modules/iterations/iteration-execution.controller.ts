import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import { projectItemParams } from '../../common/dto/project-params.dto.js';
import { Body, Controller, Get, Headers, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { IterationExecutionService } from './iteration-execution.service.js';
import { iterationResponseSchema } from './dto/iterations.dto.js';
import * as dto from './dto/iteration-execution.dto.js';

@ApiBearerAuth()
@ApiErrors()
@ApiTags('iterations')
@Controller('tenants/:tenantId/projects/:projectId/iterations/:id')
export class IterationExecutionController {
  constructor(private readonly executions: IterationExecutionService) {}

  @Post('transition')
  @ApiIdempotencyHeader()
  @ApiEndpoint({
    operationId: 'transitionIteration',
    status: 200,
    response: iterationResponseSchema,
  })
  transition(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Body({ schema: dto.executionCommand }) body: z.infer<typeof dto.executionCommand>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.executions.transition(actor, tenantId, projectId, id, body, key);
  }

  @Get('release-preview')
  @ApiEndpoint({
    operationId: 'previewIterationRelease',
    status: 200,
    response: dto.releasePreview,
  })
  preview(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
  ) {
    return this.executions.preview(actor, tenantId, projectId, id);
  }

  @Get('history')
  @ApiEndpoint({ operationId: 'listIterationHistory', status: 200, response: dto.iterationHistory })
  history(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Query({ schema: dto.historyQuery }) query: z.infer<typeof dto.historyQuery>,
  ) {
    return this.executions.history(actor, tenantId, projectId, id, query);
  }

  @Get('burndown')
  @ApiEndpoint({ operationId: 'burndownIteration', status: 200, response: dto.burndownResponse })
  burndown(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
  ) {
    return this.executions.burndown(actor, tenantId, projectId, id);
  }
}
