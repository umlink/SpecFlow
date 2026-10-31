import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { AccessService } from '../src/modules/access/access.service.js';
import { PrismaService } from '../src/infrastructure/database/prisma.service.js';
import { BusinessError } from '../src/common/errors/business-error.js';
import type { Actor } from '../src/modules/identity/actor.js';
import { newId } from '../src/common/utils/id.js';

let f: ScopedFixture;
let access: AccessService;
beforeAll(async () => {
  f = await scopedFixture();
  access = f.app.get(AccessService);
});
afterAll(async () => {
  await f?.cleanup();
});
async function outcome(
  actor: Actor,
  tenantId: string,
  projectId: string,
  options: { protect?: boolean; manage?: boolean; requireContent?: boolean } = {},
) {
  try {
    return { status: 200, context: await access.project(actor, tenantId, projectId, options) };
  } catch (error: unknown) {
    if (!(error instanceof BusinessError)) throw error;
    return { status: error.getStatus(), error: error.getResponse() };
  }
}
async function equivalent(
  actor = f.member,
  tenantId = f.tenantId,
  projectId = f.projectId,
  options: { manage?: boolean; requireContent?: boolean } = {},
  expected = 200,
) {
  const actual = await outcome(actor, tenantId, projectId, options);
  const reference = await outcome(actor, tenantId, projectId, { ...options, protect: true });
  expect(actual).toEqual(reference);
  expect(actual.status).toBe(expected);
}
describe('joined read-only project authorization, real MySQL', () => {
  it('uses one statement while protected qualification retains six ordered statements', async () => {
    const spy = vi.spyOn(f.app.get(PrismaService), '$queryRaw');
    try {
      await access.project(f.member, f.tenantId, f.projectId);
      expect(spy).toHaveBeenCalledTimes(1);
      spy.mockClear();
      await access.project(f.member, f.tenantId, f.projectId, { protect: true });
      expect(spy).toHaveBeenCalledTimes(6);
    } finally {
      spy.mockRestore();
    }
  });
  it('preserves missing-account, token, session and tenant-scope rejection precedence', async () => {
    await equivalent({ ...f.member, userId: newId() }, newId(), newId(), {}, 401);
    await equivalent({ ...f.member, tokenVersion: 1 }, newId(), newId(), {}, 401);
    await equivalent({ ...f.member, sessionId: newId() }, newId(), newId(), {}, 401);
    await equivalent(f.member, newId(), newId(), {}, 403);
    const missing = newId();
    await equivalent({ ...f.member, tenantId: missing }, missing, newId(), {}, 404);
    await equivalent(f.member, f.tenantId, newId(), {}, 404);
  });
  it('rejects disabled account before disabled tenant, and disabled tenant before inactive membership', async () => {
    await f.db.tenants.update({ where: { id: f.tenantId }, data: { status: 'disabled' } });
    await f.db.users.update({ where: { id: f.member.userId }, data: { status: 'disabled' } });
    await f.db.tenantMembers.update({
      where: { tenantId_userId: { tenantId: f.tenantId, userId: f.member.userId } },
      data: { status: 'disabled' },
    });
    try {
      await equivalent(f.member, f.tenantId, newId(), {}, 401);
      await f.db.users.update({ where: { id: f.member.userId }, data: { status: 'active' } });
      await equivalent(f.member, f.tenantId, newId(), {}, 403);
      await f.db.tenants.update({ where: { id: f.tenantId }, data: { status: 'active' } });
      await equivalent(f.member, f.tenantId, newId(), {}, 403);
    } finally {
      await f.db.users.update({ where: { id: f.member.userId }, data: { status: 'active' } });
      await f.db.tenants.update({ where: { id: f.tenantId }, data: { status: 'active' } });
      await f.db.tenantMembers.update({
        where: { tenantId_userId: { tenantId: f.tenantId, userId: f.member.userId } },
        data: { status: 'active' },
      });
    }
  });
  it('preserves content versus management scopes, including an Owner outside the project', async () => {
    await equivalent();
    await equivalent(f.member, f.tenantId, f.projectId, { manage: true }, 403);
    await equivalent(f.outsider, f.tenantId, f.projectId, {}, 404);
    await f.db.tenantMembers.update({
      where: { tenantId_userId: { tenantId: f.tenantId, userId: f.outsider.userId } },
      data: { role: 'owner' },
    });
    try {
      await equivalent(f.outsider, f.tenantId, f.projectId, { manage: true }, 404);
      await equivalent(f.outsider, f.tenantId, f.projectId, {
        manage: true,
        requireContent: false,
      });
      await equivalent(f.outsider, f.tenantId, f.projectId, { requireContent: false }, 404);
    } finally {
      await f.db.tenantMembers.update({
        where: { tenantId_userId: { tenantId: f.tenantId, userId: f.outsider.userId } },
        data: { role: 'member' },
      });
    }
  });
  it('observes removed project membership immediately and does not trust a stale leader role', async () => {
    const where = { projectId_userId: { projectId: f.projectId, userId: f.member.userId } };
    await f.db.projectMembers.update({ where, data: { role: 'leader' } });
    try {
      await equivalent(f.member, f.tenantId, f.projectId, { manage: true }, 403);
      await f.db.projectMembers.update({ where, data: { status: 'removed' } });
      await equivalent(f.member, f.tenantId, f.projectId, {}, 404);
    } finally {
      await f.db.projectMembers.update({ where, data: { role: 'member', status: 'active' } });
    }
  });
  it('rejects revoked and expired sessions and tolerates multiple valid rows in the session family', async () => {
    const where = { userId: f.member.userId, familyId: f.member.sessionId };
    await f.db.refreshTokens.updateMany({ where, data: { revokedAt: new Date() } });
    try {
      await equivalent(f.member, f.tenantId, f.projectId, {}, 401);
    } finally {
      await f.db.refreshTokens.updateMany({ where, data: { revokedAt: null } });
    }
    await f.db.refreshTokens.updateMany({ where, data: { expiresAt: new Date(0) } });
    try {
      await equivalent(f.member, f.tenantId, f.projectId, {}, 401);
    } finally {
      await f.db.refreshTokens.updateMany({
        where,
        data: { expiresAt: new Date(Date.now() + 3600000) },
      });
    }
    const id = newId();
    await f.db.refreshTokens.create({
      data: {
        id,
        ...where,
        userTokenVersion: 0,
        tokenHash: id.replaceAll('-', '').padEnd(64, '0'),
        expiresAt: new Date(Date.now() + 3600000),
      },
    });
    try {
      await equivalent();
    } finally {
      await f.db.refreshTokens.delete({ where: { id } });
    }
  });
  it('allows archived reads but preserves write rejection even with protect:false', async () => {
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
    try {
      await equivalent();
      await expect(
        access.project(f.member, f.tenantId, f.projectId, { write: true, protect: false }),
      ).rejects.toMatchObject({ response: { code: 'PROJECT_ARCHIVED' }, status: 409 });
    } finally {
      await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'active' } });
    }
  });
});
