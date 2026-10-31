import { ApiEndpoint, ApiRawEndpoint } from '../../common/decorators/api-endpoint.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import { requirementScopeParams, uuidV7PathSchema } from '../../common/dto/project-params.dto.js';
import { Body, Controller, Get, Header, Headers, Param, Post, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiResponse, ApiTags } from '@nestjs/swagger';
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
const requestKeyParams = requirementScopeParams.extend({
  key: z.string().regex(/^[\x21-\x7e]{1,64}$/),
});
const requestParams = requirementScopeParams.extend({ requestId: uuidV7PathSchema });
@ApiTags('ai-breakdown')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId/requirements/:requirementId')
export class AiBreakdownController {
  constructor(private readonly breakdown: AiBreakdownService) {}
  @Post('breakdown-requests')
  @ApiEndpoint({
    operationId: 'generateRequirementBreakdown',
    status: 200,
    response: breakdownResponse,
  })
  @ApiIdempotencyHeader()
  @ApiResponse({ status: 202, standardSchema: breakdownResponse })
  async generate(
    @CurrentActor() actor: Actor,
    @Param({ schema: requirementScopeParams })
    { tenantId: tid, projectId: pid, requirementId: id }: z.infer<typeof requirementScopeParams>,
    @Body({ schema: breakdownBody }) body: z.infer<typeof breakdownBody>,
    @Headers('idempotency-key') key: string,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.breakdown.generate(actor, tid, pid, id, body, key);
    if (result.status === 'processing') reply.code(202);
    return result;
  }
  @Post('breakdown-requests/stream')
  @Header('Cache-Control', 'private, no-store, no-transform')
  @Header('X-Accel-Buffering', 'no')
  @ApiRawEndpoint({
    operationId: 'streamRequirementBreakdown',
    status: 200,
    response: {
      description: 'Schema describes each SSE data frame. Preview is provisional.',
      content: {
        'text/event-stream': {
          // Zod OpenAPI output contains objects here; Swagger cannot express JSON Schema boolean types.
          schema: z.toJSONSchema(breakdownStreamEvent, { target: 'openapi-3.0' }) as SchemaObject,
        },
      },
    },
  })
  @ApiIdempotencyHeader()
  stream(
    @CurrentActor() actor: Actor,
    @Param({ schema: requirementScopeParams })
    { tenantId: tid, projectId: pid, requirementId: id }: z.infer<typeof requirementScopeParams>,
    @Body({ schema: breakdownBody }) body: z.infer<typeof breakdownBody>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.breakdown.stream(actor, tid, pid, id, body, key);
  }
  @Get('breakdown-requests/by-key/:key')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'getRequirementBreakdownRequest',
    status: 200,
    response: breakdownRequestStatus,
  })
  request(
    @CurrentActor() actor: Actor,
    @Param({ schema: requestKeyParams })
    { tenantId: tid, projectId: pid, requirementId: id, key }: z.infer<typeof requestKeyParams>,
  ) {
    return this.breakdown.request(actor, tid, pid, id, key);
  }
  @Post('breakdown-requests/:requestId/cancel')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'cancelRequirementBreakdownRequest',
    status: 200,
    response: breakdownRequestStatus,
  })
  cancel(
    @CurrentActor() actor: Actor,
    @Param({ schema: requestParams })
    { tenantId: tid, projectId: pid, requirementId: id, requestId }: z.infer<typeof requestParams>,
  ) {
    return this.breakdown.cancel(actor, tid, pid, id, requestId);
  }
  @Post('confirm-breakdown')
  @ApiEndpoint({
    operationId: 'confirmRequirementBreakdown',
    status: 200,
    response: confirmBreakdownResponse,
  })
  @ApiIdempotencyHeader()
  confirm(
    @CurrentActor() actor: Actor,
    @Param({ schema: requirementScopeParams })
    { tenantId: tid, projectId: pid, requirementId: id }: z.infer<typeof requirementScopeParams>,
    @Body({ schema: confirmBreakdownBody }) body: z.infer<typeof confirmBreakdownBody>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.breakdown.confirm(actor, tid, pid, id, body, key);
  }
}
