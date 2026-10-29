import { errorCodeNumbers } from '../src/common/errors/error-code-numbers.js';
import { installEnvelopePayloadReader } from './support/envelope.js';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { AuthService, tokenHash } from '../src/modules/identity/auth.service.js';
import type { Actor } from '../src/modules/identity/actor.js';
import { AccessService } from '../src/modules/access/access.service.js';
import * as dto from '../src/modules/workspace/dto/workspace.dto.js';
import { newId } from '../src/common/utils/id.js';
import { testDatabase } from './support/database.js';

type Identity = { actor: Actor; token: string; email: string };
const db = testDatabase(),
  users: string[] = [],
  tenants: string[] = [];
let app: NestFastifyApplication, platform: Identity;
async function identity(tenantId: string | null, platformRole = 'none'): Promise<Identity> {
  const id = newId(),
    sessionId = newId(),
    email = id + '@workspace-scenarios.test';
  users.push(id);
  await db.users.create({
    data: {
      id,
      email,
      username: id,
      displayName: 'Scenario fixture',
      passwordHash: 'fixture-not-used-for-login',
      platformRole,
    },
  });
  await db.refreshTokens.create({
    data: {
      id: newId(),
      userId: id,
      familyId: sessionId,
      tokenHash: tokenHash(randomBytes(32).toString('base64url')),
      userTokenVersion: 0,
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  const actor: Actor = { userId: id, sessionId, tokenVersion: 0, tenantId, platformRole };
  const token = (await app.get(AuthService).issueAccess(actor, tenantId)).accessToken;
  return { actor, token, email };
}
function request(who: Identity, method: 'GET' | 'POST', url: string, payload?: object) {
  // The same access token is deliberately reused before and after revocation/restoration.
  return app.inject({
    method,
    url,
    headers: { authorization: 'Bearer ' + who.token, 'idempotency-key': newId() },
    ...(payload ? { payload } : {}),
  });
}
function inviteToken(invitationUrl: string) {
  return new URLSearchParams(new URL(invitationUrl).hash.slice(1)).get('token') ?? '';
}
async function activeFixture() {
  const tid = newId(),
    pid = newId();
  tenants.push(tid);
  const owner = await identity(tid),
    member = await identity(tid);
  await db.tenants.create({
    data: {
      id: tid,
      slug: tid,
      name: 'Workspace state scenarios',
      status: 'active',
      activatedAt: new Date(),
      ownerUserId: owner.actor.userId,
    },
  });
  await db.tenantSettings.create({ data: { tenantId: tid, notificationDefaults: {} } });
  await db.tenantMembers.createMany({
    data: [owner, member].map((who) => ({
      id: newId(),
      tenantId: tid,
      userId: who.actor.userId,
      role: who === owner ? 'owner' : 'member',
      status: 'active',
      joinedAt: new Date(),
    })),
  });
  await db.projects.create({
    data: {
      id: pid,
      tenantId: tid,
      key: 'ST',
      name: 'Grant must not revive',
      leaderId: owner.actor.userId,
      createdBy: owner.actor.userId,
    },
  });
  await db.projectMembers.createMany({
    data: [owner, member].map((who) => ({
      id: newId(),
      tenantId: tid,
      projectId: pid,
      userId: who.actor.userId,
      role: who === owner ? 'leader' : 'member',
      joinedAt: new Date(),
    })),
  });
  await db.projectMemberPeriods.createMany({
    data: [owner, member].map((who) => ({
      id: newId(),
      tenantId: tid,
      projectId: pid,
      userId: who.actor.userId,
      joinedAt: new Date(),
    })),
  });
  return {
    tid,
    pid,
    owner,
    member,
    content: `/api/tenants/${tid}/projects/${pid}/tasks`,
    action: `/api/tenants/${tid}/members/${member.actor.userId}`,
  };
}
function deferred() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
async function bounded<T>(promise: Promise<T>, label: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Timed out waiting for ' + label)), 3000);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
beforeAll(async () => {
  const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  await setupApp(app);

  installEnvelopePayloadReader(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  platform = await identity(null, 'platform_admin');
});
afterAll(async () => {
  vi.restoreAllMocks();
  await app?.close();
  await db.$transaction(
    async (tx) => {
      const where = { tenantId: { in: tenants } };
      await tx.auditLogs.deleteMany({ where: { OR: [where, { actorUserId: { in: users } }] } });
      await tx.idempotencyKeys.deleteMany({ where });
      await tx.projectMemberPeriods.deleteMany({ where });
      await tx.projectMembers.deleteMany({ where });
      await tx.projects.deleteMany({ where });
      await tx.invitations.deleteMany({ where });
      await tx.tenantMembers.deleteMany({ where });
      await tx.tenantSettings.deleteMany({ where });
      await tx.tenants.deleteMany({ where: { id: { in: tenants } } });
      await tx.refreshTokens.deleteMany({ where: { userId: { in: users } } });
      await tx.users.deleteMany({ where: { id: { in: users } } });
    },
    { timeout: 15000 },
  );
  await db.$disconnect();
});

describe('workspace exact state scenarios through real HTTP/MySQL', () => {
  it('ST-13: organization enable preserves disabled membership and member restore preserves removed project grants for the old token', async () => {
    const f = await activeFixture();
    expect((await request(f.member, 'GET', f.content)).statusCode).toBe(200);
    expect((await request(f.owner, 'POST', f.action + '/disable', {})).statusCode).toBe(200);
    const disabled = await request(platform, 'POST', `/api/platform/tenants/${f.tid}/disable`, {
      version: 0,
    });
    expect(disabled.statusCode, disabled.body).toBe(200);
    expect((await request(f.member, 'GET', f.content)).statusCode).toBe(403);
    const enabled = await request(platform, 'POST', `/api/platform/tenants/${f.tid}/enable`, {
      version: 1,
    });
    expect(enabled.statusCode, enabled.body).toBe(200);
    expect(dto.tenantSchema.parse(enabled.json<unknown>()).status).toBe('active');
    expect(
      (
        await db.tenantMembers.findUniqueOrThrow({
          where: { tenantId_userId: { tenantId: f.tid, userId: f.member.actor.userId } },
        })
      ).status,
    ).toBe('disabled');
    const disabledRead = await request(f.member, 'GET', f.content);
    expect(disabledRead.statusCode).toBe(403);
    expect(disabledRead.json<unknown>()).toMatchObject({
      code: errorCodeNumbers.MEMBERSHIP_INACTIVE,
      success: false,
    });
    const restored = await request(f.owner, 'POST', f.action + '/restore', {});
    expect(restored.statusCode, restored.body).toBe(200);
    expect(dto.memberSchema.parse(restored.json<unknown>()).status).toBe('active');
    const removedRead = await request(f.member, 'GET', f.content);
    expect(removedRead.statusCode).toBe(404);
    expect(removedRead.json<unknown>()).toMatchObject({
      code: errorCodeNumbers.NOT_FOUND,
      success: false,
    });
    expect(
      (
        await db.projectMembers.findUniqueOrThrow({
          where: { projectId_userId: { projectId: f.pid, userId: f.member.actor.userId } },
        })
      ).status,
    ).toBe('removed');
    expect(
      await db.projectMemberPeriods.count({
        where: { tenantId: f.tid, userId: f.member.actor.userId, leftAt: null },
      }),
    ).toBe(0);
    expect(
      (await db.users.findUniqueOrThrow({ where: { id: f.member.actor.userId } })).status,
    ).toBe('active');
    expect(
      await db.refreshTokens.count({
        where: { familyId: f.member.actor.sessionId, revokedAt: null },
      }),
    ).toBe(1);
  });

  it('ST-14: pending organization restoration keeps expired owner invitation unusable and only the replacement target can claim it', async () => {
    const original = await identity(null),
      target = await identity(null);
    const created = await request(platform, 'POST', '/api/platform/tenants', {
      name: 'Pending owner expiry',
      slug: 'pending-' + newId(),
      ownerEmail: original.email,
    });
    expect(created.statusCode, created.body).toBe(201);
    const data = dto.tenantCreatedSchema.parse(created.json<unknown>()),
      tid = data.tenant.id,
      oldToken = inviteToken(data.invitation.invitationUrl);
    tenants.push(tid);
    expect(
      (await request(platform, 'POST', `/api/platform/tenants/${tid}/disable`, { version: 0 }))
        .statusCode,
    ).toBe(200);
    // Advance this invitation's expiry in the fixture, without changing the process clock.
    await db.invitations.update({
      where: { id: data.invitation.id },
      data: { expiresAt: new Date(Date.now() - 60000) },
    });
    const enabled = await request(platform, 'POST', `/api/platform/tenants/${tid}/enable`, {
      version: 1,
    });
    expect(enabled.statusCode, enabled.body).toBe(200);
    expect(dto.tenantSchema.parse(enabled.json<unknown>())).toMatchObject({
      status: 'pending',
      ownerUserId: null,
      activatedAt: null,
    });
    const inspection = await request(original, 'POST', '/api/invitations/inspect', {
      token: oldToken,
    });
    expect(inspection.statusCode).toBe(200);
    expect(dto.invitationInspectSchema.parse(inspection.json<unknown>()).availability).toBe(
      'expired',
    );
    const expiredAccept = await request(original, 'POST', '/api/invitations/accept', {
      token: oldToken,
    });
    expect(expiredAccept.statusCode).toBe(409);
    expect(expiredAccept.json<unknown>()).toMatchObject({
      code: errorCodeNumbers.INVALID_INVITATION,
      success: false,
    });
    expect(await db.tenantMembers.count({ where: { tenantId: tid } })).toBe(0);
    const replaced = await request(
      platform,
      'POST',
      `/api/platform/tenants/${tid}/owner-invitations`,
      { ownerEmail: target.email, version: 2 },
    );
    expect(replaced.statusCode, replaced.body).toBe(200);
    const fresh = dto.invitationResponseSchema.parse(replaced.json<unknown>()),
      token = inviteToken(fresh.invitationUrl);
    expect((await request(original, 'POST', '/api/invitations/accept', { token })).statusCode).toBe(
      403,
    );
    expect(
      (await request(original, 'POST', '/api/invitations/accept', { token: oldToken })).statusCode,
    ).toBe(409);
    const accepted = await request(target, 'POST', '/api/invitations/accept', { token });
    expect(accepted.statusCode, accepted.body).toBe(200);
    expect(dto.memberSchema.parse(accepted.json<unknown>())).toMatchObject({
      userId: target.actor.userId,
      role: 'owner',
      status: 'active',
    });
    const tenant = await db.tenants.findUniqueOrThrow({ where: { id: tid } });
    expect(tenant.status).toBe('active');
    expect(tenant.ownerUserId).toBe(target.actor.userId);
    expect(tenant.activatedAt).not.toBeNull();
    expect(await db.tenantMembers.count({ where: { tenantId: tid, role: 'owner' } })).toBe(1);
    expect(
      await db.tenantMembers.count({ where: { tenantId: tid, userId: original.actor.userId } }),
    ).toBe(0);
    expect((await db.invitations.findUniqueOrThrow({ where: { id: fresh.id } })).usedBy).toBe(
      target.actor.userId,
    );
  });

  it.each(['disable', 'remove'] as const)(
    'ST-31: queued acceptance rereads revoked legacy pending invitation after concurrent %s and requires a new invitation',
    async (operation) => {
      const f = await activeFixture();
      // New active/disabled-member invitations are forbidden by API. Explicitly seed a legacy
      // pending row to exercise revocation of previously issued links, without bypassing live rules.
      const denied = await request(f.owner, 'POST', `/api/tenants/${f.tid}/invitations`, {
        email: f.member.email,
      });
      expect(denied.statusCode).toBe(409);
      expect(denied.json<unknown>()).toMatchObject({
        code: errorCodeNumbers.ALREADY_MEMBER,
        success: false,
      });
      await db.tenantMembers.update({
        where: { tenantId_userId: { tenantId: f.tid, userId: f.member.actor.userId } },
        data: { role: 'admin' },
      });
      const token = randomBytes(32).toString('base64url'),
        inviteId = newId();
      await db.invitations.create({
        data: {
          id: inviteId,
          tenantId: f.tid,
          type: 'member',
          email: f.member.email,
          tokenHash: tokenHash(token),
          createdBy: f.owner.actor.userId,
          expiresAt: new Date(Date.now() + 86400000),
        },
      });
      const held = deferred(),
        entered = deferred(),
        proceed = deferred(),
        access = app.get(AccessService);
      const account = access.account.bind(access),
        tenant = access.tenant.bind(access);
      const accountSpy = vi.spyOn(access, 'account').mockImplementation(async (actor, options) => {
        const result = await account(actor, options);
        // accept() has already read the old pending invite before it checks this real account.
        if (actor.userId === f.member.actor.userId && options?.tx) entered.resolve();
        return result;
      });
      const tenantSpy = vi
        .spyOn(access, 'tenant')
        .mockImplementation(async (actor, tid, options) => {
          const result = await tenant(actor, tid, options);
          if (tid === f.tid && actor.userId === f.owner.actor.userId && options?.exclusiveTenant) {
            held.resolve();
            await proceed.promise;
          }
          return result;
        });
      const running: Promise<unknown>[] = [];
      try {
        const revocation = request(f.owner, 'POST', f.action + '/' + operation, {});
        running.push(Promise.resolve(revocation));
        await bounded(held.promise, 'real revocation tenant lock');
        const acceptance = request(f.member, 'POST', '/api/invitations/accept', { token });
        running.push(Promise.resolve(acceptance));
        await bounded(entered.promise, 'acceptance initial invitation read and account check');
        proceed.resolve();
        const [revoked, rejected] = await Promise.all([revocation, acceptance]);
        expect(revoked.statusCode, revoked.body).toBe(200);
        expect(rejected.statusCode).toBe(409);
        expect(rejected.json<unknown>()).toMatchObject({
          code: errorCodeNumbers.INVALID_INVITATION,
          success: false,
        });
      } finally {
        proceed.resolve();
        await Promise.allSettled(running);
        accountSpy.mockRestore();
        tenantSpy.mockRestore();
      }
      const legacy = await db.invitations.findUniqueOrThrow({ where: { id: inviteId } });
      expect(legacy.status).toBe('revoked');
      expect(legacy.revokedAt).not.toBeNull();
      expect(legacy.usedAt).toBeNull();
      expect(
        (
          await db.tenantMembers.findUniqueOrThrow({
            where: { tenantId_userId: { tenantId: f.tid, userId: f.member.actor.userId } },
          })
        ).status,
      ).toBe(operation === 'disable' ? 'disabled' : 'removed');
      const restored = await request(f.owner, 'POST', f.action + '/restore', {});
      expect(restored.statusCode, restored.body).toBe(operation === 'disable' ? 200 : 409);
      const rejectedAccept = await request(f.member, 'POST', '/api/invitations/accept', {
        token,
      });
      expect(rejectedAccept.statusCode).toBe(409);
      expect(rejectedAccept.json<unknown>()).toMatchObject({
        code: errorCodeNumbers.INVALID_INVITATION,
        success: false,
      });
      if (operation === 'disable') {
        expect((await request(f.member, 'GET', f.content)).statusCode).toBe(404);
        expect((await request(f.owner, 'POST', f.action + '/remove', {})).statusCode).toBe(200);
      }
      const invited = await request(f.owner, 'POST', `/api/tenants/${f.tid}/invitations`, {
        email: f.member.email,
      });
      expect(invited.statusCode, invited.body).toBe(201);
      const fresh = dto.invitationResponseSchema.parse(invited.json<unknown>());
      const accepted = await request(f.member, 'POST', '/api/invitations/accept', {
        token: inviteToken(fresh.invitationUrl),
      });
      expect(accepted.statusCode, accepted.body).toBe(200);
      expect(dto.memberSchema.parse(accepted.json<unknown>())).toMatchObject({
        role: 'member',
        status: 'active',
      });
      expect((await request(f.member, 'GET', f.content)).statusCode).toBe(404);
      expect(
        (
          await db.projectMembers.findUniqueOrThrow({
            where: { projectId_userId: { projectId: f.pid, userId: f.member.actor.userId } },
          })
        ).status,
      ).toBe('removed');
      expect(
        await db.projectMemberPeriods.count({
          where: { tenantId: f.tid, userId: f.member.actor.userId, leftAt: null },
        }),
      ).toBe(0);
      expect((await db.invitations.findUniqueOrThrow({ where: { id: inviteId } })).status).toBe(
        'revoked',
      );
    },
  );
});
