import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { projectScopeParams } from '../../common/dto/project-params.dto.js';
import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { InsightsService } from './insights.service.js';
import {
  dashboardQuerySchema,
  dashboardResponseSchema,
  riskQuerySchema,
  riskResponseSchema,
} from './dto/insights.dto.js';

@ApiTags('insights')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId')
export class InsightsController {
  constructor(private readonly insights: InsightsService) {}
  @Get('dashboard')
  @ApiEndpoint({
    operationId: 'getProjectDashboard',
    status: 200,
    response: dashboardResponseSchema,
  })
  dashboard(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId: tid, projectId: pid }: z.infer<typeof projectScopeParams>,
    @Query({ schema: dashboardQuerySchema }) query: z.infer<typeof dashboardQuerySchema>,
  ) {
    return this.insights.dashboard(actor, tid, pid, query);
  }
  @Get('risks')
  @ApiEndpoint({ operationId: 'listProjectRisks', status: 200, response: riskResponseSchema })
  risks(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId: tid, projectId: pid }: z.infer<typeof projectScopeParams>,
    @Query({ schema: riskQuerySchema }) query: z.infer<typeof riskQuerySchema>,
  ) {
    return this.insights.risks(actor, tid, pid, query);
  }
}
