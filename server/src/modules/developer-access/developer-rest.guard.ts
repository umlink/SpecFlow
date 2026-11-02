import { Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { DeveloperSessionService } from './developer-session.service.js';
@Injectable()
export class DeveloperRestGuard implements CanActivate {
  constructor(private readonly sessions: DeveloperSessionService) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    request.actor = await this.sessions.authenticate(request.headers.authorization);
    return true;
  }
}
