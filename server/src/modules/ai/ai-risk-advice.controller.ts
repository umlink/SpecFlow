import {
  Body,
  Controller,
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
import { AiRiskAdviceService } from './ai-risk-advice.service.js';
import { riskAdviceBody, riskAdviceResponse } from './dto/risk-advice.dto.js';
@ApiTags('ai-risk-advice')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId/risk-advice-requests')
export class AiRiskAdviceController {
  constructor(private readonly advice: AiRiskAdviceService) {}
  @Post()
  @HttpCode(200)
  @ApiOperation({ operationId: 'generateRiskAdvice' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiResponse({ status: 200, standardSchema: riskAdviceResponse })
  @ApiResponse({ status: 202, standardSchema: riskAdviceResponse })
  @SerializeOptions({ schema: riskAdviceResponse })
  async generate(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) pid: string,
    @Body({ schema: riskAdviceBody }) body: z.infer<typeof riskAdviceBody>,
    @Headers('idempotency-key') key: string,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.advice.generate(actor, tid, pid, body, key);
    if (result.status === 'processing') reply.code(202);
    return result;
  }
}
