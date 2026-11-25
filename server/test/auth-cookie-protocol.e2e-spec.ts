import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { LoggerModule } from 'nestjs-pino';
import { z } from 'zod';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { ProblemFilter } from '../src/common/filters/problem.filter.js';
import { AuthController } from '../src/modules/identity/auth.controller.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import { REFRESH_COOKIE_NAME } from '../src/modules/identity/auth.constants.js';
import { csrfResponseSchema } from '../src/modules/identity/dto/auth.dto.js';

describe.each(['http', 'https'])('production behind an external %s gateway', (protocol) => {
  let app: NestFastifyApplication;
  const origin = `${protocol}://app.example.test`;
  const secure = protocol === 'https';
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [LoggerModule.forRoot({ pinoHttp: { level: 'silent', autoLogging: false } })],
      controllers: [AuthController],
      providers: [
        {
          provide: ConfigService,
          useValue: new ConfigService({
            NODE_ENV: 'production',
            APP_ORIGIN: origin,
            CSRF_SECRET: 'test-only-csrf-secret-at-least-32-characters',
          }),
        },
        {
          provide: AuthService,
          useValue: {
            login: () =>
              Promise.resolve({
                refreshToken: 'fixture-refresh-token',
                response: {
                  accessToken: 'fixture-access-token',
                  expiresIn: 900,
                  user: {
                    id: '01900000-0000-7000-8000-000000000001',
                    email: 'admin@example.test',
                    username: 'admin',
                    displayName: 'Admin',
                    platformRole: 'platform_admin',
                  },
                  tenants: [],
                },
              }),
          },
        },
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
  afterAll(async () => app.close());

  it('uses the public origin for cookie flags without forcing TLS on the upstream', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/auth/csrf' });
    expect(response.statusCode).toBe(200);
    const token = csrfResponseSchema.parse(response.json<unknown>()).csrfToken;
    const csrfCookie = z
      .union([z.string(), z.array(z.string())])
      .parse(response.headers['set-cookie']);
    expect(/;\s*Secure(?:;|$)/i.test(String(csrfCookie))).toBe(secure);
    expect(response.headers['strict-transport-security']).toBeUndefined();
    expect(response.headers['content-security-policy']).not.toContain('upgrade-insecure-requests');
    const cookie = response.cookies.map((value) => `${value.name}=${value.value}`).join('; ');
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin, cookie, 'x-csrf-token': token },
      payload: { identifier: 'admin', password: 'fixture-password' },
    });
    expect(login.statusCode).toBe(200);
    expect(login.cookies.some((value) => value.name === REFRESH_COOKIE_NAME)).toBe(true);
    const refreshCookie = z
      .union([z.string(), z.array(z.string())])
      .parse(login.headers['set-cookie']);
    expect(/;\s*Secure(?:;|$)/i.test(String(refreshCookie))).toBe(secure);
  });

  it('still rejects a mismatched public origin', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: 'http://foreign.example.test' },
      payload: { identifier: 'admin', password: 'fixture-password' },
    });
    expect(response.statusCode).toBe(403);
  });
});
