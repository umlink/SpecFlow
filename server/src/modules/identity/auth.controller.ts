import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import {
  REFRESH_COOKIE_NAME,
  REFRESH_TOKEN_TTL_SECONDS,
  AUTH_COOKIE_PATH,
} from './auth.constants.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { CookieWrite } from './cookie-write.decorator.js';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { Body, Controller, Get, Post, Req, Res, Header } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiCookieAuth } from '@nestjs/swagger';
import type { FastifyRequest, FastifyReply } from 'fastify';
import { ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service.js';
import { Public } from './public.js';
import { CurrentActor } from './actor.js';
import type { Actor } from './actor.js';
import type { Environment } from '../../config/environment.js';
import { BusinessError } from '../../common/errors/business-error.js';
import {
  registrationSchema,
  loginSchema,
  refreshSchema,
  changePasswordSchema,
  userSummarySchema,
  authResponseSchema,
  csrfResponseSchema,
  emptyBodySchema,
} from './dto/auth.dto.js';
import type { Registration, Login } from './dto/auth.dto.js';
import { z } from 'zod';

@ApiErrors()
@ApiTags('identity')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService<Environment, true>,
  ) {}
  private cookie(reply: FastifyReply, token: string) {
    reply.setCookie(REFRESH_COOKIE_NAME, token, {
      httpOnly: true,
      secure: new URL(this.config.get('APP_ORIGIN', { infer: true })).protocol === 'https:',
      sameSite: 'strict',
      path: AUTH_COOKIE_PATH,
      maxAge: REFRESH_TOKEN_TTL_SECONDS,
    });
  }
  @Public()
  @Get('csrf')
  @Header('Cache-Control', 'no-store')
  @ApiEndpoint({ operationId: 'getCsrfToken', status: 200, response: csrfResponseSchema })
  csrf(@Res({ passthrough: true }) reply: FastifyReply) {
    if (!this.config.get('CSRF_SECRET', { infer: true }))
      throw new BusinessError(503, commonErrorCodes.DEPENDENCY_UNAVAILABLE);
    return { csrfToken: reply.generateCsrf() };
  }
  @Public()
  @CookieWrite({ rateLimit: { max: 10, timeWindow: 60000 } })
  @Post('register')
  @ApiEndpoint({ operationId: 'registerAccount', status: 200, response: userSummarySchema })
  register(@Body({ schema: registrationSchema }) body: Registration) {
    return this.auth.register(body);
  }
  @Public()
  @CookieWrite({ rateLimit: { max: 60, timeWindow: 60000 } })
  @Post('login')
  @Header('Cache-Control', 'no-store')
  @ApiEndpoint({ operationId: 'loginAccount', status: 200, response: authResponseSchema })
  async login(
    @Body({ schema: loginSchema }) body: Login,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.auth.login(body, request.ip);
    this.cookie(reply, result.refreshToken);
    return result.response;
  }
  @Public()
  @CookieWrite()
  @Post('refresh')
  @Header('Cache-Control', 'no-store')
  @ApiCookieAuth('refreshCookie')
  @ApiEndpoint({ operationId: 'refreshSession', status: 200, response: authResponseSchema })
  async refresh(
    @Body({ schema: refreshSchema }) body: z.infer<typeof refreshSchema>,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.auth.refresh(
      request.cookies[REFRESH_COOKIE_NAME],
      body.tenantId ?? null,
    );
    this.cookie(reply, result.refreshToken);
    return result.response;
  }
  @Public()
  @CookieWrite()
  @Post('logout')
  @ApiEndpoint({
    operationId: 'logoutSession',
    security: [{}, { refreshCookie: [] }],
    description:
      'Revokes and clears the HttpOnly refresh cookie when present; an absent refresh cookie is safe. Origin/CSRF remain required.',
    status: 204,
    responseDescription: 'Current session family revoked.',
  })
  async logout(
    @Body({ schema: emptyBodySchema }) _body: z.infer<typeof emptyBodySchema>,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    await this.auth.logout(request.cookies[REFRESH_COOKIE_NAME]);
    reply.clearCookie(REFRESH_COOKIE_NAME, { path: AUTH_COOKIE_PATH });
  }
  @CookieWrite({ rateLimit: { max: 10, timeWindow: 60000 } })
  @Post('change-password')
  @ApiBearerAuth()
  @Header('Cache-Control', 'no-store')
  @ApiEndpoint({ operationId: 'changePassword', status: 200, response: authResponseSchema })
  async changePassword(
    @CurrentActor() actor: Actor,
    @Body({ schema: changePasswordSchema }) body: z.infer<typeof changePasswordSchema>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.auth.changePassword(actor, body.currentPassword, body.newPassword);
    this.cookie(reply, result.refreshToken);
    return result.response;
  }
}
