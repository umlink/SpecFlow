import { errorCodeNumbers } from '../src/common/errors/error-code-numbers.js';
import { installEnvelopePayloadReader } from './support/envelope.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { RecoveryModule } from '../src/modules/recovery/recovery.module.js';
import { RecoveryService } from '../src/modules/recovery/recovery.service.js';
import { AuthService, tokenHash } from '../src/modules/identity/auth.service.js';
import { authResponseSchema, csrfResponseSchema } from '../src/modules/identity/dto/auth.dto.js';
import { resetLinkSchema } from '../src/modules/recovery/dto/recovery.dto.js';
import { newId } from '../src/common/utils/id.js';
import { testDatabase } from './support/database.js';

const db = testDatabase();
const password = 'Recovery-fixture-password-42!';
const nextPassword = 'Recovery-new-password-43!';
const prefix = 'recovery-' + newId();
const users: string[] = [];
const origin = 'http://127.0.0.1:5173';
let app: NestFastifyApplication;
let recovery: RecoveryService;
let auth: AuthService;
let administrator: { id: string; email: string; username: string };
let adminToken: string;
let completionAddress = 1;

async function protection() {
  const response = await app.inject({ method: 'GET', url: '/api/auth/csrf' });
  expect(response.statusCode).toBe(200);
  return {
    cookie: response.cookies
      .map((cookie) => cookie.name + '=' + encodeURIComponent(cookie.value))
      .join('; '),
    'x-csrf-token': csrfResponseSchema.parse(response.json<unknown>()).csrfToken,
    origin,
  };
}
async function fixture(suffix: string) {
  const username = prefix + '-' + suffix;
  const user = await auth.register({
    username,
    email: username + '@test.invalid',
    password,
    displayName: 'Recovery fixture',
  });
  users.push(user.id);
  return user;
}
async function login(identifier: string, suppliedPassword = password) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: await protection(),
    payload: { identifier, password: suppliedPassword },
  });
  expect(response.statusCode).toBe(200);
  return authResponseSchema.parse(response.json<unknown>());
}
async function issue(identifier: string, accessToken = adminToken) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/platform/password-resets',
    headers: { authorization: 'Bearer ' + accessToken },
    payload: { userIdentifier: identifier, verifiedReason: 'Verified by the test operator.' },
  });
  expect(response.statusCode).toBe(201);
  expect(response.headers['cache-control']).toBe('no-store');
  const result = resetLinkSchema.parse(response.json<unknown>());
  const token = new URLSearchParams(new URL(result.resetUrl).hash.slice(1)).get('token');
  if (!token) throw new Error('Reset response did not contain a token fragment.');
  return { ...result, token };
}
async function complete(
  token: string,
  suppliedPassword = nextPassword,
  remoteAddress = '127.43.1.' + completionAddress++,
) {
  return app.inject({
    method: 'POST',
    url: '/api/auth/password-resets/complete',
    remoteAddress,
    headers: await protection(),
    payload: { token, newPassword: suppliedPassword },
  });
}

beforeAll(async () => {
  const module = await Test.createTestingModule({ imports: [AppModule, RecoveryModule] }).compile();
  app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  await setupApp(app);

  installEnvelopePayloadReader(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  recovery = app.get(RecoveryService);
  auth = app.get(AuthService);
  const username = prefix + '-admin';
  const initialized = await recovery.initializePlatform({
    username,
    email: username + '@test.invalid',
    password,
  });
  users.push(initialized.user.id);
  administrator = initialized.user;
  adminToken = (await login(administrator.email)).accessToken;
});

afterAll(async () => {
  await app?.close();
  if (users.length)
    await db.$transaction(async (tx) => {
      await tx.passwordResetTokens.deleteMany({
        where: { OR: [{ userId: { in: users } }, { createdByPlatformAdminId: { in: users } }] },
      });
      await tx.refreshTokens.deleteMany({ where: { userId: { in: users } } });
      await tx.auditLogs.deleteMany({
        where: { OR: [{ actorUserId: { in: users } }, { objectId: { in: users } }] },
      });
      await tx.users.deleteMany({ where: { id: { in: users } } });
    });
  await db.$disconnect();
});

describe('platform initialization and recovery with real MySQL', () => {
  it('initializes idempotently without replacing a password or promoting an existing ordinary user', async () => {
    const first = await db.users.findUniqueOrThrow({ where: { id: administrator.id } });
    const same = await recovery.initializePlatform({
      email: administrator.email.toUpperCase(),
      username: administrator.username.toUpperCase(),
      password: nextPassword,
    });
    expect(same.initialized).toBe(false);
    expect((await db.users.findUniqueOrThrow({ where: { id: first.id } })).passwordHash).toBe(
      first.passwordHash,
    );
    const ordinary = await fixture('ordinary');
    await expect(
      recovery.initializePlatform({
        email: ordinary.email,
        username: ordinary.username,
        password: nextPassword,
      }),
    ).rejects.toMatchObject({ response: { code: 'ACCOUNT_EXISTS' } });
    expect((await db.users.findUniqueOrThrow({ where: { id: ordinary.id } })).platformRole).toBe(
      'none',
    );
  });

  it('refuses non-platform actors before resolving target accounts', async () => {
    const user = await fixture('forbidden');
    const session = await login(user.email);
    for (const identifier of [administrator.email, prefix + '-missing']) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/platform/password-resets',
        headers: { authorization: 'Bearer ' + session.accessToken },
        payload: { userIdentifier: identifier, verifiedReason: 'Verified test identity.' },
      });
      expect(response.statusCode).toBe(403);
    }
    const absent = await app.inject({
      method: 'POST',
      url: '/api/platform/password-resets',
      payload: { userIdentifier: user.email, verifiedReason: 'Verified test identity.' },
    });
    expect(absent.statusCode).toBe(401);
  });

  it('replaces old links and consumes the newest only once without issuing a session', async () => {
    const user = await fixture('replace');
    const oldSession = await login(user.username);
    const a = await issue('  ' + user.email.toUpperCase() + '  ');
    const b = await issue(user.username);
    expect((await complete(a.token)).statusCode).toBe(400);
    const changed = await complete(b.token);
    expect(changed.statusCode).toBe(204);
    expect(changed.headers['set-cookie']).toBeUndefined();
    expect(changed.body).toBe('');
    expect((await complete(b.token)).statusCode).toBe(400);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/me',
          headers: { authorization: 'Bearer ' + oldSession.accessToken },
        })
      ).statusCode,
    ).toBe(401);
    await login(user.email, nextPassword);
    const token = await db.passwordResetTokens.findUniqueOrThrow({
      where: { tokenHash: tokenHash(b.token) },
    });
    expect(token.usedAt).not.toBeNull();
    const audits = await db.auditLogs.findMany({ where: { objectId: user.id } });
    expect(JSON.stringify(audits)).not.toContain(a.token);
    expect(JSON.stringify(audits)).not.toContain(b.token);
    expect(JSON.stringify(audits)).not.toContain(nextPassword);
  });

  it('serializes two concurrent consumers into one password update', async () => {
    const user = await fixture('consume');
    const link = await issue(user.email);
    const responses = await Promise.all([
      complete(link.token),
      complete(link.token, 'Second-racing-password-44!'),
    ]);
    expect(responses.map((response) => response.statusCode).sort()).toEqual([204, 400]);
    expect((await db.users.findUniqueOrThrow({ where: { id: user.id } })).tokenVersion).toBe(1);
    expect(
      await db.auditLogs.count({
        where: { objectId: user.id, action: 'account.password_reset.complete', result: 'success' },
      }),
    ).toBe(1);
  });

  it('rejects an expired token and keeps recovery failures out of authentication error semantics', async () => {
    const user = await fixture('expired');
    const link = await issue(user.email);
    await db.passwordResetTokens.update({
      where: { tokenHash: tokenHash(link.token) },
      data: { expiresAt: new Date('2000-01-01T00:00:00Z') },
    });
    const response = await complete(link.token);
    expect(response.statusCode).toBe(400);
    expect(response.json<unknown>()).toMatchObject({
      code: errorCodeNumbers.INVALID_RESET_TOKEN,
      success: false,
    });
    expect(
      await db.auditLogs.count({
        where: { objectId: user.id, action: 'account.password_reset.complete', result: 'failure' },
      }),
    ).toBe(1);
    expect((await db.users.findUniqueOrThrow({ where: { id: user.id } })).tokenVersion).toBe(0);
  });

  it('lets only one password operation win when reset and normal change race', async () => {
    const user = await fixture('password-race');
    const session = await login(user.username);
    const link = await issue(user.email);
    const csrf = await protection();
    const [reset, changed] = await Promise.all([
      complete(link.token),
      app.inject({
        method: 'POST',
        url: '/api/auth/change-password',
        headers: { ...csrf, authorization: 'Bearer ' + session.accessToken },
        payload: { currentPassword: password, newPassword: 'Normal-change-password-45!' },
      }),
    ]);
    expect([
      [204, 401],
      [400, 200],
    ]).toContainEqual([reset.statusCode, changed.statusCode]);
    expect((await db.users.findUniqueOrThrow({ where: { id: user.id } })).tokenVersion).toBe(1);
    expect((await complete(link.token)).statusCode).toBe(400);
  });

  it('revokes an unused reset link when a normal password change succeeds', async () => {
    const user = await fixture('normal-change');
    const session = await login(user.username);
    const link = await issue(user.email);
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      headers: { ...(await protection()), authorization: 'Bearer ' + session.accessToken },
      payload: { currentPassword: password, newPassword: nextPassword },
    });
    expect(response.statusCode).toBe(200);
    expect((await complete(link.token)).statusCode).toBe(400);
    const token = await db.passwordResetTokens.findUniqueOrThrow({
      where: { tokenHash: tokenHash(link.token) },
    });
    expect(token.revokedAt).not.toBeNull();
    expect(token.usedAt).toBeNull();
    await login(user.username, nextPassword);
  });

  it('rechecks a platform role after an access token was issued', async () => {
    const username = prefix + '-revoked';
    const initialized = await recovery.initializePlatform({
      username,
      email: username + '@test.invalid',
      password,
    });
    users.push(initialized.user.id);
    const oldSession = await login(initialized.user.username);
    const actor = await auth.authenticate(oldSession.accessToken);
    await db.users.update({ where: { id: initialized.user.id }, data: { platformRole: 'none' } });
    await expect(
      recovery.requestReset(actor, {
        userIdentifier: administrator.email,
        verifiedReason: 'Verified before role revocation.',
      }),
    ).rejects.toMatchObject({ response: { code: 'FORBIDDEN' } });
  });

  it('performs server-authorized platform recovery without a default password', async () => {
    const username = prefix + '-operator';
    const initialized = await recovery.initializePlatform({
      username,
      email: username + '@test.invalid',
      password,
    });
    users.push(initialized.user.id);
    const oldSession = await login(initialized.user.username);
    const reset = await issue(initialized.user.email);
    await expect(
      recovery.recoverPlatform({
        email: initialized.user.email,
        password: nextPassword,
        verifiedReason: '',
      }),
    ).rejects.toThrow();
    const result = await recovery.recoverPlatform({
      email: initialized.user.email,
      password: nextPassword,
      verifiedReason: 'Verified server operator recovery.',
    });
    expect(result.recovered).toBe(true);
    expect(
      (await db.users.findUniqueOrThrow({ where: { id: initialized.user.id } })).tokenVersion,
    ).toBe(1);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/me',
          headers: { authorization: 'Bearer ' + oldSession.accessToken },
        })
      ).statusCode,
    ).toBe(401);
    expect((await complete(reset.token)).statusCode).toBe(400);
    await login(initialized.user.username, nextPassword);
  });

  it('enforces Origin/CSRF and IP limits on public reset consumption', async () => {
    const missing = await app.inject({
      method: 'POST',
      url: '/api/auth/password-resets/complete',
      headers: { origin },
      payload: { token: 'a'.repeat(43), newPassword: nextPassword },
    });
    expect(missing.statusCode).toBe(403);
    const headers = await protection();
    let limited = false;
    for (let attempt = 0; attempt < 12; attempt++) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/auth/password-resets/complete',
        remoteAddress: '127.43.0.99',
        headers,
        payload: {},
      });
      if (response.statusCode === 429) {
        expect(response.headers['retry-after']).toBeDefined();
        limited = true;
        break;
      }
      expect(response.statusCode).toBe(400);
    }
    expect(limited).toBe(true);
  });
});
