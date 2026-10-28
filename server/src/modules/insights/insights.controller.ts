import { Controller, Get, Param, ParseUUIDPipe, Query, SerializeOptions } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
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
const uuid = new ParseUUIDPipe({ version: '7' });
@ApiTags('insights')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId')
export class InsightsController {
  constructor(private readonly insights: InsightsService) {}
  @Get('dashboard')
  @ApiOperation({ operationId: 'getProjectDashboard' })
  @ApiResponse({ status: 200, standardSchema: dashboardResponseSchema })
  @SerializeOptions({ schema: dashboardResponseSchema })
  dashboard(
    @CurrentActor() actor: Actor,
    @Param('tenantId', uuid) tid: string,
    @Param('projectId', uuid) pid: string,
    @Query({ schema: dashboardQuerySchema }) query: z.infer<typeof dashboardQuerySchema>,
  ) {
    return this.insights.dashboard(actor, tid, pid, query);
  }
  @Get('risks')
  @ApiOperation({ operationId: 'listProjectRisks' })
  @ApiResponse({ status: 200, standardSchema: riskResponseSchema })
  @SerializeOptions({ schema: riskResponseSchema })
  risks(
    @CurrentActor() actor: Actor,
    @Param('tenantId', uuid) tid: string,
    @Param('projectId', uuid) pid: string,
    @Query({ schema: riskQuerySchema }) query: z.infer<typeof riskQuerySchema>,
  ) {
    return this.insights.risks(actor, tid, pid, query);
  }
}
