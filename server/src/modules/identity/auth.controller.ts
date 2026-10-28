import { CookieWrite } from './cookie-write.decorator.js';
import { RouteConfig } from '@nestjs/platform-fastify';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  Res,
  HttpCode,
  SerializeOptions,
  Header,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags, ApiBearerAuth, ApiCookieAuth } from '@nestjs/swagger';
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
    reply.setCookie('aiflow_refresh', token, {
      httpOnly: true,
      secure: this.config.get('NODE_ENV') === 'production',
      sameSite: 'strict',
      path: '/api/auth',
      maxAge: 7 * 86400,
    });
  }
  @Public()
  @Get('csrf')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ operationId: 'getCsrfToken' })
  @ApiResponse({ status: 200, standardSchema: csrfResponseSchema })
  @SerializeOptions({ schema: csrfResponseSchema })
  csrf(@Res({ passthrough: true }) reply: FastifyReply) {
    if (!this.config.get('CSRF_SECRET', { infer: true }))
      throw new BusinessError(503, 'DEPENDENCY_UNAVAILABLE');
    return { csrfToken: reply.generateCsrf() };
  }
  @Public()
  @CookieWrite()
  @Post('register')
  @RouteConfig({ rateLimit: { max: 10, timeWindow: 60000 } })
  @ApiOperation({ operationId: 'registerAccount' })
  @ApiResponse({ status: 201, standardSchema: userSummarySchema })
  @SerializeOptions({ schema: userSummarySchema })
  register(@Body({ schema: registrationSchema }) body: Registration) {
    return this.auth.register(body);
  }
  @Public()
  @CookieWrite()
  @Post('login')
  @RouteConfig({ rateLimit: { max: 60, timeWindow: 60000 } })
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ operationId: 'loginAccount' })
  @ApiResponse({ status: 200, standardSchema: authResponseSchema })
  @SerializeOptions({ schema: authResponseSchema })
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
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiCookieAuth('refreshCookie')
  @ApiOperation({ operationId: 'refreshSession' })
  @ApiResponse({ status: 200, standardSchema: authResponseSchema })
  @SerializeOptions({ schema: authResponseSchema })
  async refresh(
    @Body({ schema: refreshSchema }) body: z.infer<typeof refreshSchema>,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.auth.refresh(request.cookies.aiflow_refresh, body.tenantId ?? null);
    this.cookie(reply, result.refreshToken);
    return result.response;
  }
  @Public()
  @CookieWrite()
  @Post('logout')
  @HttpCode(204)
  @ApiOperation({
    operationId: 'logoutSession',
    security: [{}, { refreshCookie: [] }],
    description:
      'Revokes and clears the HttpOnly refresh cookie when present; an absent refresh cookie is safe. Origin/CSRF remain required.',
  })
  @ApiResponse({ status: 204, description: 'Current session family revoked.' })
  async logout(
    @Body({ schema: emptyBodySchema }) _body: z.infer<typeof emptyBodySchema>,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    await this.auth.logout(request.cookies.aiflow_refresh);
    reply.clearCookie('aiflow_refresh', { path: '/api/auth' });
  }
  @CookieWrite()
  @Post('change-password')
  @RouteConfig({ rateLimit: { max: 10, timeWindow: 60000 } })
  @HttpCode(200)
  @ApiBearerAuth()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ operationId: 'changePassword' })
  @ApiResponse({ status: 200, standardSchema: authResponseSchema })
  @SerializeOptions({ schema: authResponseSchema })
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
