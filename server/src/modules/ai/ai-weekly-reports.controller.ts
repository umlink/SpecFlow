import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  SerializeOptions,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import {
  reportGenerateBody,
  reportGenerateResponse,
  reportRequestSchema,
} from '../reports/dto/reports.dto.js';
import { AiWeeklyReportsService } from './ai-weekly-reports.service.js';
@ApiTags('ai-weekly-reports')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId/weekly-report-requests')
export class AiWeeklyReportsController {
  constructor(private readonly reports: AiWeeklyReportsService) {}
  @Post()
  @HttpCode(200)
  @ApiOperation({ operationId: 'generateWeeklyReport' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiResponse({ status: 200, standardSchema: reportGenerateResponse })
  @ApiResponse({ status: 202, standardSchema: reportRequestSchema })
  @SerializeOptions({ schema: reportGenerateResponse })
  async generate(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) pid: string,
    @Body({ schema: reportGenerateBody }) body: z.infer<typeof reportGenerateBody>,
    @Headers('idempotency-key') key: string,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.reports.generate(actor, tid, pid, body, key);
    if (result.status === 'processing') reply.code(202);
    return result;
  }
  @Get('by-key/:key')
  @ApiOperation({ operationId: 'getWeeklyReportRequestByKey' })
  @ApiResponse({ status: 200, standardSchema: reportRequestSchema })
  @SerializeOptions({ schema: reportRequestSchema })
  byKey(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) pid: string,
    @Param('key', { schema: z.string().regex(/^[\x21-\x7e]{1,64}$/) }) key: string,
  ) {
    return this.reports.request(actor, tid, pid, { key });
  }
  @Get(':requestId')
  @ApiOperation({ operationId: 'getWeeklyReportRequest' })
  @ApiResponse({ status: 200, standardSchema: reportRequestSchema })
  @SerializeOptions({ schema: reportRequestSchema })
  byId(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) pid: string,
    @Param('requestId', new ParseUUIDPipe({ version: '7' })) id: string,
  ) {
    return this.reports.request(actor, tid, pid, { id });
  }
}
