import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import { projectItemParams, projectScopeParams } from '../../common/dto/project-params.dto.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { DefectsService } from './defects.service.js';
import * as dto from './dto/defects.dto.js';

@ApiBearerAuth()
@ApiTags('defects')
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId/defects')
export class DefectsController {
  constructor(private readonly defects: DefectsService) {}

  @Get()
  @ApiEndpoint({ operationId: 'listDefects', status: 200, response: dto.defectList })
  list(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams }) params: z.infer<typeof projectScopeParams>,
    @Query({ schema: dto.defectQuery }) query: z.infer<typeof dto.defectQuery>,
  ) {
    return this.defects.list(actor, params.tenantId, params.projectId, query);
  }

  @Post()
  @ApiIdempotencyHeader()
  @ApiEndpoint({ operationId: 'createDefect', status: 200, response: dto.defectResponse })
  create(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams }) params: z.infer<typeof projectScopeParams>,
    @Body({ schema: dto.defectCreate }) body: z.infer<typeof dto.defectCreate>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.defects.create(actor, params.tenantId, params.projectId, body, key);
  }

  @Get(':id')
  @ApiEndpoint({ operationId: 'getDefect', status: 200, response: dto.defectResponse })
  get(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams }) params: z.infer<typeof projectItemParams>,
  ) {
    return this.defects.get(actor, params.tenantId, params.projectId, params.id);
  }

  @Patch(':id')
  @ApiEndpoint({ operationId: 'updateDefect', status: 200, response: dto.defectResponse })
  patch(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams }) params: z.infer<typeof projectItemParams>,
    @Body({ schema: dto.defectPatch }) body: z.infer<typeof dto.defectPatch>,
  ) {
    return this.defects.patch(actor, params.tenantId, params.projectId, params.id, body);
  }

  @Post(':id/transition')
  @ApiIdempotencyHeader()
  @ApiEndpoint({ operationId: 'transitionDefect', status: 200, response: dto.defectResponse })
  transition(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams }) params: z.infer<typeof projectItemParams>,
    @Body({ schema: dto.defectTransition }) body: z.infer<typeof dto.defectTransition>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.defects.transition(actor, params.tenantId, params.projectId, params.id, body, key);
  }

  @Post(':id/ci-callback')
  @ApiIdempotencyHeader()
  @ApiEndpoint({ operationId: 'reportDefectCiFix', status: 200, response: dto.defectResponse })
  ciCallback(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams }) params: z.infer<typeof projectItemParams>,
    @Body({ schema: dto.defectCiCallback }) body: z.infer<typeof dto.defectCiCallback>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.defects.reportFix(actor, params.tenantId, params.projectId, params.id, body, key);
  }

  @Get(':id/history')
  @ApiEndpoint({ operationId: 'getDefectHistory', status: 200, response: dto.defectHistory })
  history(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams }) params: z.infer<typeof projectItemParams>,
    @Query({
      schema: z.strictObject({
        limit: z.coerce.number().int().min(1).max(100).default(20),
        cursor: z.string().max(2048).optional(),
      }),
    })
    query: { limit: number; cursor?: string },
  ) {
    return this.defects.history(actor, params.tenantId, params.projectId, params.id, query);
  }
}
