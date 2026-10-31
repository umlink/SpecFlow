import { Header } from '@nestjs/common';
import type { SchemaObject } from '@nestjs/swagger';
import { riskAdviceStreamEvent, generationRequestStatus } from './dto/generation-stream.dto.js';
import { ApiEndpoint, ApiRawEndpoint } from '../../common/decorators/api-endpoint.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import { projectScopeParams, uuidV7PathSchema } from '../../common/dto/project-params.dto.js';
import { Body, Controller, Headers, Param, Post, Res, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { AiRiskAdviceService } from './ai-risk-advice.service.js';
import { riskAdviceBody, riskAdviceResponse } from './dto/risk-advice.dto.js';
const requestParams = projectScopeParams.extend({ requestId: uuidV7PathSchema });
const requestKeyParams = projectScopeParams.extend({
  key: z.string().regex(/^[\x21-\x7e]{1,64}$/),
});
@ApiTags('ai-risk-advice')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId/risk-advice-requests')
export class AiRiskAdviceController {
  constructor(private readonly advice: AiRiskAdviceService) {}
  @Post()
  @ApiEndpoint({ operationId: 'generateRiskAdvice', status: 200, response: riskAdviceResponse })
  @ApiIdempotencyHeader()
  @ApiResponse({ status: 202, standardSchema: riskAdviceResponse })
  async generate(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId: tid, projectId: pid }: z.infer<typeof projectScopeParams>,
    @Body({ schema: riskAdviceBody }) body: z.infer<typeof riskAdviceBody>,
    @Headers('idempotency-key') key: string,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.advice.generate(actor, tid, pid, body, key);
    if (result.status === 'processing') reply.code(202);
    return result;
  }
  @Post('stream')
  @Header('Cache-Control', 'private, no-store, no-transform')
  @Header('X-Accel-Buffering', 'no')
  @ApiIdempotencyHeader()
  @ApiRawEndpoint({
    operationId: 'streamRiskAdvice',
    status: 200,
    response: {
      description: 'Temporary preview frames; only completed results are authoritative.',
      content: {
        'text/event-stream': {
          schema: z.toJSONSchema(riskAdviceStreamEvent, { target: 'openapi-3.0' }) as SchemaObject,
        },
      },
    },
  })
  stream(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId, projectId }: z.infer<typeof projectScopeParams>,
    @Body({ schema: riskAdviceBody }) body: z.infer<typeof riskAdviceBody>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.advice.stream(actor, tenantId, projectId, body, key);
  }
  @Post(':requestId/cancel')
  @ApiEndpoint({
    operationId: 'cancelRiskAdviceRequest',
    status: 200,
    response: generationRequestStatus,
  })
  cancel(
    @CurrentActor() actor: Actor,
    @Param({ schema: requestParams })
    { tenantId, projectId, requestId }: z.infer<typeof requestParams>,
  ) {
    return this.advice.cancel(actor, tenantId, projectId, requestId);
  }

  @Get('by-key/:key')
  @ApiEndpoint({
    operationId: 'getRiskAdviceRequestByKey',
    status: 200,
    response: generationRequestStatus,
  })
  byKey(
    @CurrentActor() actor: Actor,
    @Param({ schema: requestKeyParams })
    { tenantId, projectId, key }: z.infer<typeof requestKeyParams>,
  ) {
    return this.advice.request(actor, tenantId, projectId, { key });
  }
  @Get(':requestId')
  @ApiEndpoint({
    operationId: 'getRiskAdviceRequest',
    status: 200,
    response: generationRequestStatus,
  })
  byId(
    @CurrentActor() actor: Actor,
    @Param({ schema: requestParams })
    { tenantId, projectId, requestId }: z.infer<typeof requestParams>,
  ) {
    return this.advice.request(actor, tenantId, projectId, { id: requestId });
  }
}
