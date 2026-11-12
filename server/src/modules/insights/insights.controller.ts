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
  overviewQuerySchema,
  overviewResponseSchema,
  overviewPageQuerySchema,
  overviewDelayQuerySchema,
  overviewWorkloadSchema,
  overviewDelaysSchema,
  overviewTasksSchema,
} from './dto/project-overview.dto.js';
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
  @Get('overview')
  @ApiEndpoint({ operationId: 'getProjectOverview', status: 200, response: overviewResponseSchema })
  overview(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId, projectId }: z.infer<typeof projectScopeParams>,
    @Query({ schema: overviewQuerySchema }) query: z.infer<typeof overviewQuerySchema>,
  ) {
    return this.insights.overview(actor, tenantId, projectId, query);
  }
  @Get('overview/workload')
  @ApiEndpoint({
    operationId: 'getProjectOverviewWorkload',
    status: 200,
    response: overviewWorkloadSchema,
  })
  overviewWorkload(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId, projectId }: z.infer<typeof projectScopeParams>,
    @Query({ schema: overviewPageQuerySchema }) query: z.infer<typeof overviewPageQuerySchema>,
  ) {
    return this.insights.overviewWorkload(actor, tenantId, projectId, query);
  }
  @Get('overview/iteration-delays')
  @ApiEndpoint({
    operationId: 'getProjectOverviewDelays',
    status: 200,
    response: overviewDelaysSchema,
  })
  overviewDelays(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId, projectId }: z.infer<typeof projectScopeParams>,
    @Query({ schema: overviewDelayQuerySchema }) query: z.infer<typeof overviewDelayQuerySchema>,
  ) {
    return this.insights.overviewDelays(actor, tenantId, projectId, query);
  }
  @Get('overview/blocked-tasks')
  @ApiEndpoint({
    operationId: 'getProjectOverviewBlockedTasks',
    status: 200,
    response: overviewTasksSchema,
  })
  overviewBlockedTasks(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId, projectId }: z.infer<typeof projectScopeParams>,
    @Query({ schema: overviewPageQuerySchema }) query: z.infer<typeof overviewPageQuerySchema>,
  ) {
    return this.insights.overviewTasks(actor, tenantId, projectId, query, 'blocked');
  }
  @Get('overview/overdue-tasks')
  @ApiEndpoint({
    operationId: 'getProjectOverviewOverdueTasks',
    status: 200,
    response: overviewTasksSchema,
  })
  overviewOverdueTasks(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId, projectId }: z.infer<typeof projectScopeParams>,
    @Query({ schema: overviewPageQuerySchema }) query: z.infer<typeof overviewPageQuerySchema>,
  ) {
    return this.insights.overviewTasks(actor, tenantId, projectId, query, 'overdue');
  }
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
