import { CookieWrite } from '../identity/cookie-write.decorator.js';
import { Body, Controller, Header, HttpCode, Post, SerializeOptions } from '@nestjs/common';
import { RouteConfig } from '@nestjs/platform-fastify';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { Public } from '../identity/public.js';
import { RecoveryService } from './recovery.service.js';
import { resetCompleteSchema, resetLinkSchema, resetRequestSchema } from './dto/recovery.dto.js';
import type { ResetComplete, ResetRequest } from './dto/recovery.dto.js';

@ApiTags('recovery')
@ApiErrors()
@Controller()
export class RecoveryController {
  constructor(private readonly recovery: RecoveryService) {}

  @Post('platform/password-resets')
  @HttpCode(201)
  @ApiBearerAuth()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ operationId: 'issuePasswordReset' })
  @ApiResponse({ status: 201, standardSchema: resetLinkSchema })
  @SerializeOptions({ schema: resetLinkSchema })
  request(@CurrentActor() actor: Actor, @Body({ schema: resetRequestSchema }) body: ResetRequest) {
    return this.recovery.requestReset(actor, body);
  }

  @Public()
  @CookieWrite()
  @Post('auth/password-resets/complete')
  @RouteConfig({ rateLimit: { max: 10, timeWindow: 60000 } })
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ operationId: 'completePasswordReset' })
  @ApiResponse({
    status: 204,
    description: 'Password changed and all previous sessions revoked. Login is required.',
  })
  complete(@Body({ schema: resetCompleteSchema }) body: ResetComplete) {
    return this.recovery.completeReset(body);
  }
}
