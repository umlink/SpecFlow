import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { projectScopeParams, projectItemParams } from '../../common/dto/project-params.dto.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { IterationsService } from './iterations.service.js';
import * as dto from './dto/iterations.dto.js';
@ApiBearerAuth()
@ApiTags('iterations')
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId/iterations')
export class IterationsController {
  constructor(private readonly iterations: IterationsService) {}
  @Get('')
  @ApiEndpoint({ operationId: 'listIterations', status: 200, response: dto.iterationListResponse })
  listIterations(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId, projectId }: z.infer<typeof projectScopeParams>,
    @Query({ schema: dto.iterationListQuery }) query: z.infer<typeof dto.iterationListQuery>,
  ) {
    return this.iterations.list(actor, tenantId, projectId, query);
  }
  @Get('names')
  @ApiEndpoint({
    operationId: 'listIterationNames',
    status: 200,
    response: dto.iterationNamesResponse,
  })
  names(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId, projectId }: z.infer<typeof projectScopeParams>,
  ) {
    return this.iterations.names(actor, tenantId, projectId);
  }
  @Get(':id')
  @ApiEndpoint({ operationId: 'getIteration', status: 200, response: dto.iterationResponseSchema })
  getIteration(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
  ) {
    return this.iterations.get(actor, tenantId, projectId, id);
  }
  @Post('')
  @ApiEndpoint({
    operationId: 'createIteration',
    status: 200,
    response: dto.iterationResponseSchema,
  })
  @ApiIdempotencyHeader()
  createIteration(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId, projectId }: z.infer<typeof projectScopeParams>,
    @Body({ schema: dto.iterationCreateSchema }) body: z.infer<typeof dto.iterationCreateSchema>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.iterations.create(actor, tenantId, projectId, body, key);
  }
  @Patch(':id')
  @ApiEndpoint({
    operationId: 'updateIteration',
    status: 200,
    response: dto.iterationResponseSchema,
  })
  updateIteration(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Body({ schema: dto.iterationPatchSchema }) body: z.infer<typeof dto.iterationPatchSchema>,
  ) {
    return this.iterations.patch(actor, tenantId, projectId, id, body);
  }
  @Delete(':id')
  @ApiEndpoint({ operationId: 'deleteIteration', status: 204 })
  @ApiIdempotencyHeader()
  deleteIteration(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Query({ schema: dto.iterationDeleteQuery }) query: z.infer<typeof dto.iterationDeleteQuery>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.iterations.remove(actor, tenantId, projectId, id, query.version, key);
  }
}
