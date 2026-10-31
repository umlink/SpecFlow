import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import { projectItemParams, uuidV7PathSchema } from '../../common/dto/project-params.dto.js';
import { Body, Controller, Get, Headers, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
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
  @Post('start')
  @ApiIdempotencyHeader()
  @ApiEndpoint({ operationId: 'startIteration', status: 200, response: iterationResponseSchema })
  start(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Body({ schema: dto.executionCommand }) body: z.infer<typeof dto.executionCommand>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.executions.start(actor, tenantId, projectId, id, 'start', body, key);
  }
  @Post('reopen')
  @ApiIdempotencyHeader()
  @ApiEndpoint({ operationId: 'reopenIteration', status: 200, response: iterationResponseSchema })
  reopen(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Body({ schema: dto.executionCommand }) body: z.infer<typeof dto.executionCommand>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.executions.start(actor, tenantId, projectId, id, 'reopen', body, key);
  }
  @Post('close')
  @ApiIdempotencyHeader()
  @ApiEndpoint({ operationId: 'closeIteration', status: 200, response: dto.closeResponse })
  close(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Body({ schema: dto.closeCommand }) body: z.infer<typeof dto.closeCommand>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.executions.close(actor, tenantId, projectId, id, body, key);
  }
  @Get('close-preview')
  @ApiEndpoint({ operationId: 'previewIteration', status: 200, response: dto.closePreview })
  preview(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
  ) {
    return this.executions.preview(actor, tenantId, projectId, id);
  }
  @Get('closes')
  @ApiEndpoint({ operationId: 'closesIteration', status: 200, response: dto.closeListResponse })
  closes(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Query({ schema: dto.closeListQuery }) query: z.infer<typeof dto.closeListQuery>,
  ) {
    return this.executions.closes(actor, tenantId, projectId, id, query);
  }
  @Get('closes/:seq')
  @ApiEndpoint({ operationId: 'closeDetailIteration', status: 200, response: dto.closeDetail })
  closeDetail(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tenantId: string,
    @Param('projectId', { schema: uuidV7PathSchema }) projectId: string,
    @Param('id', { schema: uuidV7PathSchema }) id: string,
    @Param('seq', new ParseIntPipe()) seq: number,
  ) {
    return this.executions.closeDetail(actor, tenantId, projectId, id, seq);
  }
  @Get('burndown')
  @ApiEndpoint({ operationId: 'burndownIteration', status: 200, response: dto.burndownResponse })
  burndown(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Query({ schema: dto.burndownQuery }) query: z.infer<typeof dto.burndownQuery>,
  ) {
    return this.executions.burndown(actor, tenantId, projectId, id, query);
  }
}
