import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { BusinessError } from '../../common/errors/business-error.js';
import { AuthService } from './auth.service.js';
import { PUBLIC_ROUTE } from './public.js';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (
      this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE, [
        context.getHandler(),
        context.getClass(),
      ])
    )
      return true;
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer '))
      throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    request.actor = await this.auth.authenticate(header.slice(7));
    return true;
  }
}
