import {
  Body,
  Controller,
  Get,
  Header,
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
import type { SchemaObject } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { AiBreakdownService } from './ai-breakdown.service.js';
import {
  breakdownBody,
  breakdownResponse,
  confirmBreakdownBody,
  confirmBreakdownResponse,
  breakdownRequestStatus,
  breakdownStreamEvent,
} from './dto/breakdown.dto.js';
@ApiTags('ai-breakdown')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId/requirements/:requirementId')
export class AiBreakdownController {
  constructor(private readonly breakdown: AiBreakdownService) {}
  @Post('breakdown-requests')
  @HttpCode(200)
  @ApiOperation({ operationId: 'generateRequirementBreakdown' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiResponse({ status: 200, standardSchema: breakdownResponse })
  @ApiResponse({ status: 202, standardSchema: breakdownResponse })
  @SerializeOptions({ schema: breakdownResponse })
  async generate(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) pid: string,
    @Param('requirementId', new ParseUUIDPipe({ version: '7' })) id: string,
    @Body({ schema: breakdownBody }) body: z.infer<typeof breakdownBody>,
    @Headers('idempotency-key') key: string,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.breakdown.generate(actor, tid, pid, id, body, key);
    if (result.status === 'processing') reply.code(202);
    return result;
  }
  @Post('breakdown-requests/stream')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store, no-transform')
  @Header('X-Accel-Buffering', 'no')
  @ApiOperation({ operationId: 'streamRequirementBreakdown' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiResponse({
    status: 200,
    description: 'Schema describes each SSE data frame. Preview is provisional.',
    content: {
      'text/event-stream': {
        // Zod OpenAPI output contains objects here; Swagger cannot express JSON Schema boolean types.
        schema: z.toJSONSchema(breakdownStreamEvent, { target: 'openapi-3.0' }) as SchemaObject,
      },
    },
  })
  stream(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) pid: string,
    @Param('requirementId', new ParseUUIDPipe({ version: '7' })) id: string,
    @Body({ schema: breakdownBody }) body: z.infer<typeof breakdownBody>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.breakdown.stream(actor, tid, pid, id, body, key);
  }
  @Get('breakdown-requests/by-key/:key')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ operationId: 'getRequirementBreakdownRequest' })
  @ApiResponse({ status: 200, standardSchema: breakdownRequestStatus })
  @SerializeOptions({ schema: breakdownRequestStatus })
  request(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) pid: string,
    @Param('requirementId', new ParseUUIDPipe({ version: '7' })) id: string,
    @Param('key', { schema: z.string().regex(/^[\x21-\x7e]{1,64}$/) }) key: string,
  ) {
    return this.breakdown.request(actor, tid, pid, id, key);
  }
  @Post('breakdown-requests/:requestId/cancel')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ operationId: 'cancelRequirementBreakdownRequest' })
  @ApiResponse({ status: 200, standardSchema: breakdownRequestStatus })
  @SerializeOptions({ schema: breakdownRequestStatus })
  cancel(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) pid: string,
    @Param('requirementId', new ParseUUIDPipe({ version: '7' })) id: string,
    @Param('requestId', new ParseUUIDPipe({ version: '7' })) requestId: string,
  ) {
    return this.breakdown.cancel(actor, tid, pid, id, requestId);
  }
  @Post('confirm-breakdown')
  @HttpCode(200)
  @ApiOperation({ operationId: 'confirmRequirementBreakdown' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiResponse({ status: 200, standardSchema: confirmBreakdownResponse })
  @SerializeOptions({ schema: confirmBreakdownResponse })
  confirm(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) pid: string,
    @Param('requirementId', new ParseUUIDPipe({ version: '7' })) id: string,
    @Body({ schema: confirmBreakdownBody }) body: z.infer<typeof confirmBreakdownBody>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.breakdown.confirm(actor, tid, pid, id, body, key);
  }
}
