import { Injectable, NestInterceptor } from '@nestjs/common';
import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { tap } from 'rxjs/operators';
import type { Observable } from 'rxjs';
import { RAW_RESPONSE } from '../decorators/raw-response.js';

/**
 * Keep ordinary POST success responses on the project's 200 contract.
 * Explicit 202/204 and error statuses remain untouched.
 */
@Injectable()
export class CreatedStatusInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (
      this.reflector.getAllAndOverride<boolean>(RAW_RESPONSE, [
        context.getHandler(),
        context.getClass(),
      ])
    ) {
      return next.handle();
    }
    const http = context.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();
    return next.handle().pipe(
      tap(() => {
        if (request.method === 'POST' && reply.statusCode === 201) reply.status(200);
      }),
    );
  }
}
