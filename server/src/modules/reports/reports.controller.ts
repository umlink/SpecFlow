import {
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Query,
  SerializeOptions,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { ReportsService } from './reports.service.js';
import { reportListQuery, reportListResponse, reportResponseSchema } from './dto/reports.dto.js';
@ApiTags('weekly-reports')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId/weekly-reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}
  @Get()
  @ApiOperation({ operationId: 'listWeeklyReports' })
  @ApiResponse({ status: 200, standardSchema: reportListResponse })
  @SerializeOptions({ schema: reportListResponse })
  list(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) pid: string,
    @Query({ schema: reportListQuery }) query: z.infer<typeof reportListQuery>,
  ) {
    return this.reports.list(actor, tid, pid, query);
  }
  @Get(':reportId')
  @ApiOperation({ operationId: 'getWeeklyReport' })
  @ApiResponse({ status: 200, standardSchema: reportResponseSchema })
  @SerializeOptions({ schema: reportResponseSchema })
  get(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) pid: string,
    @Param('reportId', new ParseUUIDPipe({ version: '7' })) id: string,
  ) {
    return this.reports.get(actor, tid, pid, id);
  }
  @Delete(':reportId')
  @HttpCode(204)
  @ApiOperation({ operationId: 'deleteWeeklyReport' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiResponse({ status: 204, description: 'Report deleted; request key retained.' })
  remove(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) pid: string,
    @Param('reportId', new ParseUUIDPipe({ version: '7' })) id: string,
    @Headers('idempotency-key') key: string,
  ) {
    return this.reports.remove(actor, tid, pid, id, key);
  }
}
