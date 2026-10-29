import { commonErrorCodes } from '../errors/error-codes.js';
import { Catch, HttpException, Inject, Injectable } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import { nativeDbErrorCode, isDbQueryTimeout } from '../utils/db-errors.js';
import { Prisma } from '@prisma/client';
import { fieldValidationSchema } from '../dto/problem.dto.js';
import { isRetryableDbTransactionError } from '../utils/db-transaction.js';
import type { Problem } from '../dto/problem.dto.js';

const httpProblemCodes: Readonly<Partial<Record<number, string>>> = {
  401: commonErrorCodes.AUTH_REQUIRED,
  403: commonErrorCodes.FORBIDDEN,
  404: commonErrorCodes.NOT_FOUND,
  409: commonErrorCodes.STATE_CONFLICT,
  413: 'FILE_TOO_LARGE',
  415: 'FILE_TYPE_NOT_ALLOWED',
  429: commonErrorCodes.RATE_LIMITED,
};

type FailureCauses = {
  nativeCsrf: boolean;
  queryTimeout: boolean;
  dependencyFailure: boolean;
  integrityFailure: boolean;
};

function getProblemStatus(exception: unknown, causes: FailureCauses): number {
  if (exception instanceof HttpException) return exception.getStatus();
  if (causes.nativeCsrf) return 403;
  if (causes.queryTimeout) return 504;
  if (causes.dependencyFailure) return 503;
  if (causes.integrityFailure) return 409;
  return 500;
}

function getProblemCode(status: number, causes: FailureCauses): string {
  if (causes.queryTimeout) return 'QUERY_TIMEOUT';
  if (causes.dependencyFailure) return commonErrorCodes.DEPENDENCY_UNAVAILABLE;
  if (causes.integrityFailure) return commonErrorCodes.STATE_CONFLICT;
  if (causes.nativeCsrf) return commonErrorCodes.FORBIDDEN;
  if (status >= 500) return commonErrorCodes.INTERNAL_ERROR;
  return httpProblemCodes[status] ?? commonErrorCodes.HTTP_ERROR;
}

function getProblemTitle(status: number): string {
  if (status >= 500) return 'Internal Server Error';
  if (status === 404) return 'Not Found';
  return 'Bad Request';
}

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
    let databaseCode: string | undefined;
    const nativeCode = nativeDbErrorCode(exception);
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      databaseCode = exception.code;
    } else if (exception instanceof Prisma.PrismaClientInitializationError) {
      databaseCode = exception.errorCode;
    }
    const queryTimeout = isDbQueryTimeout(exception);
    const dependencyFailure =
      typeof databaseCode === 'string' &&
      ['P1001', 'P1002', 'P1008', 'P1017', 'P2024', 'P2028'].includes(databaseCode);
    const integrityFailure =
      isRetryableDbTransactionError(exception) ||
      (typeof databaseCode === 'string' && ['P2002', 'P2003'].includes(databaseCode));
    const causes = { nativeCsrf, queryTimeout, dependencyFailure, integrityFailure };
    const status = getProblemStatus(exception, causes);
    const exceptionResponse =
      exception instanceof HttpException ? exception.getResponse() : undefined;
    const business = z
      .object({
        code: z.string().regex(/^[A-Z_]+$/),
        detail: z.string().optional(),
        aiRequestId: z.uuid().optional(),
      })
      .safeParse(exceptionResponse);
    const validation = fieldValidationSchema.safeParse(exceptionResponse);
    let code = getProblemCode(status, causes);
    let detail =
      status >= 500 ? 'The request could not be completed.' : 'The request was rejected.';
    if (business.success) {
      code = business.data.code;
      detail = business.data.detail ?? 'The request was rejected.';
    }
    if (validation.success) code = commonErrorCodes.FIELD_VALIDATION;

    const problem: Problem = {
      type: 'about:blank',
      title: getProblemTitle(status),
      status,
      detail,
      instance: request.url.split('?')[0] ?? '/',
      code,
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
          nativeCode,
          requestId: request.id,
        },
        'Database write conflict',
      );
    }
    if (status >= 500) {
      this.logger.error(
        {
          errorType: exception instanceof Error ? exception.name : 'UnknownError',
          databaseCode,
          requestId: request.id,
        },
        'Request failed',
      );
    }
    if (status === 429 && !response.hasHeader('Retry-After')) response.header('Retry-After', '60');
    void response.code(status).type('application/problem+json').send(problem);
  }
}
