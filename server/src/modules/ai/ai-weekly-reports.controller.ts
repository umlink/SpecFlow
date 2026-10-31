import { Header } from '@nestjs/common';
import type { SchemaObject } from '@nestjs/swagger';
import { reportStreamEvent } from './dto/generation-stream.dto.js';
import { ApiEndpoint, ApiRawEndpoint } from '../../common/decorators/api-endpoint.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import { projectScopeParams, uuidV7PathSchema } from '../../common/dto/project-params.dto.js';
import { Body, Controller, Get, Headers, Param, Post, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiResponse, ApiTags } from '@nestjs/swagger';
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
const requestKeyParams = projectScopeParams.extend({
  key: z.string().regex(/^[\x21-\x7e]{1,64}$/),
});
const requestParams = projectScopeParams.extend({ requestId: uuidV7PathSchema });
@ApiTags('ai-weekly-reports')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId/weekly-report-requests')
export class AiWeeklyReportsController {
  constructor(private readonly reports: AiWeeklyReportsService) {}
  @Post()
  @ApiEndpoint({
    operationId: 'generateWeeklyReport',
    status: 200,
    response: reportGenerateResponse,
  })
  @ApiIdempotencyHeader()
  @ApiResponse({ status: 202, standardSchema: reportRequestSchema })
  async generate(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId: tid, projectId: pid }: z.infer<typeof projectScopeParams>,
    @Body({ schema: reportGenerateBody }) body: z.infer<typeof reportGenerateBody>,
    @Headers('idempotency-key') key: string,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.reports.generate(actor, tid, pid, body, key);
    if (result.status === 'processing') reply.code(202);
    return result;
  }
  @Get('by-key/:key')
  @ApiEndpoint({
    operationId: 'getWeeklyReportRequestByKey',
    status: 200,
    response: reportRequestSchema,
  })
  byKey(
    @CurrentActor() actor: Actor,
    @Param({ schema: requestKeyParams })
    { tenantId: tid, projectId: pid, key }: z.infer<typeof requestKeyParams>,
  ) {
    return this.reports.request(actor, tid, pid, { key });
  }
  @Get(':requestId')
  @ApiEndpoint({
    operationId: 'getWeeklyReportRequest',
    status: 200,
    response: reportRequestSchema,
  })
  byId(
    @CurrentActor() actor: Actor,
    @Param({ schema: requestParams })
    { tenantId: tid, projectId: pid, requestId: id }: z.infer<typeof requestParams>,
  ) {
    return this.reports.request(actor, tid, pid, { id });
  }
  @Post('stream')
  @Header('Cache-Control', 'private, no-store, no-transform')
  @Header('X-Accel-Buffering', 'no')
  @ApiIdempotencyHeader()
  @ApiRawEndpoint({
    operationId: 'streamWeeklyReport',
    status: 200,
    response: {
      description: 'Temporary preview frames; only completed results are authoritative.',
      content: {
        'text/event-stream': {
          schema: z.toJSONSchema(reportStreamEvent, { target: 'openapi-3.0' }) as SchemaObject,
        },
      },
    },
  })
  stream(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId, projectId }: z.infer<typeof projectScopeParams>,
    @Body({ schema: reportGenerateBody }) body: z.infer<typeof reportGenerateBody>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.reports.stream(actor, tenantId, projectId, body, key);
  }
  @Post(':requestId/cancel')
  @ApiEndpoint({
    operationId: 'cancelWeeklyReportRequest',
    status: 200,
    response: reportRequestSchema,
  })
  cancel(
    @CurrentActor() actor: Actor,
    @Param({ schema: requestParams })
    { tenantId, projectId, requestId }: z.infer<typeof requestParams>,
  ) {
    return this.reports.cancel(actor, tenantId, projectId, requestId);
  }
}
