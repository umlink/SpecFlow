import { installEnvelopePayloadReader } from './support/envelope.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Controller, Get, HttpCode, Post, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import type { FastifyReply } from 'fastify';
import { LoggerModule } from 'nestjs-pino';
import { z } from 'zod';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { ProblemFilter } from '../src/common/filters/problem.filter.js';
import { CookieWrite } from '../src/modules/identity/cookie-write.decorator.js';

@Controller('auth')
class ProbeController {
  @Get('probe-csrf')
  csrf(@Res({ passthrough: true }) reply: FastifyReply) {
    return { csrfToken: reply.generateCsrf() };
  }

  // A new path needs only this declaration; no central path list.
  @CookieWrite({ rateLimit: { max: 2, timeWindow: 60000 } })
  @Post('new-cookie-action')
  @HttpCode(200)
  action() {
    return { ok: true };
  }
}

describe('declarative cookie-write protection', () => {
  let app: NestFastifyApplication;
  const origin = 'http://127.0.0.1:5173';
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [LoggerModule.forRoot({ pinoHttp: { level: 'silent', autoLogging: false } })],
      controllers: [ProbeController],
      providers: [
        {
          provide: ConfigService,
          useValue: new ConfigService({
            NODE_ENV: 'test',
            APP_ORIGIN: origin,
            CSRF_SECRET: 'test-only-csrf-secret-at-least-32-characters',
          }),
        },
        { provide: APP_FILTER, useClass: ProblemFilter },
      ],
    }).compile();
    app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
      logger: false,
    });
    await setupApp(app);

    installEnvelopePayloadReader(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });
  afterAll(async () => {
    await app.close();
  });

  it('enforces Origin and CSRF on a newly declared route and retains its rate limit', async () => {
    const url = '/api/auth/new-cookie-action';
    expect((await app.inject({ method: 'POST', url })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url, headers: { origin } })).statusCode).toBe(403);
    const token = await app.inject({ method: 'GET', url: '/api/auth/probe-csrf' });
    const csrfToken = z.object({ csrfToken: z.string() }).parse(token.json<unknown>()).csrfToken;
    const cookie = token.cookies.map((value) => `${value.name}=${value.value}`).join('; ');
    const headers = { origin, cookie, 'x-csrf-token': csrfToken };
    expect((await app.inject({ method: 'POST', url, headers })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url, headers })).statusCode).toBe(200);
    const limited = await app.inject({ method: 'POST', url, headers });
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBeDefined();
  });
});
