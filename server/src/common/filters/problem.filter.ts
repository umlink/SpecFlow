import { Catch, HttpException, Inject, Injectable } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { PinoLogger } from 'nestjs-pino';
import { fieldValidationSchema } from '../dto/problem.dto.js';
import type { Problem } from '../dto/problem.dto.js';

@Injectable()
@Catch()
export class ProblemFilter implements ExceptionFilter {
  constructor(@Inject(PinoLogger) private readonly logger: PinoLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const request = context.getRequest<FastifyRequest>();
    const response = context.getResponse<FastifyReply>();
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    const validation = fieldValidationSchema.safeParse(
      exception instanceof HttpException ? exception.getResponse() : undefined,
    );
    const problem: Problem = {
      type: 'about:blank',
      title: status >= 500 ? 'Internal Server Error' : status === 404 ? 'Not Found' : 'Bad Request',
      status,
      detail: status >= 500 ? 'The request could not be completed.' : 'The request was rejected.',
      instance: request.url.split('?')[0] ?? '/',
      code: validation.success
        ? 'FIELD_VALIDATION'
        : status === 404
          ? 'NOT_FOUND'
          : status >= 500
            ? 'INTERNAL_ERROR'
            : 'HTTP_ERROR',
      requestId: request.id,
    };
    if (validation.success) {
      problem.errors = validation.data.errors;
    }
    if (status >= 500) {
      this.logger.error({ err: exception, requestId: request.id }, 'Request failed');
    }
    void response.code(status).type('application/problem+json').send(problem);
  }
}
