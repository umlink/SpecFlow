import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { projectScopeParams, projectItemParams } from '../../common/dto/project-params.dto.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { LabelsService } from './labels.service.js';
import * as dto from './labels.dto.js';
@ApiBearerAuth()
@ApiTags('labels')
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId/labels')
export class LabelsController {
  constructor(private readonly labels: LabelsService) {}
  @Get()
  @ApiEndpoint({ operationId: 'listProjectLabels', status: 200, response: dto.labelsResponse })
  list(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId, projectId }: z.infer<typeof projectScopeParams>,
  ) {
    return this.labels.list(actor, tenantId, projectId);
  }
  @Post()
  @ApiIdempotencyHeader()
  @ApiEndpoint({ operationId: 'createProjectLabel', status: 200, response: dto.labelResponse })
  create(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId, projectId }: z.infer<typeof projectScopeParams>,
    @Body({ schema: dto.labelCreate }) body: z.infer<typeof dto.labelCreate>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.labels.create(actor, tenantId, projectId, body, key);
  }
  @Patch(':id')
  @ApiEndpoint({ operationId: 'updateProjectLabel', status: 200, response: dto.labelResponse })
  patch(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Body({ schema: dto.labelPatch }) body: z.infer<typeof dto.labelPatch>,
  ) {
    return this.labels.patch(actor, tenantId, projectId, id, body);
  }
  @Delete(':id')
  @ApiEndpoint({ operationId: 'deleteProjectLabel', status: 204 })
  remove(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Query({ schema: dto.labelDelete }) query: z.infer<typeof dto.labelDelete>,
  ) {
    return this.labels.remove(actor, tenantId, projectId, id, query.version);
  }
}
