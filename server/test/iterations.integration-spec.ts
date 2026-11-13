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
import {
  iterationResponseSchema,
  iterationListResponse,
} from '../src/modules/iterations/dto/iterations.dto.js';

const db = testDatabase(),
  tenantId = newId(),
  projectId = newId();
const users: string[] = [];
let app: NestFastifyApplication, leader: Actor, member: Actor, outsider: Actor;
const base = `/api/tenants/${tenantId}/projects/${projectId}/iterations`;
async function user(joined: boolean, role = 'member'): Promise<Actor> {
  const id = newId(),
    sessionId = newId();
  users.push(id);
  await db.users.create({
    data: {
      id,
      email: id + '@iterations.test',
      username: id,
      passwordHash: 'fixture-no-login',
      displayName: role,
    },
  });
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
  if (joined)
    await db.tenantMembers.create({
      data: {
        id: newId(),
        tenantId,
        userId: id,
        role: role === 'leader' ? 'owner' : 'member',
        joinedAt: new Date(),
      },
    });
  return { userId: id, sessionId, tokenVersion: 0, tenantId, platformRole: 'none' };
}
async function req(
  actor: Actor,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path = '',
  payload?: object,
  key = newId(),
) {
  const token = await app.get(AuthService).issueAccess(actor, actor.tenantId);
  return app.inject({
    method,
    url: base + path,
    headers: { authorization: 'Bearer ' + token.accessToken, 'idempotency-key': key },
    ...(payload ? { payload } : {}),
  });
}
const input = {
  name: 'Plan',
  goalMd: 'A goal',
  plannedStartDate: '2026-10-01',
  plannedEndDate: '2026-10-30',
};
async function create() {
  const r = await req(leader, 'POST', '', input);
  expect(r.statusCode, r.body).toBe(200);
  return iterationResponseSchema.parse(r.json<unknown>());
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
  await db.tenants.create({
    data: {
      id: tenantId,
      name: 'Iterations test',
      slug: tenantId,
      status: 'active',
      activatedAt: new Date(),
    },
  });
  leader = await user(true, 'leader');
  member = await user(true);
  outsider = await user(false);
  await db.tenants.update({ where: { id: tenantId }, data: { ownerUserId: leader.userId } });
  await db.tenantSettings.create({ data: { tenantId, notificationDefaults: {} } });
  await db.projects.create({
    data: {
      id: projectId,
      tenantId,
      key: 'ITER',
      name: 'Iterations',
      leaderId: leader.userId,
      createdBy: leader.userId,
    },
  });
  for (const actor of [leader, member])
    await db.projectMembers.create({
      data: {
        id: newId(),
        tenantId,
        projectId,
        userId: actor.userId,
        role: actor === leader ? 'leader' : 'member',
        joinedAt: new Date(),
      },
    });
});
afterAll(async () => {
  await app?.close();
  await db.$transaction(
    async (tx) => {
      const where = { tenantId };
      await tx.jobs.deleteMany({ where: { dedupeKey: { contains: tenantId } } });
      const attachments = await tx.attachments.findMany({ where, select: { id: true } });
      await tx.jobs.deleteMany({
        where: { dedupeKey: { in: attachments.map((row) => 'attachment.delete.' + row.id) } },
      });
      await tx.notifications.deleteMany({ where });
      await tx.auditLogs.deleteMany({ where });
      await tx.idempotencyKeys.deleteMany({ where });
      await tx.attachmentReferences.deleteMany({ where });
      await tx.attachments.deleteMany({ where });
      await cleanupRequirementSources(tx, where);
      await tx.requirements.deleteMany({ where });
      await tx.iterationScopeEvents.deleteMany({ where });
      await tx.iterationCloseSnapshots.deleteMany({ where });
      await tx.iterations.deleteMany({ where });
      await tx.projectMembers.deleteMany({ where });
      await tx.projects.deleteMany({ where });
      await tx.tenantMembers.deleteMany({ where });
      await tx.tenantSettings.deleteMany({ where });
      await tx.tenants.delete({ where: { id: tenantId } });
    },
    { timeout: 30000 },
  );
  await db.refreshTokens.deleteMany({ where: { userId: { in: users } } });
  await db.users.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});
describe('iteration planned maintenance', () => {
  it('checks current project membership and management rather than token role', async () => {
    expect((await req(member, 'POST', '', input)).statusCode).toBe(403);
    expect((await req(outsider, 'GET')).statusCode).toBe(403);
    const row = await create();
    expect((await req(member, 'GET', '/' + row.id)).statusCode).toBe(200);
    expect((await req({ ...leader, tenantId: newId() }, 'GET')).statusCode).toBe(403);
  });
  it('creates idempotently, returns precise bounded lists, rejects protected fields and invalid dates', async () => {
    const key = newId();
    const responses = await Promise.all([
      req(leader, 'POST', '', input, key),
      req(leader, 'POST', '', input, key),
    ]);
    expect(responses.map((row) => row.statusCode)).toEqual([200, 200]);
    expect(responses[0]?.json()).toEqual(responses[1]?.json());
    const conflict = await req(leader, 'POST', '', { ...input, name: 'different' }, key);
    expect(conflict.statusCode).toBe(409);
    expect(
      (await req(leader, 'POST', '', { ...input, plannedEndDate: '2026-02-30' })).statusCode,
    ).toBe(400);
    expect((await req(leader, 'POST', '', { ...input, status: 'active' })).statusCode).toBe(400);
    const page = await req(member, 'GET', '?limit=1&status=planned');
    expect(page.statusCode, page.body).toBe(200);
    const data = iterationListResponse.parse(page.json<unknown>());
    expect(data.items).toHaveLength(1);
    expect(data.items[0]).not.toHaveProperty('goalMd');
    expect(data.total).toBeGreaterThan(1);
  });
  it('serializes same-version edits and validates the combined date range', async () => {
    const row = await create();
    const responses = await Promise.all([
      req(leader, 'PATCH', '/' + row.id, { version: 0, name: 'one' }),
      req(leader, 'PATCH', '/' + row.id, { version: 0, name: 'two' }),
    ]);
    expect(responses.map((row) => row.statusCode).sort()).toEqual([200, 409]);
    expect(
      (await req(leader, 'PATCH', '/' + row.id, { version: 1, plannedStartDate: '2026-11-01' }))
        .statusCode,
    ).toBe(400);
    await db.iterations.update({
      where: { id: row.id },
      data: { status: 'completed', actualStartedAt: new Date(), actualEndedAt: new Date() },
    });
    expect(
      (await req(leader, 'PATCH', '/' + row.id, { version: 1, name: 'forbidden' })).statusCode,
    ).toBe(409);
  });
  it('refuses nonempty plans, but deletes an emptied never-started plan and preserves scope history', async () => {
    const row = await create(),
      rid = newId();
    await db.requirements.create({
      data: {
        code: fixtureCode('R'),
        id: rid,
        tenantId,
        projectId,
        iterationId: row.id,
        title: 'Requirement',
        priority: 'medium',
        createdBy: leader.userId,
      },
    });
    expect((await req(leader, 'DELETE', '/' + row.id + '?version=0')).statusCode).toBe(409);
    await db.requirements.update({ where: { id: rid }, data: { iterationId: null } });
    const eventId = newId();
    await db.iterationScopeEvents.create({
      data: {
        id: eventId,
        tenantId,
        iterationId: row.id,
        objectType: 'requirement',
        requirementId: rid,
        eventType: 'removed',
        effectiveDate: new Date('2026-10-28'),
        actorId: leader.userId,
        metadata: {},
      },
    });
    expect((await req(leader, 'DELETE', '/' + row.id + '?version=0')).statusCode).toBe(204);
    expect(await db.iterationScopeEvents.count({ where: { id: eventId } })).toBe(1);
    expect((await req(leader, 'GET', '/' + row.id)).statusCode).toBe(404);
  });
  it('binds attachments atomically and removes orphan references without cloud I/O in the transaction', async () => {
    const aid = newId();
    await db.attachments.create({
      data: {
        id: aid,
        tenantId,
        projectId,
        uploaderId: leader.userId,
        storageKey: 'test/' + aid,
        originalName: 'test.txt',
        mimeType: 'text/plain',
        sizeBytes: 1n,
        status: 'temp',
        expiresAt: new Date(Date.now() + 3600000),
        uploadCompletedAt: new Date(),
      },
    });
    const response = await req(leader, 'POST', '', { ...input, attachments: { mountIds: [aid] } });
    expect(response.statusCode, response.body).toBe(200);
    const row = iterationResponseSchema.parse(response.json<unknown>());
    expect((await db.attachments.findUniqueOrThrow({ where: { id: aid } })).status).toBe('active');
    expect(
      (
        await req(leader, 'PATCH', '/' + row.id, {
          version: 0,
          attachments: { mountIds: [] },
          goalMd: '',
        })
      ).statusCode,
    ).toBe(200);
    expect((await db.attachments.findUniqueOrThrow({ where: { id: aid } })).status).toBe('deleted');
  });
  it('rejects archived writes and revocation with a previously issued token', async () => {
    const row = await create();
    await db.projects.update({ where: { id: projectId }, data: { status: 'archived' } });
    expect(
      (await req(leader, 'PATCH', '/' + row.id, { version: 0, name: 'blocked' })).statusCode,
    ).toBe(409);
    expect((await req(member, 'GET', '/' + row.id)).statusCode).toBe(200);
    await db.projects.update({ where: { id: projectId }, data: { status: 'active' } });
    await db.projectMembers.update({
      where: { projectId_userId: { projectId, userId: member.userId } },
      data: { status: 'removed' },
    });
    expect((await req(member, 'GET', '/' + row.id)).statusCode).toBe(404);
  });
});
