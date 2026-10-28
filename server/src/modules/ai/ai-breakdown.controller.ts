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
import { AiBreakdownService } from './ai-breakdown.service.js';
import {
  breakdownBody,
  breakdownResponse,
  confirmBreakdownBody,
  confirmBreakdownResponse,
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
