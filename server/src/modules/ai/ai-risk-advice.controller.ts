import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import { projectScopeParams } from '../../common/dto/project-params.dto.js';
import { Body, Controller, Headers, Param, Post, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { AiRiskAdviceService } from './ai-risk-advice.service.js';
import { riskAdviceBody, riskAdviceResponse } from './dto/risk-advice.dto.js';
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
}
