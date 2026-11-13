import { cleanupRequirementSources } from './support/requirement-cleanup.js';
import { fixtureCode } from './support/business-code.js';
import { installEnvelopePayloadReader } from './support/envelope.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { JwtService } from '@nestjs/jwt';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { ProjectsModule } from '../src/modules/projects/projects.module.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import { newId } from '../src/common/utils/id.js';
import {
  projectResponseSchema,
  projectListSchema,
} from '../src/modules/projects/dto/projects.dto.js';
import { testDatabase } from './support/database.js';

const db = testDatabase();
const users: string[] = [];
const tenants: string[] = [];
const projects: string[] = [];
let app: NestFastifyApplication;
let owner: string,
  leader: string,
  member: string,
  outsider: string,
  tenantId: string,
  otherTenantId: string;
const tokens = new Map<string, string>();
async function user(role = 'member') {
  const id = newId();
  users.push(id);
  await db.users.create({
    data: {
      id,
      email: id + '@projects.test',
      username: id,
      passwordHash: await app.get(AuthService).hashPassword('Project-Tests-only-42!'),
      displayName: 'Project ' + role,
    },
  });
  return id;
}
async function session(userId: string, tid: string) {
  const sid = newId();
  await db.refreshTokens.create({
    data: {
      id: newId(),
      userId,
      familyId: sid,
      tokenHash: newId().replaceAll('-', '').padEnd(64, '0'),
      userTokenVersion: 0,
      expiresAt: new Date(Date.now() + 86400000),
    },
  });
  return new JwtService().signAsync(
    { sub: userId, sid, tokenVersion: 0, tenantId: tid },
    {
      secret: process.env.JWT_ACCESS_SECRET,
      algorithm: 'HS256',
      issuer: 'aiflow',
      audience: 'aiflow-web',
      expiresIn: 900,
    },
  );
}
function request(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  userId: string,
  path: string,
  payload?: object,
  key = newId(),
) {
  return app.inject({
    method,
    url: '/api/tenants/' + tenantId + '/projects' + path,
    headers: { authorization: 'Bearer ' + tokens.get(userId), 'idempotency-key': key },
    ...(payload ? { payload } : {}),
  });
}
async function project() {
  const response = await request('POST', leader, '', {
    key: 'P' + projects.length,
    name: 'Test project',
  });
  expect(response.statusCode, response.body).toBe(200);
  const row = projectResponseSchema.parse(response.json<unknown>());
  projects.push(row.id);
  return row;
}
beforeAll(async () => {
  const module = await Test.createTestingModule({ imports: [AppModule, ProjectsModule] }).compile();
  app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  await setupApp(app);

  installEnvelopePayloadReader(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  owner = await user('owner');
  leader = await user('leader');
  member = await user();
  outsider = await user('outsider');
  tenantId = newId();
  otherTenantId = newId();
  tenants.push(tenantId, otherTenantId);
  for (const id of tenants)
    await db.tenants.create({
      data: {
        id,
        name: 'Projects test',
        slug: id,
        status: 'active',
        ownerUserId: owner,
        activatedAt: new Date(),
      },
    });
  for (const [id, role] of [
    [owner, 'owner'],
    [leader, 'member'],
    [member, 'member'],
    [outsider, 'member'],
  ]) {
    if (!id || !role) throw new Error('Invalid fixture');
    await db.tenantMembers.create({
      data: { id: newId(), tenantId, userId: id, role, status: 'active', joinedAt: new Date() },
    });
    tokens.set(id, await session(id, tenantId));
  }
});
afterAll(async () => {
  await app?.close();
  await db.$transaction(async (tx) => {
    await tx.idempotencyKeys.deleteMany({ where: { tenantId: { in: tenants } } });
    await tx.auditLogs.deleteMany({ where: { tenantId: { in: tenants } } });
    await tx.attachments.deleteMany({ where: { projectId: { in: projects } } });
    await tx.aiRequests.deleteMany({ where: { projectId: { in: projects } } });
    await tx.tasks.deleteMany({ where: { projectId: { in: projects } } });
    await cleanupRequirementSources(tx, { projectId: { in: projects } });
    await tx.requirements.deleteMany({ where: { projectId: { in: projects } } });
    await tx.projectMemberPeriods.deleteMany({ where: { projectId: { in: projects } } });
    await tx.projectMembers.deleteMany({ where: { projectId: { in: projects } } });
    await tx.projects.deleteMany({ where: { id: { in: projects } } });
    await tx.tenantMembers.deleteMany({ where: { tenantId: { in: tenants } } });
    await tx.tenants.deleteMany({ where: { id: { in: tenants } } });
    await tx.refreshTokens.deleteMany({ where: { userId: { in: users } } });
    await tx.users.deleteMany({ where: { id: { in: users } } });
  });
  await db.$disconnect();
});

describe('project access with real Fastify/MySQL', () => {
  it('creates a project, leader membership and historical interval atomically', async () => {
    const row = await project();
    expect(row.leader.id).toBe(leader);
    expect(
      await db.projectMembers.count({
        where: { projectId: row.id, userId: leader, role: 'leader', status: 'active' },
      }),
    ).toBe(1);
    expect(
      await db.projectMemberPeriods.count({ where: { projectId: row.id, leftAt: null } }),
    ).toBe(1);
    expect((await request('GET', leader, '/' + row.id)).statusCode).toBe(200);
    expect(
      projectListSchema
        .parse((await request('GET', leader, '')).json<unknown>())
        .items.map((item) => item.id),
    ).toContain(row.id);
  });
  it('keeps nonmember Owner management separate from content access and rejects cross tenant', async () => {
    const row = await project();
    expect((await request('GET', owner, '/' + row.id)).statusCode).toBe(404);
    expect((await request('GET', owner, '/' + row.id + '/management')).statusCode).toBe(200);
    expect((await request('GET', outsider, '/' + row.id + '/management')).statusCode).toBe(403);
    const cross = await app.inject({
      method: 'GET',
      url: '/api/tenants/' + otherTenantId + '/projects/' + row.id,
      headers: { authorization: 'Bearer ' + tokens.get(owner) },
    });
    expect(cross.statusCode).toBe(403);
  });
  it('requires idempotency keys, rejects stale versions and enforces project leader protection', async () => {
    const absent = await app.inject({
      method: 'POST',
      url: '/api/tenants/' + tenantId + '/projects',
      headers: { authorization: 'Bearer ' + tokens.get(leader) },
      payload: { key: 'NoKey', name: 'No key' },
    });
    expect(absent.statusCode).toBe(400);
    const row = await project();
    expect(
      (await request('PATCH', leader, '/' + row.id, { version: 99, name: 'stale' })).statusCode,
    ).toBe(409);
    expect((await request('DELETE', owner, '/' + row.id + '/members/' + leader)).statusCode).toBe(
      409,
    );
    expect(
      (await request('PATCH', outsider, '/' + row.id, { version: 0, name: 'forbidden' }))
        .statusCode,
    ).toBe(403);
  });
  it('supports archive safety management while blocking basic content edits', async () => {
    const row = await project();
    expect(
      (await request('POST', owner, '/' + row.id + '/archive', { version: 0 })).statusCode,
    ).toBe(200);
    expect(
      (await request('PATCH', owner, '/' + row.id, { version: 1, name: 'blocked' })).statusCode,
    ).toBe(409);
    expect(
      (await request('POST', owner, '/' + row.id + '/members', { userId: member })).statusCode,
    ).toBe(200);
    expect((await request('GET', member, '/' + row.id)).statusCode).toBe(200);
    expect((await request('GET', member, '/' + row.id + '/member-candidates')).statusCode).toBe(
      200,
    );
    expect((await request('GET', member, '/' + row.id + '/members')).statusCode).toBe(403);
    expect(
      (
        await request('POST', owner, '/' + row.id + '/leader-transfer', {
          version: 1,
          targetUserId: member,
        })
      ).statusCode,
    ).toBe(200);
    expect((await request('DELETE', owner, '/' + row.id + '/members/' + leader)).statusCode).toBe(
      204,
    );
    expect((await request('GET', leader, '/' + row.id)).statusCode).toBe(404);
    expect(
      (await request('POST', owner, '/' + row.id + '/restore', { version: 2 })).statusCode,
    ).toBe(200);
  });
  it('requires unassignment confirmation and invalidates pending uploads/AI without restoring them', async () => {
    const row = await project();
    await request('POST', leader, '/' + row.id + '/members', { userId: member });
    const taskId = newId();
    await db.tasks.create({
      data: {
        code: fixtureCode('T'),
        id: taskId,
        tenantId,
        projectId: row.id,
        title: 'Owned task',
        priority: 'P1',
        assigneeId: member,
        createdBy: leader,
      },
    });
    const attachmentId = newId();
    await db.attachments.create({
      data: {
        id: attachmentId,
        tenantId,
        projectId: row.id,
        uploaderId: member,
        storageKey: attachmentId,
        originalName: 'test.png',
        mimeType: 'image/png',
        sizeBytes: 10,
        status: 'temp',
      },
    });
    const requestId = newId();
    await db.aiRequests.create({
      data: {
        id: requestId,
        tenantId,
        projectId: row.id,
        userId: member,
        feature: 'breakdown',
        requestKey: newId(),
        requestParamsJson: {},
        requestMonth: '2026-10',
        status: 'processing',
        inputHash: '0'.repeat(64),
        deadlineAt: new Date(Date.now() + 100000),
      },
    });
    expect((await request('DELETE', leader, '/' + row.id + '/members/' + member)).statusCode).toBe(
      409,
    );
    expect(
      (
        await request(
          'DELETE',
          leader,
          '/' + row.id + '/members/' + member + '?confirmUnassign=true',
        )
      ).statusCode,
    ).toBe(204);
    expect((await db.tasks.findUniqueOrThrow({ where: { id: taskId } })).assigneeId).toBeNull();
    expect((await db.attachments.findUniqueOrThrow({ where: { id: attachmentId } })).status).toBe(
      'deleted',
    );
    expect((await db.aiRequests.findUniqueOrThrow({ where: { id: requestId } })).status).toBe(
      'invalid',
    );
    expect((await request('GET', member, '/' + row.id)).statusCode).toBe(404);
    await request('POST', leader, '/' + row.id + '/members', { userId: member });
    expect(
      await db.projectMemberPeriods.count({ where: { projectId: row.id, userId: member } }),
    ).toBe(2);
    expect((await db.attachments.findUniqueOrThrow({ where: { id: attachmentId } })).status).toBe(
      'deleted',
    );
  });
  it('serializes same-version writes and replays a create without duplicating the project', async () => {
    const key = newId();
    const body = { key: 'Replay' + projects.length, name: 'Replay' };
    const responses = await Promise.all([
      request('POST', leader, '', body, key),
      request('POST', leader, '', body, key),
    ]);
    expect(responses.map((row) => row.statusCode)).toEqual([200, 200]);
    const first = projectResponseSchema.parse(responses[0]?.json<unknown>());
    const second = projectResponseSchema.parse(responses[1]?.json<unknown>());
    projects.push(first.id);
    expect(second.id).toBe(first.id);
    const updates = await Promise.all([
      request('PATCH', leader, '/' + first.id, { version: 0, name: 'First' }),
      request('PATCH', leader, '/' + first.id, { version: 0, name: 'Second' }),
    ]);
    expect(updates.map((row) => row.statusCode).sort()).toEqual([200, 409]);
  });

  it('rejects a globally disabled target and accepts explicit date clearing only', async () => {
    const row = await project();
    await db.users.update({ where: { id: outsider }, data: { status: 'disabled' } });
    try {
      expect(
        (await request('POST', leader, '/' + row.id + '/members', { userId: outsider })).statusCode,
      ).toBe(400);
    } finally {
      await db.users.update({ where: { id: outsider }, data: { status: 'active' } });
    }
    expect(
      (
        await request('PATCH', leader, '/' + row.id, {
          version: 0,
          startDate: '2026-10-29',
          endDate: '2026-10-28',
        })
      ).statusCode,
    ).toBe(400);
    const update = await request('PATCH', leader, '/' + row.id, {
      version: 0,
      startDate: '2026-10-28',
      endDate: '2026-10-29',
    });
    expect(update.statusCode).toBe(200);
    const clear = await request('PATCH', leader, '/' + row.id, {
      version: 1,
      startDate: null,
      endDate: null,
    });
    expect(clear.statusCode).toBe(200);
    expect(projectResponseSchema.parse(clear.json<unknown>()).startDate).toBeNull();
  });

  it('rechecks tenant and global membership state rather than using token roles', async () => {
    const row = await project();
    await db.tenantMembers.update({
      where: { tenantId_userId: { tenantId, userId: leader } },
      data: { status: 'disabled' },
    });
    expect((await request('GET', leader, '/' + row.id)).statusCode).toBe(403);
    await db.tenantMembers.update({
      where: { tenantId_userId: { tenantId, userId: leader } },
      data: { status: 'active' },
    });
    await db.tenants.update({ where: { id: tenantId }, data: { status: 'disabled' } });
    expect((await request('GET', owner, '/' + row.id + '/management')).statusCode).toBe(403);
    await db.tenants.update({ where: { id: tenantId }, data: { status: 'active' } });
  });
  it('revokes a member with large assignment sets atomically without per-object locks', async () => {
    const row = await project();
    expect(
      (await request('POST', leader, '/' + row.id + '/members', { userId: member })).statusCode,
    ).toBe(200);
    await db.requirements.createMany({
      data: Array.from({ length: 1000 }, (_, i) => ({
        code: fixtureCode('R'),
        id: newId(),
        tenantId,
        projectId: row.id,
        title: 'Bulk requirement ' + i,
        priority: 'P2',
        assigneeId: member,
        createdBy: leader,
      })),
    });
    await db.tasks.createMany({
      data: Array.from({ length: 1000 }, (_, i) => ({
        code: fixtureCode('T'),
        id: newId(),
        tenantId,
        projectId: row.id,
        title: 'Bulk task ' + i,
        priority: 'P2',
        assigneeId: member,
        createdBy: leader,
      })),
    });
    const terminalId = newId();
    await db.tasks.create({
      data: {
        code: fixtureCode('T'),
        id: terminalId,
        tenantId,
        projectId: row.id,
        title: 'Historical done',
        priority: 'P2',
        status: 'done',
        assigneeId: member,
        createdBy: leader,
      },
    });
    await db.attachments.createMany({
      data: Array.from({ length: 100 }, () => {
        const id = newId();
        return {
          id,
          tenantId,
          projectId: row.id,
          uploaderId: member,
          storageKey: 'bulk/' + id,
          originalName: 'draft.txt',
          mimeType: 'text/plain',
          sizeBytes: 1n,
          status: 'temp',
          expiresAt: new Date(Date.now() + 86400000),
        };
      }),
    });
    expect((await request('DELETE', leader, '/' + row.id + '/members/' + member)).statusCode).toBe(
      409,
    );
    const response = await request(
      'DELETE',
      leader,
      '/' + row.id + '/members/' + member + '?confirmUnassign=true',
    );
    expect(response.statusCode, response.body).toBe(204);
    expect(
      await db.tasks.count({
        where: { tenantId, projectId: row.id, status: 'todo', assigneeId: null, version: 1 },
      }),
    ).toBe(1000);
    expect(
      await db.requirements.count({
        where: { tenantId, projectId: row.id, assigneeId: null, version: 1 },
      }),
    ).toBe(1000);
    expect((await db.tasks.findUniqueOrThrow({ where: { id: terminalId } })).assigneeId).toBe(
      member,
    );
    expect(
      await db.attachments.count({ where: { tenantId, projectId: row.id, status: 'deleted' } }),
    ).toBe(100);
  });
});
