import { errorCodeNumbers } from '../src/common/errors/error-code-numbers.js';
import { installEnvelopePayloadReader } from './support/envelope.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import { HttpException } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { testDatabase } from './support/database.js';
import {
  authResponseSchema,
  csrfResponseSchema,
  userSummarySchema,
} from '../src/modules/identity/dto/auth.dto.js';
import { newId } from '../src/common/utils/id.js';

const origin = 'http://127.0.0.1:5173';
const db = testDatabase();
const prefix = 'identity-' + newId();
const password = 'Test-only-password-42!';
const userIds: string[] = [];
let app: NestFastifyApplication;
async function csrf() {
  const response = await app.inject({ method: 'GET', url: '/api/auth/csrf' });
  expect(response.statusCode).toBe(200);
  return {
    token: csrfResponseSchema.parse(response.json<unknown>()).csrfToken,
    cookie: response.cookies
      .map((item) => item.name + '=' + encodeURIComponent(item.value))
      .join('; '),
  };
}
async function register(username: string) {
  const protection = await csrf();
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    headers: { origin, cookie: protection.cookie, 'x-csrf-token': protection.token },
    payload: {
      username,
      email: username + '@example.test',
      password,
      displayName: 'Integration user',
    },
  });
  expect(response.statusCode).toBe(200);
  const user = userSummarySchema.parse(response.json<unknown>());
  userIds.push(user.id);
  return user;
}
async function login(identifier: string) {
  const protection = await csrf();
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { origin, cookie: protection.cookie, 'x-csrf-token': protection.token },
    payload: { identifier, password },
  });
  expect(response.statusCode).toBe(200);
  const data = authResponseSchema.parse(response.json<unknown>());
  const refresh = response.cookies.find((item) => item.name === 'aiflow_refresh');
  expect(refresh?.httpOnly).toBe(true);
  expect(refresh?.path).toBe('/api/auth');
  return { ...data, protection, refresh: refresh?.value ?? '' };
}
const cookieHeader = (csrfCookie: string, refresh: string) =>
  csrfCookie + '; aiflow_refresh=' + encodeURIComponent(refresh);

beforeAll(async () => {
  const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  await setupApp(app);

  installEnvelopePayloadReader(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});
afterAll(async () => {
  await app?.close();
  if (userIds.length) {
    await db.$transaction(async (tx) => {
      await tx.auditLogs.deleteMany({ where: { actorUserId: { in: userIds } } });
      await tx.refreshTokens.deleteMany({ where: { userId: { in: userIds } } });
      await tx.users.deleteMany({ where: { id: { in: userIds } } });
    });
  }
  await db.$disconnect();
});

describe('identity with real Fastify/MySQL', () => {
  it('rejects missing CSRF or a foreign origin before accepting credentials', async () => {
    const protection = await csrf();
    const foreign = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: {
        origin: 'https://other.example',
        cookie: protection.cookie,
        'x-csrf-token': protection.token,
      },
      payload: { identifier: 'x', password },
    });
    expect(foreign.statusCode).toBe(403);
    expect(foreign.json<unknown>()).toMatchObject({ code: errorCodeNumbers.FORBIDDEN });
    const missing = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin },
      payload: { identifier: 'x', password },
    });
    expect(missing.statusCode).toBe(403);
    expect(missing.headers['content-type']).toContain('application/json');
    expect(missing.json<unknown>()).toMatchObject({ code: errorCodeNumbers.FORBIDDEN });
  });
  it('protects encoded route aliases with the same CSRF and origin checks', async () => {
    for (const url of ['/api/auth/%6cogin', '/api/%61uth/login']) {
      const response = await app.inject({
        method: 'POST',
        url,
        headers: { origin: 'https://foreign.example' },
        payload: { identifier: 'x', password },
      });
      expect(response.statusCode).toBe(403);
      const missing = await app.inject({
        method: 'POST',
        url,
        headers: { origin },
        payload: { identifier: 'x', password },
      });
      expect(missing.statusCode).toBe(403);
    }
  });
  it('normalizes identifiers, rejects duplicates, and never exposes password hashes', async () => {
    const user = await register(prefix + '-normalize');
    const session = await login('  ' + user.username.toUpperCase() + '  ');
    const me = await app.inject({
      method: 'GET',
      url: '/api/me',
      headers: { authorization: 'Bearer ' + session.accessToken },
    });
    expect(me.statusCode).toBe(200);
    expect(me.body).not.toContain('password');
    expect(userSummarySchema.parse(me.json<unknown>()).id).toBe(user.id);
    const protection = await csrf();
    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: { origin, cookie: protection.cookie, 'x-csrf-token': protection.token },
      payload: {
        username: ' ' + user.username.toUpperCase() + ' ',
        email: user.email.toUpperCase(),
        password,
        displayName: 'Duplicate',
      },
    });
    expect(duplicate.statusCode).toBe(409);
  });
  it('rotates refresh and revokes the whole family on genuine replay', async () => {
    const user = await register(prefix + '-refresh');
    const initial = await login(user.email);
    const headers = {
      origin,
      cookie: cookieHeader(initial.protection.cookie, initial.refresh),
      'x-csrf-token': initial.protection.token,
    };
    const rotated = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers,
      payload: {},
    });
    expect(rotated.statusCode).toBe(200);
    const next = authResponseSchema.parse(rotated.json<unknown>());
    const replay = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers,
      payload: {},
    });
    expect(replay.statusCode).toBe(401);
    const rejected = await app.inject({
      method: 'GET',
      url: '/api/me',
      headers: { authorization: 'Bearer ' + next.accessToken },
    });
    expect(rejected.statusCode).toBe(401);
  });
  it('serializes racing refresh attempts and does not leave a replayed family valid', async () => {
    const user = await register(prefix + '-race-refresh');
    const initial = await login(user.email);
    const headers = {
      origin,
      cookie: cookieHeader(initial.protection.cookie, initial.refresh),
      'x-csrf-token': initial.protection.token,
    };
    const replies = await Promise.all(
      [0, 1].map(() =>
        app.inject({ method: 'POST', url: '/api/auth/refresh', headers, payload: {} }),
      ),
    );
    expect(replies.map((reply) => reply.statusCode).sort()).toEqual([200, 401]);
    const active = await db.refreshTokens.count({ where: { userId: user.id, revokedAt: null } });
    expect(active).toBe(0);
  });
  it('logout only revokes its family and is idempotent', async () => {
    const user = await register(prefix + '-logout');
    const a = await login(user.username);
    const b = await login(user.username);
    const headers = {
      origin,
      cookie: cookieHeader(a.protection.cookie, a.refresh),
      'x-csrf-token': a.protection.token,
    };
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await app.inject({
        method: 'POST',
        url: '/api/auth/logout',
        headers,
        payload: {},
      });
      expect(result.statusCode).toBe(204);
    }
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/me',
          headers: { authorization: 'Bearer ' + a.accessToken },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/me',
          headers: { authorization: 'Bearer ' + b.accessToken },
        })
      ).statusCode,
    ).toBe(200);
  });
  it('password change revokes all old sessions but returns a usable new session', async () => {
    const user = await register(prefix + '-password');
    const a = await login(user.username);
    const b = await login(user.username);
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      headers: {
        authorization: 'Bearer ' + a.accessToken,
        origin,
        cookie: cookieHeader(a.protection.cookie, a.refresh),
        'x-csrf-token': a.protection.token,
      },
      payload: { currentPassword: password, newPassword: 'New-test-only-password-42!' },
    });
    expect(response.statusCode).toBe(200);
    const next = authResponseSchema.parse(response.json<unknown>());
    for (const old of [a, b])
      expect(
        (
          await app.inject({
            method: 'GET',
            url: '/api/me',
            headers: { authorization: 'Bearer ' + old.accessToken },
          })
        ).statusCode,
      ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/me',
          headers: { authorization: 'Bearer ' + next.accessToken },
        })
      ).statusCode,
    ).toBe(200);
    const current = await db.users.findUniqueOrThrow({ where: { id: user.id } });
    expect(current.tokenVersion).toBe(1);
    expect(current.passwordHash).toMatch(/^\$argon2id\$/);
  });
  it('keeps only the password-change successor valid when refresh races a change', async () => {
    const user = await register(prefix + '-change-race');
    const initial = await login(user.username);
    const headers = {
      origin,
      cookie: cookieHeader(initial.protection.cookie, initial.refresh),
      'x-csrf-token': initial.protection.token,
      authorization: 'Bearer ' + initial.accessToken,
    };
    const [changed, refreshed] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/auth/change-password',
        headers,
        payload: { currentPassword: password, newPassword: 'Race-new-password-42!' },
      }),
      app.inject({ method: 'POST', url: '/api/auth/refresh', headers, payload: {} }),
    ]);
    expect(changed.statusCode).toBe(200);
    expect([200, 401]).toContain(refreshed.statusCode);
    const next = authResponseSchema.parse(changed.json<unknown>());
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/me',
          headers: { authorization: 'Bearer ' + next.accessToken },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/me',
          headers: { authorization: 'Bearer ' + initial.accessToken },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (await app.inject({ method: 'POST', url: '/api/auth/refresh', headers, payload: {} }))
        .statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/me',
          headers: { authorization: 'Bearer ' + next.accessToken },
        })
      ).statusCode,
    ).toBe(200);
  });
  it('rejects missing access credentials and uses a shared failure counter for unknown accounts', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/me' })).statusCode).toBe(401);
    const protection = await csrf();
    for (let i = 0; i < 10; i++) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: { origin, cookie: protection.cookie, 'x-csrf-token': protection.token },
        payload: { identifier: prefix + '-unknown', password },
      });
      expect(response.statusCode).toBe(401);
    }
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin, cookie: protection.cookie, 'x-csrf-token': protection.token },
      payload: { identifier: prefix + '-unknown', password },
    });
    expect(response.statusCode).toBe(429);
  });
});

// Cheap invalid input still counts toward registration's IP limit before Argon2 runs.
it('limits registration requests even when a caller can fetch CSRF tokens', async () => {
  const protection = await csrf();
  let limited = false;
  for (let i = 0; i < 12; i++) {
    const reply = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: { origin, cookie: protection.cookie, 'x-csrf-token': protection.token },
      payload: {},
    });
    if (reply.statusCode === 429) {
      limited = true;
      expect(reply.headers['retry-after']).toBeDefined();
      break;
    }
    expect(reply.statusCode).toBe(400);
  }
  expect(limited).toBe(true);
});

it('bounds password hashing to two in-flight operations per replica', async () => {
  const auth = app.get(AuthService);
  const results = await Promise.allSettled([
    auth.hashPassword(password),
    auth.hashPassword(password),
    auth.hashPassword(password),
  ]);
  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(2);
  const rejected = results.find((result) => result.status === 'rejected');
  const reason: unknown = rejected?.status === 'rejected' ? rejected.reason : undefined;
  expect(reason instanceof HttpException ? reason.getStatus() : 0).toBe(429);
});
