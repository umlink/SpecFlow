import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { projectScopeParams, uuidV7PathSchema } from '../../common/dto/project-params.dto.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import { Controller, Delete, Get, Headers, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { ReportsService } from './reports.service.js';
import { reportListQuery, reportListResponse, reportResponseSchema } from './dto/reports.dto.js';
const reportParams = projectScopeParams.extend({ reportId: uuidV7PathSchema });
@ApiTags('weekly-reports')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId/weekly-reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}
  @Get()
  @ApiEndpoint({ operationId: 'listWeeklyReports', status: 200, response: reportListResponse })
  list(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId: tid, projectId: pid }: z.infer<typeof projectScopeParams>,
    @Query({ schema: reportListQuery }) query: z.infer<typeof reportListQuery>,
  ) {
    return this.reports.list(actor, tid, pid, query);
  }
  @Get(':reportId')
  @ApiEndpoint({ operationId: 'getWeeklyReport', status: 200, response: reportResponseSchema })
  get(
    @CurrentActor() actor: Actor,
    @Param({ schema: reportParams })
    { tenantId: tid, projectId: pid, reportId: id }: z.infer<typeof reportParams>,
  ) {
    return this.reports.get(actor, tid, pid, id);
  }
  @Delete(':reportId')
  @ApiEndpoint({
    operationId: 'deleteWeeklyReport',
    status: 204,
    responseDescription: 'Report deleted; request key retained.',
  })
  @ApiIdempotencyHeader()
  remove(
    @CurrentActor() actor: Actor,
    @Param({ schema: reportParams })
    { tenantId: tid, projectId: pid, reportId: id }: z.infer<typeof reportParams>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.reports.remove(actor, tid, pid, id, key);
  }
}
