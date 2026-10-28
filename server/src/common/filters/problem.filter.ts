import { Catch, HttpException, Inject, Injectable } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { fieldValidationSchema } from '../dto/problem.dto.js';
import { isRetryableDbTransactionError } from '../utils/db-transaction.js';
import type { Problem } from '../dto/problem.dto.js';

@Injectable()
@Catch()
export class ProblemFilter implements ExceptionFilter {
  constructor(@Inject(PinoLogger) private readonly logger: PinoLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const request = context.getRequest<FastifyRequest>();
    const response = context.getResponse<FastifyReply>();
    const native = z.object({ statusCode: z.number(), code: z.string() }).safeParse(exception);
    const nativeCsrf = native.success && native.data.code.startsWith('FST_CSRF_');
    const databaseError =
      exception instanceof Prisma.PrismaClientKnownRequestError ||
      exception instanceof Prisma.PrismaClientInitializationError
        ? exception
        : null;
    const databaseCode =
      databaseError && 'code' in databaseError
        ? databaseError.code
        : databaseError && 'errorCode' in databaseError
          ? databaseError.errorCode
          : undefined;
    const queryMetadata =
      databaseError && 'meta' in databaseError
        ? z
            .object({ code: z.union([z.string(), z.number()]).transform(String) })
            .safeParse(databaseError.meta)
        : null;
    const queryTimeout =
      queryMetadata?.success && ['3024', '1317'].includes(queryMetadata.data.code);
    const dependencyFailure =
      typeof databaseCode === 'string' &&
      ['P1001', 'P1002', 'P1008', 'P1017', 'P2024', 'P2028'].includes(databaseCode);
    const integrityFailure =
      isRetryableDbTransactionError(exception) ||
      (typeof databaseCode === 'string' && ['P2002', 'P2003'].includes(databaseCode));
    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : nativeCsrf
          ? 403
          : queryTimeout
            ? 504
            : dependencyFailure
              ? 503
              : integrityFailure
                ? 409
                : 500;
    const business = z
      .object({
        code: z.string().regex(/^[A-Z_]+$/),
        detail: z.string().optional(),
        aiRequestId: z.uuid().optional(),
      })
      .safeParse(exception instanceof HttpException ? exception.getResponse() : undefined);
    const validation = fieldValidationSchema.safeParse(
      exception instanceof HttpException ? exception.getResponse() : undefined,
    );
    const problem: Problem = {
      type: 'about:blank',
      title: status >= 500 ? 'Internal Server Error' : status === 404 ? 'Not Found' : 'Bad Request',
      status,
      detail: business.success
        ? (business.data.detail ?? 'The request was rejected.')
        : status >= 500
          ? 'The request could not be completed.'
          : 'The request was rejected.',
      instance: request.url.split('?')[0] ?? '/',
      code: validation.success
        ? 'FIELD_VALIDATION'
        : business.success
          ? business.data.code
          : queryTimeout
            ? 'QUERY_TIMEOUT'
            : dependencyFailure
              ? 'DEPENDENCY_UNAVAILABLE'
              : integrityFailure
                ? 'STATE_CONFLICT'
                : nativeCsrf
                  ? 'FORBIDDEN'
                  : status === 404
                    ? 'NOT_FOUND'
                    : status >= 500
                      ? 'INTERNAL_ERROR'
                      : ({
                          401: 'AUTH_REQUIRED',
                          403: 'FORBIDDEN',
                          409: 'STATE_CONFLICT',
                          413: 'FILE_TOO_LARGE',
                          415: 'FILE_TYPE_NOT_ALLOWED',
                          429: 'RATE_LIMITED',
                        }[status] ?? 'HTTP_ERROR'),
      requestId: request.id,
    };
    if (business.success && business.data.aiRequestId)
      problem.aiRequestId = business.data.aiRequestId;
    if (validation.success) {
      problem.errors = validation.data.errors;
    }
    if (integrityFailure) {
      this.logger.warn(
        {
          databaseCode,
          nativeCode: queryMetadata?.success ? queryMetadata.data.code : undefined,
          requestId: request.id,
        },
        'Database write conflict',
      );
    }
    if (status >= 500) {
      this.logger.error(
        {
          errorType: exception instanceof Error ? exception.name : 'UnknownError',
          databaseCode: typeof databaseCode === 'string' ? databaseCode : undefined,
          requestId: request.id,
        },
        'Request failed',
      );
    }
    if (status === 429 && !response.hasHeader('Retry-After')) response.header('Retry-After', '60');
    void response.code(status).type('application/problem+json').send(problem);
  }
}
