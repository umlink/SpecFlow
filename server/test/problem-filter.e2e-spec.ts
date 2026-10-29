import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Controller, Get, HttpException, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import type { FastifyReply } from 'fastify';
import { LoggerModule, PinoLogger } from 'nestjs-pino';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { problemSchema } from '../src/common/dto/problem.dto.js';
import { ProblemFilter } from '../src/common/filters/problem.filter.js';

// Fault injection through real HTTP handling; no database or external service is used.
let exception: unknown;

@Controller('problem-probe')
class ProbeController {
  @Get()
  fail(): never {
    throw exception;
  }

  @Get('existing-retry-after')
  failWithRetryAfter(@Res({ passthrough: true }) reply: FastifyReply): never {
    reply.header('Retry-After', '120');
    throw exception;
  }
}

function databaseError(code: string, nativeCode?: string | number) {
  return new Prisma.PrismaClientKnownRequestError('Private SQL and parameters', {
    code,
    clientVersion: '6.19.3',
    ...(nativeCode === undefined ? {} : { meta: { code: nativeCode } }),
  });
}

describe('ProblemFilter HTTP contract', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [LoggerModule.forRoot({ pinoHttp: { level: 'silent', autoLogging: false } })],
      controllers: [ProbeController],
      providers: [
        { provide: ConfigService, useValue: new ConfigService({ NODE_ENV: 'test' }) },
        { provide: APP_FILTER, useClass: ProblemFilter },
      ],
    }).compile();
    app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
      logger: false,
    });
    await setupApp(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app.close();
  });

  async function reject(error: unknown, path = '') {
    exception = error;
    const response = await app.inject({
      method: 'GET',
      url: `/api/problem-probe${path}?private=secret`,
    });
    expect(response.headers['content-type']).toContain('application/problem+json');
    const problem = problemSchema.parse(response.json<unknown>());
    expect(problem.requestId).not.toBe('');
    expect(problem.instance).toBe(`/api/problem-probe${path}`);
    expect(problem.status).toBe(response.statusCode);
    expect(response.body).not.toContain('secret');
    expect(response.body).not.toContain('Private SQL');
    return { response, problem };
  }

  it.each([
    [400, 'HTTP_ERROR', 'Bad Request'],
    [401, 'AUTH_REQUIRED', 'Bad Request'],
    [403, 'FORBIDDEN', 'Bad Request'],
    [404, 'NOT_FOUND', 'Not Found'],
    [409, 'STATE_CONFLICT', 'Bad Request'],
    [413, 'FILE_TOO_LARGE', 'Bad Request'],
    [415, 'FILE_TYPE_NOT_ALLOWED', 'Bad Request'],
    [422, 'HTTP_ERROR', 'Bad Request'],
    [429, 'RATE_LIMITED', 'Bad Request'],
    [503, 'INTERNAL_ERROR', 'Internal Server Error'],
  ])('preserves HTTP %i fallback code and title', async (status, code, title) => {
    const { problem } = await reject(new HttpException('Private SQL and parameters', status));
    expect(problem).toMatchObject({ status, code, title });
    expect(problem.detail).toBe(
      status >= 500 ? 'The request could not be completed.' : 'The request was rejected.',
    );
  });

  it.each([
    ['P2010', '3024', 504, 'QUERY_TIMEOUT'],
    ['P2010', 1317, 504, 'QUERY_TIMEOUT'],
    ['P1001', undefined, 503, 'DEPENDENCY_UNAVAILABLE'],
    ['P1002', undefined, 503, 'DEPENDENCY_UNAVAILABLE'],
    ['P1008', undefined, 503, 'DEPENDENCY_UNAVAILABLE'],
    ['P1017', undefined, 503, 'DEPENDENCY_UNAVAILABLE'],
    ['P2024', undefined, 503, 'DEPENDENCY_UNAVAILABLE'],
    ['P2028', undefined, 503, 'DEPENDENCY_UNAVAILABLE'],
    ['P2002', undefined, 409, 'STATE_CONFLICT'],
    ['P2003', undefined, 409, 'STATE_CONFLICT'],
    ['P2034', undefined, 409, 'STATE_CONFLICT'],
    ['P2010', '1213', 409, 'STATE_CONFLICT'],
    ['P2010', 1205, 409, 'STATE_CONFLICT'],
    ['P2010', '1064', 500, 'INTERNAL_ERROR'],
    ['P2010', undefined, 500, 'INTERNAL_ERROR'],
    ['P2002', 3024, 504, 'QUERY_TIMEOUT'],
    ['P2028', 3024, 504, 'QUERY_TIMEOUT'],
  ])(
    'maps Prisma %s/%s without exposing engine details',
    async (code, native, status, expected) => {
      const { problem } = await reject(databaseError(code, native));
      expect(problem).toMatchObject({ status, code: expected });
    },
  );

  it('handles initialization errors and records only safe conflict metadata', async () => {
    const { problem } = await reject(
      new Prisma.PrismaClientInitializationError('Private SQL and parameters', '6.19.3', 'P1001'),
    );
    expect(problem).toMatchObject({ status: 503, code: 'DEPENDENCY_UNAVAILABLE' });

    const warn = vi.spyOn(PinoLogger.prototype, 'warn');
    try {
      const conflict = await reject(databaseError('P2010', 1205));
      expect(warn).toHaveBeenCalledWith(
        { databaseCode: 'P2010', nativeCode: '1205', requestId: conflict.problem.requestId },
        'Database write conflict',
      );
    } finally {
      warn.mockRestore();
    }
  });

  it('keeps business detail and AI request IDs while validation takes code precedence', async () => {
    const aiRequestId = '123e4567-e89b-42d3-a456-426614174000';
    const business = await reject(
      new HttpException({ code: 'AI_UNAVAILABLE', detail: 'Try again.', aiRequestId }, 503),
    );
    expect(business.problem).toMatchObject({
      status: 503,
      code: 'AI_UNAVAILABLE',
      detail: 'Try again.',
      aiRequestId,
    });
    const defaultDetail = await reject(new HttpException({ code: 'AI_UNAVAILABLE' }, 503));
    expect(defaultDetail.problem.detail).toBe('The request was rejected.');

    const errors = [{ path: 'title', code: 'too_small', message: 'Required' }];
    const validation = await reject(new HttpException({ code: 'FIELD_VALIDATION', errors }, 400));
    expect(validation.problem).toMatchObject({ code: 'FIELD_VALIDATION', errors });
  });

  it('recognizes native CSRF errors and rejects arbitrary Prisma-shaped objects', async () => {
    const csrf = await reject({ statusCode: 403, code: 'FST_CSRF_INVALID_TOKEN' });
    expect(csrf.problem).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    for (const error of [new Error('Private SQL and parameters'), { code: 'P2034' }, null]) {
      const { problem } = await reject(error);
      expect(problem).toMatchObject({ status: 500, code: 'INTERNAL_ERROR' });
    }
  });

  it('provides Retry-After for throttling and preserves an existing value', async () => {
    const error = new HttpException('Too many requests', 429);
    expect((await reject(error)).response.headers['retry-after']).toBe('60');
    expect((await reject(error, '/existing-retry-after')).response.headers['retry-after']).toBe(
      '120',
    );
  });
});
