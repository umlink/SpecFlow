import { cleanupRequirementSources } from './support/requirement-cleanup.js';
import { fixtureCode } from './support/business-code.js';
import { installEnvelopePayloadReader } from './support/envelope.js';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import type { Actor } from '../src/modules/identity/actor.js';
import { newId } from '../src/common/utils/id.js';
import { testDatabase } from './support/database.js';
import * as dto from '../src/modules/workspace/dto/workspace.dto.js';
import { tenantSummarySchema } from '../src/modules/identity/dto/auth.dto.js';

const db = testDatabase();
const users: string[] = [];
const tenants: string[] = [];
let app: NestFastifyApplication;
let platform: Actor;
let owner: Actor;
let person: Actor;
let outsider: Actor;
async function fixture(role = 'none'): Promise<Actor> {
  const id = newId();
  users.push(id);
  await db.users.create({
    data: {
      id,
      email: id + '@workspace.test',
      username: id,
      passwordHash: 'fixture-not-used-for-login',
      displayName: 'Fixture',
      platformRole: role,
    },
  });
  const sessionId = newId();
  await db.refreshTokens.create({
    data: {
      id: newId(),
      userId: id,
      familyId: sessionId,
      tokenHash: id.replaceAll('-', '').padEnd(64, '0'),
      userTokenVersion: 0,
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  return { userId: id, sessionId, tokenVersion: 0, tenantId: null, platformRole: role };
}
async function request(
  actor: Actor | null,
  method: 'GET' | 'POST' | 'PATCH',
  url: string,
  body?: object,
) {
  const token = actor ? await app.get(AuthService).issueAccess(actor, actor.tenantId) : null;
  return app.inject({
    method,
    url,
    headers: token ? { authorization: 'Bearer ' + token.accessToken } : {},
    ...(body ? { payload: body } : {}),
  });
}
async function organization() {
  const ownerUser = await db.users.findUniqueOrThrow({ where: { id: owner.userId } });
  const response = await request(platform, 'POST', '/api/platform/tenants', {
    name: 'Workspace fixture',
    slug: 'ws-' + newId(),
    ownerEmail: ownerUser.email,
  });
  expect(response.statusCode).toBe(200);
  const data = dto.tenantCreatedSchema.parse(response.json<unknown>());
  tenants.push(data.tenant.id);
  const token = new URL(data.invitation.invitationUrl).hash.slice('#token='.length);
  return { ...data, token };
}
async function activated() {
  const data = await organization();
  const accepted = await request(owner, 'POST', '/api/invitations/accept', { token: data.token });
  expect(accepted.statusCode).toBe(200);
  return { id: data.tenant.id, actor: { ...owner, tenantId: data.tenant.id } };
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
  platform = await fixture('platform_admin');
  owner = await fixture();
  person = await fixture();
  outsider = await fixture();
});
afterAll(async () => {
  await app?.close();
  if (tenants.length)
    await db.$transaction(
      async (tx) => {
        const where = { tenantId: { in: tenants } };
        await tx.notifications.deleteMany({ where });
        await tx.notificationPreferences.deleteMany({ where });
        await tx.auditLogs.deleteMany({ where: { OR: [where, { actorUserId: { in: users } }] } });
        await tx.idempotencyKeys.deleteMany({ where });
        await tx.aiAttempts.deleteMany({ where });
        await tx.weeklyReports.deleteMany({ where });
        await tx.aiRequests.deleteMany({ where });
        await tx.attachmentReferences.deleteMany({ where });
        await tx.attachments.deleteMany({ where });
        await tx.timeEntries.deleteMany({ where });
        await tx.timeEntryDailyTotals.deleteMany({ where });
        await tx.taskStatusHistory.deleteMany({ where });
        await tx.iterationScopeEvents.deleteMany({ where });
        await tx.tasks.deleteMany({ where });
        await tx.requirementStatusHistory.deleteMany({ where });
        await cleanupRequirementSources(tx, where);
        await tx.requirements.deleteMany({ where });
        await tx.iterationCloseSnapshots.deleteMany({ where });
        await tx.iterations.deleteMany({ where });
        await tx.projectMemberPeriods.deleteMany({ where });
        await tx.projectMembers.deleteMany({ where });
        await tx.projects.deleteMany({ where });
        await tx.invitations.deleteMany({ where });
        await tx.tenantMembers.deleteMany({ where });
        await tx.tenantSettings.deleteMany({ where });
        await tx.tenants.deleteMany({ where: { id: { in: tenants } } });
      },
      { timeout: 30000 },
    );
  if (users.length) {
    await db.auditLogs.deleteMany({ where: { actorUserId: { in: users } } });
    await db.refreshTokens.deleteMany({ where: { userId: { in: users } } });
    await db.users.deleteMany({ where: { id: { in: users } } });
  }
  await db.$disconnect();
});

describe('workspace permissions, invitations and lifecycle', () => {
  it('serializes a real nonempty three-tenant account list and preserves unavailable statuses without leaking another membership', async () => {
    const account = await fixture();
    const expected = [];
    for (const [index, state] of [
      { name: 'Active organization', status: 'active', membershipStatus: 'active' },
      { name: 'Disabled organization', status: 'disabled', membershipStatus: 'active' },
      { name: 'Disabled membership', status: 'active', membershipStatus: 'disabled' },
    ].entries()) {
      const id = newId();
      tenants.push(id);
      await db.tenants.create({
        data: {
          id,
          name: state.name,
          slug: 'ws-' + id,
          status: state.status,
          ownerUserId: owner.userId,
          activatedAt: new Date(),
        },
      });
      await db.tenantMembers.createMany({
        data: [
          { id: newId(), tenantId: id, userId: owner.userId, role: 'owner', joinedAt: new Date() },
          {
            id: newId(),
            tenantId: id,
            userId: account.userId,
            role: 'member',
            status: state.membershipStatus,
            joinedAt: new Date(Date.now() + index),
          },
        ],
      });
      expected.push({ id, ...state, role: 'member', version: 0 });
    }
    const unrelated = await activated();
    const result = await request(account, 'GET', '/api/me/tenants');
    expect(result.statusCode, result.body).toBe(200);
    expect(tenantSummarySchema.array().parse(result.json<unknown>())).toEqual(expected);
    expect(result.body).not.toContain(unrelated.id);
    expect(result.body).not.toContain('fixture-not-used-for-login');
    const empty = await request(outsider, 'GET', '/api/me/tenants');
    expect(empty.statusCode, empty.body).toBe(200);
    expect(empty.json<unknown>()).toEqual([]);
  });
  it('paginates member and invitation history with exact filtered totals and bounded pages', async () => {
    const { id, actor } = await activated();
    const fixtures = Array.from({ length: 105 }, () => newId());
    users.push(...fixtures);
    await db.users.createMany({
      data: fixtures.map((id) => ({
        id,
        email: id + '@workspace-page.test',
        username: id,
        passwordHash: 'pagination-secret-fixture',
        displayName: 'Paged fixture',
      })),
    });
    await db.tenantMembers.createMany({
      data: fixtures.map((userId, index) => ({
        id: newId(),
        tenantId: id,
        userId,
        role: 'member',
        status: index % 2 ? 'removed' : 'active',
        joinedAt: new Date(),
      })),
    });
    await db.invitations.createMany({
      data: fixtures.map((userId, index) => ({
        id: newId(),
        tenantId: id,
        type: 'member',
        email: userId + '@workspace-page.test',
        tokenHash: newId().replaceAll('-', '').padEnd(64, '0'),
        status: index % 2 ? 'revoked' : 'pending',
        createdBy: owner.userId,
        expiresAt: new Date(Date.now() + 86400000),
      })),
    });
    const members = await request(actor, 'GET', '/api/tenants/' + id + '/members');
    expect(members.statusCode, members.body).toBe(200);
    const data = dto.memberListSchema.parse(members.json<unknown>());
    expect(data.items).toHaveLength(20);
    expect(data.total).toBe(106);
    expect(data.offset).toBe(0);
    expect(data.limit).toBe(20);
    expect(members.body).not.toContain('pagination-secret-fixture');
    const filtered = dto.memberListSchema.parse(
      (
        await request(
          actor,
          'GET',
          '/api/tenants/' + id + '/members?status=removed&role=member&offset=10&limit=10',
        )
      ).json<unknown>(),
    );
    expect(filtered.total).toBe(52);
    expect(filtered.items).toHaveLength(10);
    expect(filtered.items.every((row) => row.status === 'removed' && row.role === 'member')).toBe(
      true,
    );
    const empty = dto.memberListSchema.parse(
      (
        await request(actor, 'GET', '/api/tenants/' + id + '/members?offset=999&limit=100')
      ).json<unknown>(),
    );
    expect(empty.items).toEqual([]);
    expect(empty.total).toBe(106);
    expect(
      (await request(actor, 'GET', '/api/tenants/' + id + '/members?limit=101')).statusCode,
    ).toBe(400);
    const invites = dto.invitationListSchema.parse(
      (await request(actor, 'GET', '/api/tenants/' + id + '/invitations')).json<unknown>(),
    );
    expect(invites.total).toBe(105);
    expect(invites.items).toHaveLength(20);
    expect(invites.items.every((row) => row.type === 'member')).toBe(true);
    const last = dto.invitationListSchema.parse(
      (
        await request(actor, 'GET', '/api/tenants/' + id + '/invitations?offset=100&limit=100')
      ).json<unknown>(),
    );
    expect(last.items).toHaveLength(5);
    expect(last.total).toBe(105);
    expect(new Set([...invites.items, ...last.items].map((row) => row.id)).size).toBe(25);
    expect(
      (await request(actor, 'GET', '/api/tenants/' + id + '/invitations?limit=101')).statusCode,
    ).toBe(400);
    expect(
      (await request({ ...person, tenantId: id }, 'GET', '/api/tenants/' + id + '/invitations'))
        .statusCode,
    ).toBe(403);
  });
  it('requires current platform privilege to create an organization', async () => {
    const response = await request(owner, 'POST', '/api/platform/tenants', {
      name: 'Denied',
      slug: 'denied-' + newId(),
      ownerEmail: 'x@example.test',
    });
    expect(response.statusCode).toBe(403);
  });
  it('activates a pending organization once with a bound owner invitation', async () => {
    const data = await organization();
    const inspect = await request(null, 'POST', '/api/invitations/inspect', { token: data.token });
    expect(inspect.statusCode).toBe(200);
    expect(dto.invitationInspectSchema.parse(inspect.json<unknown>()).availability).toBe(
      'available',
    );
    expect(
      (await request(outsider, 'POST', '/api/invitations/accept', { token: data.token }))
        .statusCode,
    ).toBe(403);
    expect(
      (await request(owner, 'POST', '/api/invitations/accept', { token: data.token })).statusCode,
    ).toBe(200);
    expect(
      (await request(owner, 'POST', '/api/invitations/accept', { token: data.token })).statusCode,
    ).toBe(409);
    const tenant = await db.tenants.findUniqueOrThrow({ where: { id: data.tenant.id } });
    expect(tenant.status).toBe('active');
    expect(tenant.ownerUserId).toBe(owner.userId);
    expect(await db.tenantMembers.count({ where: { tenantId: tenant.id, role: 'owner' } })).toBe(1);
  });
  it('serializes double owner acceptance and keeps one owner membership', async () => {
    const data = await organization();
    const responses = await Promise.all(
      [0, 1].map(() => request(owner, 'POST', '/api/invitations/accept', { token: data.token })),
    );
    expect(responses.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(
      await db.tenantMembers.count({ where: { tenantId: data.tenant.id, role: 'owner' } }),
    ).toBe(1);
  });
  it('restores the pending stage without reviving an invalidated old owner link', async () => {
    const data = await organization();
    const disabled = await request(
      platform,
      'POST',
      '/api/platform/tenants/' + data.tenant.id + '/disable',
      { version: 0 },
    );
    expect(disabled.statusCode).toBe(200);
    expect(
      (await request(owner, 'POST', '/api/invitations/accept', { token: data.token })).statusCode,
    ).toBe(403);
    const enabled = await request(
      platform,
      'POST',
      '/api/platform/tenants/' + data.tenant.id + '/enable',
      { version: 1 },
    );
    expect(enabled.statusCode).toBe(200);
    expect(dto.tenantSchema.parse(enabled.json<unknown>()).status).toBe('pending');
    const replace = await request(
      platform,
      'POST',
      '/api/platform/tenants/' + data.tenant.id + '/owner-invitations',
      {
        ownerEmail: (await db.users.findUniqueOrThrow({ where: { id: owner.userId } })).email,
        version: 2,
      },
    );
    expect(replace.statusCode).toBe(200);
    expect(
      (await request(owner, 'POST', '/api/invitations/accept', { token: data.token })).statusCode,
    ).toBe(409);
  });
  it('enforces bound invitations and removed members rejoin only as ordinary members', async () => {
    const { id, actor } = await activated();
    const user = await db.users.findUniqueOrThrow({ where: { id: person.userId } });
    const first = await request(actor, 'POST', `/api/tenants/${id}/invitations`, {
      email: user.email,
    });
    expect(first.statusCode).toBe(200);
    const token = new URL(
      dto.invitationResponseSchema.parse(first.json<unknown>()).invitationUrl,
    ).hash.slice(7);
    expect((await request(person, 'POST', '/api/invitations/accept', { token })).statusCode).toBe(
      200,
    );
    expect(
      (await request(actor, 'POST', `/api/tenants/${id}/invitations`, { email: user.email }))
        .statusCode,
    ).toBe(409);
    expect(
      (
        await request(actor, 'POST', `/api/tenants/${id}/members/${person.userId}/role`, {
          role: 'admin',
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await request(actor, 'POST', `/api/tenants/${id}/members/${person.userId}/remove`, {}))
        .statusCode,
    ).toBe(200);
    expect((await request(person, 'POST', '/api/invitations/accept', { token })).statusCode).toBe(
      409,
    );
    const next = await request(actor, 'POST', `/api/tenants/${id}/invitations`, {
      email: user.email,
    });
    const nextToken = new URL(
      dto.invitationResponseSchema.parse(next.json<unknown>()).invitationUrl,
    ).hash.slice(7);
    const rejoined = await request(person, 'POST', '/api/invitations/accept', { token: nextToken });
    expect(rejoined.statusCode).toBe(200);
    expect(dto.memberSchema.parse(rejoined.json<unknown>()).role).toBe('member');
  });
  it('rejects cross-tenant views and protects settings with version', async () => {
    const a = await activated();
    const b = await activated();
    expect((await request(a.actor, 'GET', `/api/tenants/${b.id}/settings`)).statusCode).toBe(403);
    const current = await request(a.actor, 'GET', `/api/tenants/${a.id}/settings`);
    expect(current.statusCode).toBe(200);
    const settings = dto.settingsResponseSchema.parse(current.json<unknown>());
    expect(
      (
        await request(a.actor, 'PATCH', `/api/tenants/${a.id}/settings`, {
          version: settings.version,
          timezone: 'UTC',
          timesheetStepHours: '0.25',
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await request(a.actor, 'PATCH', `/api/tenants/${a.id}/settings`, {
          version: settings.version,
          timezone: 'Asia/Shanghai',
        })
      ).statusCode,
    ).toBe(409);
  });
  it('only the current owner transfers ownership atomically', async () => {
    const { id, actor } = await activated();
    await db.tenantMembers.create({
      data: {
        id: newId(),
        tenantId: id,
        userId: person.userId,
        role: 'admin',
        joinedAt: new Date(),
      },
    });
    const tenant = await db.tenants.findUniqueOrThrow({ where: { id } });
    const admin = { ...person, tenantId: id };
    expect(
      (
        await request(admin, 'POST', `/api/tenants/${id}/owner-transfer`, {
          targetUserId: owner.userId,
          version: tenant.version,
        })
      ).statusCode,
    ).toBe(403);
    const transfer = await request(actor, 'POST', `/api/tenants/${id}/owner-transfer`, {
      targetUserId: person.userId,
      version: tenant.version,
    });
    expect(transfer.statusCode).toBe(200);
    expect(await db.tenantMembers.count({ where: { tenantId: id, role: 'owner' } })).toBe(1);
    expect(
      (
        await db.tenantMembers.findUniqueOrThrow({
          where: { tenantId_userId: { tenantId: id, userId: owner.userId } },
        })
      ).role,
    ).toBe('admin');
  });
  it('revocation clears permitted assignments, closes project membership and invalidates pending work atomically', async () => {
    const { id, actor } = await activated();
    await db.tenantMembers.create({
      data: {
        id: newId(),
        tenantId: id,
        userId: person.userId,
        role: 'member',
        joinedAt: new Date(),
      },
    });
    const projectId = newId();
    await db.projects.create({
      data: {
        id: projectId,
        tenantId: id,
        key: 'T',
        name: 'Test',
        leaderId: owner.userId,
        createdBy: owner.userId,
      },
    });
    await db.projectMembers.create({
      data: {
        id: newId(),
        tenantId: id,
        projectId,
        userId: person.userId,
        role: 'member',
        joinedAt: new Date(),
      },
    });
    await db.projectMemberPeriods.create({
      data: { id: newId(), tenantId: id, projectId, userId: person.userId, joinedAt: new Date() },
    });
    const taskId = newId();
    await db.tasks.create({
      data: {
        code: fixtureCode('T'),
        id: taskId,
        tenantId: id,
        projectId,
        title: 'Owned task',
        status: 'todo',
        priority: 'P2',
        assigneeId: person.userId,
        createdBy: owner.userId,
      },
    });
    const attachmentId = newId();
    await db.attachments.create({
      data: {
        id: attachmentId,
        tenantId: id,
        projectId,
        uploaderId: person.userId,
        storageKey: 'fixture/' + attachmentId,
        originalName: 'test.txt',
        mimeType: 'text/plain',
        sizeBytes: 1n,
      },
    });
    const requestId = newId();
    await db.aiRequests.create({
      data: {
        id: requestId,
        tenantId: id,
        projectId,
        userId: person.userId,
        feature: 'weekly_report',
        requestKey: requestId,
        requestParamsJson: {},
        requestMonth: '2026-10',
        status: 'processing',
        inputHash: '0'.repeat(64),
        deadlineAt: new Date(Date.now() + 60000),
      },
    });
    const url = `/api/tenants/${id}/members/${person.userId}/disable`;
    expect((await request(actor, 'POST', url, {})).statusCode).toBe(409);
    expect((await db.tasks.findUniqueOrThrow({ where: { id: taskId } })).assigneeId).toBe(
      person.userId,
    );
    expect((await request(actor, 'POST', url, { confirmUnassign: true })).statusCode).toBe(200);
    expect((await db.tasks.findUniqueOrThrow({ where: { id: taskId } })).assigneeId).toBeNull();
    expect((await db.attachments.findUniqueOrThrow({ where: { id: attachmentId } })).status).toBe(
      'deleted',
    );
    expect((await db.aiRequests.findUniqueOrThrow({ where: { id: requestId } })).status).toBe(
      'invalid',
    );
    expect(
      (await request(actor, 'POST', `/api/tenants/${id}/members/${person.userId}/restore`, {}))
        .statusCode,
    ).toBe(200);
    expect(
      (
        await db.projectMembers.findUniqueOrThrow({
          where: { projectId_userId: { projectId, userId: person.userId } },
        })
      ).status,
    ).toBe('removed');
  });
  it('switches only to current active membership and does not rotate the global session cookie', async () => {
    const { id, actor } = await activated();
    const response = await request(owner, 'POST', '/api/auth/switch-tenant', { tenantId: id });
    expect(response.statusCode).toBe(200);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(
      (await request(outsider, 'POST', '/api/auth/switch-tenant', { tenantId: id })).statusCode,
    ).toBe(403);
    expect(
      (await request(actor, 'POST', `/api/tenants/${id}/members/${owner.userId}/disable`, {}))
        .statusCode,
    ).toBe(409);
  });
});
