import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { uuidV7PathSchema } from '../../common/dto/project-params.dto.js';
import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { WorkbenchSearchService } from './workbench-search.service.js';
import {
  workbenchQuerySchema,
  workbenchResponseSchema,
  workbenchOverviewResponseSchema,
  workbenchRequirementsResponseSchema,
  workbenchDefectsResponseSchema,
  workbenchRecentResponseSchema,
  workbenchRecentTasksResponseSchema,
  workbenchRecentRequirementsResponseSchema,
  myTasksQuerySchema,
  myTasksResponseSchema,
  searchQuerySchema,
  searchResponseSchema,
} from './dto/workbench-search.dto.js';

@ApiTags('workbench-search')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId')
export class WorkbenchSearchController {
  constructor(private readonly service: WorkbenchSearchService) {}
  @Get('workbench')
  @ApiEndpoint({ operationId: 'getWorkbench', status: 200, response: workbenchResponseSchema })
  workbench(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
    @Query({ schema: workbenchQuerySchema }) _query: z.infer<typeof workbenchQuerySchema>,
  ) {
    return this.service.workbench(actor, tid);
  }
  @Get('workbench/overview')
  @ApiEndpoint({
    operationId: 'getWorkbenchOverview',
    status: 200,
    response: workbenchOverviewResponseSchema,
  })
  overview(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
    @Query({ schema: workbenchQuerySchema }) _query: z.infer<typeof workbenchQuerySchema>,
  ) {
    return this.service.overview(actor, tid);
  }
  @Get('workbench/requirements')
  @ApiEndpoint({
    operationId: 'getWorkbenchRequirements',
    status: 200,
    response: workbenchRequirementsResponseSchema,
  })
  requirements(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
    @Query({ schema: workbenchQuerySchema }) _query: z.infer<typeof workbenchQuerySchema>,
  ) {
    return this.service.requirements(actor, tid);
  }
  @Get('workbench/defects')
  @ApiEndpoint({
    operationId: 'getWorkbenchDefects',
    status: 200,
    response: workbenchDefectsResponseSchema,
  })
  defects(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
    @Query({ schema: workbenchQuerySchema }) _query: z.infer<typeof workbenchQuerySchema>,
  ) {
    return this.service.defects(actor, tid);
  }
  @Get('workbench/recent')
  @ApiEndpoint({
    operationId: 'getWorkbenchRecent',
    status: 200,
    response: workbenchRecentResponseSchema,
  })
  recent(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
    @Query({ schema: workbenchQuerySchema }) _query: z.infer<typeof workbenchQuerySchema>,
  ) {
    return this.service.recent(actor, tid);
  }
  @Get('workbench/recent/tasks')
  @ApiEndpoint({
    operationId: 'getWorkbenchRecentTasks',
    status: 200,
    response: workbenchRecentTasksResponseSchema,
  })
  recentTasks(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
    @Query({ schema: workbenchQuerySchema }) _query: z.infer<typeof workbenchQuerySchema>,
  ) {
    return this.service.recentTasks(actor, tid);
  }
  @Get('workbench/recent/requirements')
  @ApiEndpoint({
    operationId: 'getWorkbenchRecentRequirements',
    status: 200,
    response: workbenchRecentRequirementsResponseSchema,
  })
  recentRequirements(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
    @Query({ schema: workbenchQuerySchema }) _query: z.infer<typeof workbenchQuerySchema>,
  ) {
    return this.service.recentRequirements(actor, tid);
  }
  @Get('my-tasks')
  @ApiEndpoint({ operationId: 'listMyTasks', status: 200, response: myTasksResponseSchema })
  myTasks(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
    @Query({ schema: myTasksQuerySchema }) query: z.infer<typeof myTasksQuerySchema>,
  ) {
    return this.service.myTasks(actor, tid, query);
  }
  @Get('search')
  @ApiEndpoint({ operationId: 'searchWorkspace', status: 200, response: searchResponseSchema })
  search(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
    @Query({ schema: searchQuerySchema }) query: z.infer<typeof searchQuerySchema>,
  ) {
    return this.service.search(actor, tid, query);
  }
}
