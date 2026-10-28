import { Controller, Get, Param, ParseUUIDPipe, Query, SerializeOptions } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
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
const uuid = new ParseUUIDPipe({ version: '7' });
@ApiTags('workbench-search')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId')
export class WorkbenchSearchController {
  constructor(private readonly service: WorkbenchSearchService) {}
  @Get('workbench')
  @ApiOperation({ operationId: 'getWorkbench' })
  @ApiResponse({ status: 200, standardSchema: workbenchResponseSchema })
  @SerializeOptions({ schema: workbenchResponseSchema })
  workbench(
    @CurrentActor() actor: Actor,
    @Param('tenantId', uuid) tid: string,
    @Query({ schema: workbenchQuerySchema }) _query: z.infer<typeof workbenchQuerySchema>,
  ) {
    return this.service.workbench(actor, tid);
  }
  @Get('my-tasks')
  @ApiOperation({ operationId: 'listMyTasks' })
  @ApiResponse({ status: 200, standardSchema: myTasksResponseSchema })
  @SerializeOptions({ schema: myTasksResponseSchema })
  myTasks(
    @CurrentActor() actor: Actor,
    @Param('tenantId', uuid) tid: string,
    @Query({ schema: myTasksQuerySchema }) query: z.infer<typeof myTasksQuerySchema>,
  ) {
    return this.service.myTasks(actor, tid, query);
  }
  @Get('search')
  @ApiOperation({ operationId: 'searchWorkspace' })
  @ApiResponse({ status: 200, standardSchema: searchResponseSchema })
  @SerializeOptions({ schema: searchResponseSchema })
  search(
    @CurrentActor() actor: Actor,
    @Param('tenantId', uuid) tid: string,
    @Query({ schema: searchQuerySchema }) query: z.infer<typeof searchQuerySchema>,
  ) {
    return this.service.search(actor, tid, query);
  }
}
