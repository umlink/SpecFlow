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
