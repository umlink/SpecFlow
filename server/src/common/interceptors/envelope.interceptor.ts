import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { map } from 'rxjs/operators';
import type { Observable } from 'rxjs';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { RAW_RESPONSE } from '../decorators/raw-response.js';

/**
 * Wraps successful JSON bodies as {code,data,message,success,requestId}.
 *
 * This interceptor is registered before StandardSchemaSerializerInterceptor so
 * the serializer still validates the domain payload; the envelope is added last.
 * 204/undefined bodies and StreamableFile responses stay untouched.
 */
@Injectable()
export class EnvelopeInterceptor implements NestInterceptor {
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
    return next.handle().pipe(
      map((body: unknown) => {
        const http = context.switchToHttp();
        const reply = http.getResponse<FastifyReply>();
        const request = http.getRequest<FastifyRequest>();
        if (reply.statusCode === 204 || body === undefined || body instanceof StreamableFile)
          return body;
        return { code: 0, data: body, message: 'OK', success: true, requestId: request.id };
      }),
    );
  }
}
