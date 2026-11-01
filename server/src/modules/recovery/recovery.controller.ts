import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { CookieWrite } from '../identity/cookie-write.decorator.js';
import { Body, Controller, Header, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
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
  @ApiBearerAuth()
  @Header('Cache-Control', 'no-store')
  @ApiEndpoint({ operationId: 'issuePasswordReset', status: 200, response: resetLinkSchema })
  request(@CurrentActor() actor: Actor, @Body({ schema: resetRequestSchema }) body: ResetRequest) {
    return this.recovery.requestReset(actor, body);
  }

  @Public()
  @CookieWrite({ rateLimit: { max: 10, timeWindow: 60000 } })
  @Post('auth/password-resets/complete')
  @Header('Cache-Control', 'no-store')
  @ApiEndpoint({
    operationId: 'completePasswordReset',
    status: 204,
    responseDescription: 'Password changed and all previous sessions revoked. Login is required.',
  })
  complete(@Body({ schema: resetCompleteSchema }) body: ResetComplete) {
    return this.recovery.completeReset(body);
  }
}
