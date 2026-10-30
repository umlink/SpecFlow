import ExcelJS from 'exceljs';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { newId } from '../src/common/utils/id.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import type { Actor } from '../src/modules/identity/actor.js';
import { WorkspaceService } from '../src/modules/workspace/workspace.service.js';
import { ProjectsService } from '../src/modules/projects/projects.service.js';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';

let a: ScopedFixture, b: ScopedFixture;
async function token(f: ScopedFixture, actor: Actor) {
  return (await f.app.get(AuthService).issueAccess(actor, actor.tenantId)).accessToken;
}
async function call(
  f: ScopedFixture,
  actor: Actor,
  path: string,
  method: 'GET' | 'POST' | 'PATCH' = 'GET',
  payload?: object,
) {
  return f.app.inject({
    method,
    url: '/api' + path,
    headers: { authorization: 'Bearer ' + (await token(f, actor)), 'idempotency-key': newId() },
    ...(payload ? { payload } : {}),
  });
}
const base = (f: ScopedFixture) => `/tenants/${f.tenantId}/projects/${f.projectId}`;
async function task(f: ScopedFixture, title: string, key = newId()) {
  const result = await f.request(
    f.member,
    'POST',
    '/tasks',
    { title, descriptionMd: 'PRIVATE DESCRIPTION', priority: 'P2' },
    key,
  );
  expect(result.statusCode, result.body).toBe(201);
  return result.json<{ id: string; version: number }>();
}
beforeAll(async () => {
  a = await scopedFixture();
  b = await scopedFixture();
});
afterAll(async () => {
  await b?.cleanup();
  await a?.cleanup();
});

describe('cross-module security regression with real guards and MySQL', () => {
  it('marks all read only in the current tenant when the same user has real unread records in two tenants', async () => {
    await b.db.tenantMembers.create({
      data: {
        id: newId(),
        tenantId: b.tenantId,
        userId: a.member.userId,
        role: 'member',
        joinedAt: new Date(),
      },
    });
    const id = newId();
    await b.db.notifications.create({
      data: {
        id,
        tenantId: b.tenantId,
        projectId: b.projectId,
        userId: a.member.userId,
        type: 'comment',
        documentType: 'task',
        documentId: newId(),
        titleSnapshot: 'Other tenant old title',
        dedupeKey: id,
      },
    });
    const actor = { ...a.member, tenantId: b.tenantId };
    expect(
      (await call(a, actor, `/tenants/${b.tenantId}/notifications/unread-count`)).json<{
        count: number;
      }>().count,
    ).toBe(1);
    expect(
      (await call(a, a.member, `/tenants/${a.tenantId}/notifications/read-all`, 'POST')).statusCode,
    ).toBe(204);
    expect(
      (await call(a, actor, `/tenants/${b.tenantId}/notifications/unread-count`)).json<{
        count: number;
      }>().count,
    ).toBe(1);
    expect((await b.db.notifications.findUniqueOrThrow({ where: { id } })).readAt).toBeNull();
  });
  it('uses current account tokenVersion and family revocation across business reads', async () => {
    const access = await token(a, a.member),
      path = '/api' + base(a) + '/tasks';
    const request = () =>
      a.app.inject({ method: 'GET', url: path, headers: { authorization: 'Bearer ' + access } });
    expect((await request()).statusCode).toBe(200);
    try {
      await a.db.users.update({ where: { id: a.member.userId }, data: { tokenVersion: 1 } });
      expect((await request()).statusCode).toBe(401);
    } finally {
      await a.db.users.update({ where: { id: a.member.userId }, data: { tokenVersion: 0 } });
    }
    try {
      await a.db.refreshTokens.updateMany({
        where: { userId: a.member.userId, familyId: a.member.sessionId },
        data: { revokedAt: new Date() },
      });
      expect((await request()).statusCode).toBe(401);
    } finally {
      await a.db.refreshTokens.updateMany({
        where: { userId: a.member.userId, familyId: a.member.sessionId },
        data: { revokedAt: null },
      });
    }
  });
  it('ignores forged JWT roles and applies current DB grants without minting a new token', async () => {
    const access = await new JwtService().signAsync(
      {
        sub: a.member.userId,
        sid: a.member.sessionId,
        tokenVersion: 0,
        tenantId: a.tenantId,
        role: 'owner',
        platformRole: 'platform_admin',
      },
      {
        secret: process.env.JWT_ACCESS_SECRET,
        algorithm: 'HS256',
        issuer: 'aiflow',
        audience: 'aiflow-web',
        expiresIn: 900,
      },
    );
    const request = (url: string) =>
      a.app.inject({ method: 'GET', url, headers: { authorization: 'Bearer ' + access } });
    expect((await request('/api/platform/tenants')).statusCode).toBe(403);
    expect((await request(`/api/tenants/${a.tenantId}/settings`)).statusCode).toBe(403);
    try {
      await a.db.tenantMembers.update({
        where: { tenantId_userId: { tenantId: a.tenantId, userId: a.member.userId } },
        data: { role: 'admin' },
      });
      expect((await request(`/api/tenants/${a.tenantId}/settings`)).statusCode).toBe(200);
    } finally {
      await a.db.tenantMembers.update({
        where: { tenantId_userId: { tenantId: a.tenantId, userId: a.member.userId } },
        data: { role: 'member' },
      });
    }
  });
  it('keeps lists, exact counts, search and Excel scoped to tenant/project membership', async () => {
    const first = await task(a, '=private-A-formula'),
      foreign = await task(b, 'NEVER-LEAK-B');
    const list = await a.request(a.member, 'GET', '/tasks');
    expect(list.statusCode, list.body).toBe(200);
    expect(list.json<{ total: number }>().total).toBe(1);
    expect(list.body).not.toContain(foreign.id);
    expect(list.body).not.toContain('PRIVATE DESCRIPTION');
    expect(
      (await call(a, a.member, `/tenants/${a.tenantId}/projects/${b.projectId}/tasks`)).statusCode,
    ).toBe(404);
    expect((await call(a, a.member, base(b) + '/tasks/' + foreign.id)).statusCode).toBe(403);
    const out = await a.request(a.outsider, 'GET', '/tasks');
    expect(out.statusCode).toBe(404);
    expect(out.body).not.toContain(first.id);
    const csv = await a.request(a.member, 'GET', '/exports/tasks.xlsx?limit=1');
    expect(csv.statusCode, csv.body).toBe(200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.read(Readable.from([csv.rawPayload]));
    const sheet = workbook.getWorksheet(1);
    expect(sheet?.getCell('C2').value).toBe('=private-A-formula');
    expect(sheet?.getCell('C2').type).toBe(ExcelJS.ValueType.String);
    expect(JSON.stringify(sheet?.getSheetValues())).not.toContain('NEVER-LEAK-B');
    expect(csv.headers['cache-control']).toBe('private, no-store');
    const search = await call(a, a.member, `/tenants/${a.tenantId}/search?q=NEVER-LEAK-B`);
    expect(search.statusCode, search.body).toBe(200);
    expect(search.body).not.toContain(foreign.id);
    expect((await a.request(a.outsider, 'GET', '/exports/tasks.xlsx')).statusCode).toBe(404);
  });
  it('refuses member-level personal filters and time Excel while keeping project aggregates accessible', async () => {
    const range = 'startDate=2026-01-01&endDate=2026-01-02';
    expect(
      (await a.request(a.member, 'GET', '/time-summary?' + range + '&groupBy=user')).statusCode,
    ).toBe(403);
    expect(
      (await a.request(a.member, 'GET', '/time-summary?' + range + '&userId=' + a.leader.userId))
        .statusCode,
    ).toBe(403);
    expect(
      (await a.request(a.member, 'GET', '/exports/time-entries.xlsx?' + range)).statusCode,
    ).toBe(403);
    const total = await a.request(a.member, 'GET', '/time-summary?' + range);
    expect(total.statusCode, total.body).toBe(200);
  });
  it('does not replay a deleted comment body or accept a foreign source with a reused create key', async () => {
    const source = await task(a, 'Comment source'),
      key = newId(),
      input = { documentType: 'task', documentId: source.id, bodyMd: 'SENSITIVE COMMENT REPLAY' };
    const created = await a.request(a.member, 'POST', '/comments', input, key);
    expect(created.statusCode, created.body).toBe(201);
    const comment = created.json<{ id: string }>();
    expect(
      (
        await a.request(
          a.member,
          'DELETE',
          '/comments/' + comment.id + '?version=0',
          undefined,
          newId(),
        )
      ).statusCode,
    ).toBe(204);
    const replay = await a.request(a.member, 'POST', '/comments', input, key);
    expect(replay.statusCode, replay.body).toBe(404);
    expect(replay.body).not.toContain('SENSITIVE COMMENT REPLAY');
    const foreign = await task(b, 'Foreign comment target');
    expect(
      (await a.request(a.member, 'POST', '/comments', { ...input, documentId: foreign.id }, key))
        .statusCode,
    ).toBe(404);
  });
  it('invalidates in-flight file/AI intents on tenant-member disable and never restores project access implicitly', async () => {
    const fileId = newId(),
      requestId = newId();
    await a.db.attachments.create({
      data: {
        id: fileId,
        tenantId: a.tenantId,
        projectId: a.projectId,
        uploaderId: a.member.userId,
        storageKey: 'security-fixture/' + fileId,
        originalName: 'pending.txt',
        mimeType: 'text/plain',
        sizeBytes: 1,
        expiresAt: new Date(Date.now() + 86400000),
      },
    });
    await a.db.aiRequests.create({
      data: {
        id: requestId,
        tenantId: a.tenantId,
        projectId: a.projectId,
        userId: a.member.userId,
        feature: 'weekly_report',
        requestKey: requestId,
        requestParamsJson: {},
        requestMonth: '2026-10',
        status: 'processing',
        inputHash: '0'.repeat(64),
        deadlineAt: new Date(Date.now() + 60000),
      },
    });
    await a.app
      .get(WorkspaceService)
      .memberAction(a.leader, a.tenantId, a.member.userId, 'disable', true);
    expect((await a.db.attachments.findUniqueOrThrow({ where: { id: fileId } })).status).toBe(
      'deleted',
    );
    expect((await a.db.aiRequests.findUniqueOrThrow({ where: { id: requestId } })).status).toBe(
      'invalid',
    );
    expect((await a.request(a.member, 'GET', '/tasks')).statusCode).toBe(403);
    await a.app
      .get(WorkspaceService)
      .memberAction(a.leader, a.tenantId, a.member.userId, 'restore');
    expect((await a.request(a.member, 'GET', '/tasks')).statusCode).toBe(404);
    await a.app
      .get(ProjectsService)
      .addMember(a.leader, a.tenantId, a.projectId, a.member.userId, newId());
    expect((await a.request(a.member, 'GET', '/tasks')).statusCode).toBe(200);
    expect((await a.db.attachments.findUniqueOrThrow({ where: { id: fileId } })).status).toBe(
      'deleted',
    );
    expect((await a.db.aiRequests.findUniqueOrThrow({ where: { id: requestId } })).status).toBe(
      'invalid',
    );
  });
  it('enforces Origin and CSRF on encoded static aliases before reaching public auth handlers', async () => {
    for (const url of [
      '/api/auth/%6cogin',
      '/api/%61uth/login',
      '/api/auth/password-resets/%63omplete',
    ]) {
      const result = await a.app.inject({
        method: 'POST',
        url,
        headers: { origin: 'https://foreign.invalid' },
        payload: {},
      });
      expect(result.statusCode, result.body).toBe(403);
      const missing = await a.app.inject({
        method: 'POST',
        url,
        headers: { origin: process.env.APP_ORIGIN ?? 'http://127.0.0.1:5173' },
        payload: {},
      });
      expect(missing.statusCode, missing.body).toBe(403);
      expect(missing.body).not.toMatch(/SELECT|DATABASE_URL|stack|passwordHash/u);
    }
  });
  it('completes a requirement without completing its running task, and rejects terminal moves', async () => {
    const created = await a.request(a.member, 'POST', '/requirements', {
      title: 'No implicit task completion',
    });
    expect(created.statusCode, created.body).toBe(201);
    const req = created.json<{ id: string }>();
    const linked = await a.request(a.member, 'POST', '/tasks', {
      title: 'Keeps running',
      requirementId: req.id,
    });
    expect(linked.statusCode, linked.body).toBe(201);
    const child = linked.json<{ id: string }>();
    expect(
      (
        await a.request(a.member, 'POST', `/tasks/${child.id}/transition`, {
          version: 0,
          to: 'in_progress',
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await a.request(a.member, 'POST', `/requirements/${req.id}/transition`, {
          version: 0,
          to: 'done',
          confirmCompletion: true,
        })
      ).statusCode,
    ).toBe(200);
    expect((await a.db.tasks.findUniqueOrThrow({ where: { id: child.id } })).status).toBe(
      'in_progress',
    );
    expect(
      (
        await a.request(a.member, 'POST', `/requirements/${req.id}/move-iteration`, {
          version: 1,
          iterationId: null,
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await a.request(a.member, 'POST', `/requirements/${req.id}/cancel`, {
          version: 1,
          confirm: true,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await a.request(a.member, 'POST', `/requirements/${req.id}/move-iteration`, {
          version: 2,
          iterationId: null,
        })
      ).statusCode,
    ).toBe(409);
  });
  it('keeps an existing task executable after its unplanned requirement is cancelled but refuses a new association', async () => {
    const created = await a.request(a.member, 'POST', '/requirements', {
      title: 'Cancelled parent',
    });
    expect(created.statusCode, created.body).toBe(201);
    const req = created.json<{ id: string }>();
    const linked = await a.request(a.member, 'POST', '/tasks', {
      title: 'Existing before cancel',
      requirementId: req.id,
    });
    expect(linked.statusCode, linked.body).toBe(201);
    const child = linked.json<{ id: string }>();
    expect(
      (
        await a.request(a.member, 'POST', `/requirements/${req.id}/cancel`, {
          version: 0,
          confirm: true,
        })
      ).statusCode,
    ).toBe(200);
    const continued = await a.request(a.member, 'POST', `/tasks/${child.id}/transition`, {
      version: 0,
      to: 'in_progress',
    });
    expect(continued.statusCode, continued.body).toBe(200);
    expect(
      (await a.request(a.member, 'POST', '/tasks', { title: 'Must refuse', requirementId: req.id }))
        .statusCode,
    ).toBe(409);
  });
});
