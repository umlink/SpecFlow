import { fixtureCode } from './support/business-code.js';
import { installEnvelopePayloadReader } from './support/envelope.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { JwtService } from '@nestjs/jwt';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { PrismaService } from '../src/infrastructure/database/prisma.service.js';
import { newId } from '../src/common/utils/id.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import { RemindersService } from '../src/modules/notifications/reminders.service.js';
import type { DueReminderPayload } from '../src/modules/notifications/reminders.service.js';
import { dueBoundary, reminderDue } from '../src/modules/notifications/reminder-time.js';
import {
  notificationListSchema,
  notificationPreferencesSchema,
} from '../src/modules/notifications/dto/notification-reads.dto.js';
import { JobsService } from '../src/modules/jobs/jobs.service.js';
import { testDatabase } from './support/database.js';

const member = newId(),
  leader = newId();
const db = testDatabase(),
  users = [member, leader],
  tenantId = newId(),
  otherTenantId = newId();
let app: NestFastifyApplication;
const tokens = new Map<string, string>(),
  projectIds: string[] = [],
  extraJobs: string[] = [];
const scanAt = '2090-01-01T12:00:00.000Z';
async function project() {
  const id = newId();
  projectIds.push(id);
  await db.projects.create({
    data: {
      id,
      tenantId,
      key: 'N' + projectIds.length,
      name: 'Notification read tests',
      leaderId: leader,
      createdBy: leader,
    },
  });
  await db.projectMembers.createMany({
    data: users.map((userId) => ({
      id: newId(),
      tenantId,
      projectId: id,
      userId,
      role: userId === leader ? 'leader' : 'member',
      joinedAt: new Date(),
    })),
  });
  return id;
}
async function task(projectId: string, dueDate = '2090-01-01') {
  const id = newId();
  await db.tasks.create({
    data: {
      code: fixtureCode('T'),
      id,
      tenantId,
      projectId,
      title: 'Sensitive task ' + id,
      priority: 'medium',
      createdBy: leader,
      assigneeId: member,
      dueDate: new Date(dueDate + 'T00:00:00.000Z'),
    },
  });
  return id;
}
async function notification(
  projectId: string,
  documentId: string,
  documentType = 'task',
  type = 'status_changed',
  userId = member,
  tid = tenantId,
) {
  const id = newId();
  await db.notifications.create({
    data: {
      id,
      tenantId: tid,
      projectId,
      userId,
      type,
      documentType,
      documentId,
      titleSnapshot: 'Private title ' + id,
      bodySnapshot: 'Private body ' + id,
      dedupeKey: id,
    },
  });
  return id;
}
function http(
  method: 'GET' | 'PUT' | 'POST',
  path: string,
  userId = member,
  tid = tenantId,
  payload?: object,
) {
  return app.inject({
    method,
    url: `/api/tenants/${tid}${path}`,
    headers: { authorization: 'Bearer ' + tokens.get(userId + tid) },
    ...(payload ? { payload } : {}),
  });
}
async function payload(projectId: string, taskId: string): Promise<DueReminderPayload> {
  const row = await db.tasks.findUniqueOrThrow({ where: { id: taskId } });
  return {
    kind: 'task',
    tenantId,
    projectId,
    taskId,
    assigneeId: member,
    dueDate: row.dueDate?.toISOString().slice(0, 10) ?? '2090-01-01',
  };
}
async function reminderJob(data: DueReminderPayload, now: Date, tokenIsStale = false) {
  const id = newId(),
    token = newId();
  extraJobs.push(id);
  await db.jobs.create({
    data: {
      id,
      type: 'due_reminder',
      payloadJson: data,
      status: 'running',
      runToken: token,
      leaseExpiresAt: new Date(Date.now() + 60000),
      runAt: new Date(),
    },
  });
  if (tokenIsStale) await db.jobs.update({ where: { id }, data: { runToken: newId() } });
  return app
    .get(JobsService)
    .complete({ id, runToken: token }, (tx) => app.get(RemindersService).commitDue(tx, data, now));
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
  // Warm two real pool connections before testing a lock race. Cold TCP handshakes
  // can exceed the deliberate 200ms transaction admission budget on this remote DB.
  await Promise.all([
    app.get(PrismaService).$queryRaw`SELECT SLEEP(0.1)`,
    app.get(PrismaService).$queryRaw`SELECT SLEEP(0.1)`,
  ]);
  const passwordHash = await app.get(AuthService).hashPassword('Notification-http-test-only-42!');
  await db.users.createMany({
    data: users.map((id) => ({
      id,
      email: id + '@notification-reads.test',
      username: id,
      passwordHash,
      displayName: 'Notification reader',
    })),
  });
  for (const tid of [tenantId, otherTenantId]) {
    await db.tenants.create({
      data: {
        id: tid,
        name: 'Notifications HTTP',
        slug: tid,
        status: 'active',
        ownerUserId: leader,
        activatedAt: new Date(),
      },
    });
    await db.tenantSettings.create({
      data: { tenantId: tid, timezone: 'UTC', notificationDefaults: {} },
    });
    for (const userId of users) {
      await db.tenantMembers.create({
        data: {
          id: newId(),
          tenantId: tid,
          userId,
          role: userId === leader ? 'owner' : 'member',
          joinedAt: new Date(),
        },
      });
      const sid = newId();
      await db.refreshTokens.create({
        data: {
          id: newId(),
          userId,
          familyId: sid,
          userTokenVersion: 0,
          tokenHash: newId().replaceAll('-', '').padEnd(64, '0'),
          expiresAt: new Date(Date.now() + 86400000),
        },
      });
      tokens.set(
        userId + tid,
        await new JwtService().signAsync(
          { sub: userId, sid, tokenVersion: 0, tenantId: tid },
          {
            secret: process.env.JWT_ACCESS_SECRET,
            algorithm: 'HS256',
            issuer: 'aiflow',
            audience: 'aiflow-web',
            expiresIn: 900,
          },
        ),
      );
    }
  }
});
afterAll(async () => {
  await app?.close();
  await db.$transaction(async (tx) => {
    const pending = await tx.jobs.findMany({
      where: {
        OR: [
          { id: { in: extraJobs } },
          { dedupeKey: { startsWith: 'reminders.scan.' + scanAt } },
          { dedupeKey: { startsWith: 'jobs.retention.2090-01-01.' } },
        ],
      },
      select: { id: true },
    });
    const reminders = await tx.jobs.findMany({
      where: { type: 'due_reminder', dedupeKey: { startsWith: 'reminder.' } },
      select: { id: true, payloadJson: true },
    });
    const ownReminders = reminders.filter(
      (row) =>
        typeof row.payloadJson === 'object' &&
        row.payloadJson !== null &&
        !Array.isArray(row.payloadJson) &&
        row.payloadJson.tenantId === tenantId,
    );
    await tx.jobs.deleteMany({
      where: { id: { in: [...pending, ...ownReminders].map((row) => row.id) } },
    });
    await tx.notifications.deleteMany({ where: { tenantId: { in: [tenantId, otherTenantId] } } });
    await tx.notificationPreferences.deleteMany({
      where: { tenantId: { in: [tenantId, otherTenantId] } },
    });
    await tx.comments.deleteMany({ where: { tenantId } });
    await tx.tasks.deleteMany({ where: { tenantId } });
    await tx.projectMembers.deleteMany({ where: { tenantId } });
    await tx.projects.deleteMany({ where: { tenantId } });
    await tx.tenantSettings.deleteMany({ where: { tenantId: { in: [tenantId, otherTenantId] } } });
    await tx.tenantMembers.deleteMany({ where: { tenantId: { in: [tenantId, otherTenantId] } } });
    await tx.tenants.deleteMany({ where: { id: { in: [tenantId, otherTenantId] } } });
    await tx.refreshTokens.deleteMany({ where: { userId: { in: users } } });
    await tx.users.deleteMany({ where: { id: { in: users } } });
  });
  await db.$disconnect();
});

describe('notification HTTP/DB and durable reminder rules', () => {
  it('paginates exact own-tenant counts and binds cursors to the same filters', async () => {
    const pid = await project(),
      tid = await task(pid);
    for (let i = 0; i < 3; i++) await notification(pid, tid);
    await notification(pid, tid, 'task', 'mention', leader);
    const result = await http('GET', '/notifications?type=status_changed&limit=2');
    expect(result.statusCode, result.body).toBe(200);
    const first = notificationListSchema.parse(result.json<unknown>());
    expect(first.total).toBe(3);
    expect(first.items).toHaveLength(2);
    expect(first.items.every((row) => row.available)).toBe(true);
    const second = notificationListSchema.parse(
      (
        await http(
          'GET',
          '/notifications?type=status_changed&limit=2&cursor=' + first.pageInfo.nextCursor,
        )
      ).json<unknown>(),
    );
    expect(second.items).toHaveLength(1);
    expect(second.total).toBe(3);
    expect(
      (await http('GET', '/notifications?type=mention&cursor=' + first.pageInfo.nextCursor))
        .statusCode,
    ).toBe(400);
    expect(
      (await http('GET', '/notifications', member, otherTenantId)).json<{ total: number }>().total,
    ).toBe(0);
  });
  it('redacts stale snapshots and targets after membership loss, soft deletion or missing parent', async () => {
    const pid = await project(),
      tid = await task(pid),
      id = await notification(pid, tid);
    await db.projectMembers.update({
      where: { projectId_userId: { projectId: pid, userId: member } },
      data: { status: 'removed' },
    });
    let list = notificationListSchema.parse((await http('GET', '/notifications')).json<unknown>());
    const placeholder = list.items.find((row) => row.id === id);
    expect(placeholder).toMatchObject({ available: false, title: null, body: null, target: null });
    const cid = newId();
    await db.comments.create({
      data: {
        id: cid,
        tenantId,
        projectId: pid,
        documentType: 'task',
        documentId: tid,
        authorId: leader,
        bodyMd: 'Private comment',
      },
    });
    const comment = await notification(pid, cid, 'comment', 'comment');
    await db.projectMembers.update({
      where: { projectId_userId: { projectId: pid, userId: member } },
      data: { status: 'active' },
    });
    list = notificationListSchema.parse((await http('GET', '/notifications')).json<unknown>());
    expect(list.items.find((row) => row.id === comment)?.target).toMatchObject({
      documentType: 'comment',
      documentId: cid,
      parent: { documentType: 'task', documentId: tid },
    });
    await db.tasks.delete({ where: { id: tid } });
    list = notificationListSchema.parse((await http('GET', '/notifications')).json<unknown>());
    expect(list.items.find((row) => row.id === comment)).toMatchObject({
      available: false,
      title: null,
      target: null,
    });
    await db.comments.update({ where: { id: cid }, data: { deletedAt: new Date() } });
    expect((await http('GET', '/notifications/unread-count')).statusCode).toBe(200);
    expect((await http('POST', '/notifications/' + comment + '/read')).statusCode).toBe(204);
  });
  it('marks read monotonically and only for the current user and tenant', async () => {
    const pid = await project(),
      tid = await task(pid),
      id = await notification(pid, tid),
      other = await notification(pid, tid, 'task', 'comment', leader);
    expect((await http('POST', '/notifications/' + other + '/read')).statusCode).toBe(404);
    expect((await http('POST', '/notifications/' + id + '/read')).statusCode).toBe(204);
    const at = (await db.notifications.findUniqueOrThrow({ where: { id } })).readAt;
    expect((await http('POST', '/notifications/' + id + '/read')).statusCode).toBe(204);
    expect((await db.notifications.findUniqueOrThrow({ where: { id } })).readAt).toEqual(at);
    expect((await http('POST', '/notifications/read-all')).statusCode).toBe(204);
    expect((await http('GET', '/notifications/unread-count')).json<{ count: number }>().count).toBe(
      0,
    );
    expect((await db.notifications.findUniqueOrThrow({ where: { id: other } })).readAt).toBeNull();
  });
  it('resolves personal preferences over later organization defaults and rejects foreign fields', async () => {
    await db.tenantSettings.update({
      where: { tenantId },
      data: { notificationDefaults: { mention: false } },
    });
    const defaults = notificationPreferencesSchema.parse(
      (await http('GET', '/notification-preferences')).json<unknown>(),
    );
    expect(defaults.mention).toBe(false);
    const personal = { ...defaults, mention: true };
    expect(
      (await http('PUT', '/notification-preferences', member, tenantId, personal)).statusCode,
    ).toBe(200);
    await db.tenantSettings.update({
      where: { tenantId },
      data: { notificationDefaults: { mention: false, due_reminder: false } },
    });
    expect((await http('GET', '/notification-preferences')).json<unknown>()).toEqual(personal);
    expect(
      (
        await http('PUT', '/notification-preferences', member, tenantId, {
          ...personal,
          userId: leader,
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (await http('GET', '/notification-preferences', leader)).json<{ mention: boolean }>().mention,
    ).toBe(false);
  });
  it('uses calendar D+1 midnight, exact zero/24h and DST/whole-day transition boundaries', () => {
    expect(dueBoundary('2026-03-08', 'America/New_York').toISOString()).toBe(
      '2026-03-09T04:00:00.000Z',
    );
    const end = dueBoundary('2026-03-08', 'America/New_York');
    expect(reminderDue('2026-03-08', 'America/New_York', new Date(end.getTime() - 86400000))).toBe(
      true,
    );
    expect(reminderDue('2026-03-08', 'America/New_York', new Date(end.getTime() - 86400001))).toBe(
      false,
    );
    expect(reminderDue('2026-03-08', 'America/New_York', end)).toBe(false);
    expect(reminderDue('2026-03-08', 'America/New_York', new Date(end.getTime() - 1))).toBe(true);
    expect(reminderDue('2026-11-01', 'America/New_York', new Date('2026-11-01T04:00:00Z'))).toBe(
      false,
    );
    expect(dueBoundary('2011-12-29', 'Pacific/Apia').toISOString()).toBe(
      '2011-12-30T10:00:00.000Z',
    );
  });
  it('deduplicates two real transaction executions and timezone changes without excluding system recipient', async () => {
    await db.tenantSettings.update({ where: { tenantId }, data: { timezone: 'UTC' } });
    const pid = await project(),
      tid = await task(pid),
      data = await payload(pid, tid),
      now = new Date('2090-01-01T12:00:00Z');
    const result = await Promise.all([reminderJob(data, now), reminderJob(data, now)]);
    expect(result).toEqual([true, true]);
    expect(
      await db.notifications.count({
        where: { tenantId, documentId: tid, type: 'due_reminder', userId: member },
      }),
    ).toBe(1);
    await db.tenantSettings.update({ where: { tenantId }, data: { timezone: 'Asia/Shanghai' } });
    await reminderJob(data, now);
    expect(
      await db.notifications.count({ where: { tenantId, documentId: tid, type: 'due_reminder' } }),
    ).toBe(1);
  });
  it('rechecks final assignee, expiry, terminal state, archive, qualification and personal opt-out', async () => {
    await db.tenantSettings.update({ where: { tenantId }, data: { timezone: 'UTC' } });
    const pid = await project(),
      now = new Date('2090-01-01T12:00:00Z');
    for (const mode of [
      'assignee',
      'expired',
      'done',
      'archive',
      'member',
      'preference',
    ] as const) {
      const tid = await task(pid),
        data = await payload(pid, tid);
      if (mode === 'assignee')
        await db.tasks.update({ where: { id: tid }, data: { assigneeId: leader } });
      if (mode === 'done') await db.tasks.update({ where: { id: tid }, data: { status: 'done' } });
      if (mode === 'archive')
        await db.projects.update({ where: { id: pid }, data: { status: 'archived' } });
      if (mode === 'member')
        await db.projectMembers.update({
          where: { projectId_userId: { projectId: pid, userId: member } },
          data: { status: 'removed' },
        });
      if (mode === 'preference')
        await db.notificationPreferences.update({
          where: { tenantId_userId_type: { tenantId, userId: member, type: 'due_reminder' } },
          data: { enabled: false },
        });
      await reminderJob(data, mode === 'expired' ? new Date('2090-01-02T00:00:00Z') : now);
      expect(
        await db.notifications.count({
          where: { tenantId, documentId: tid, type: 'due_reminder' },
        }),
      ).toBe(0);
      await db.projects.update({ where: { id: pid }, data: { status: 'active' } });
      await db.projectMembers.update({
        where: { projectId_userId: { projectId: pid, userId: member } },
        data: { status: 'active' },
      });
      await db.notificationPreferences.update({
        where: { tenantId_userId_type: { tenantId, userId: member, type: 'due_reminder' } },
        data: { enabled: true },
      });
    }
  });
  it('rolls back a notification when its job lease token loses the final CAS', async () => {
    const pid = await project(),
      tid = await task(pid);
    expect(await reminderJob(await payload(pid, tid), new Date('2090-01-01T12:00:00Z'), true)).toBe(
      false,
    );
    expect(await db.notifications.count({ where: { tenantId, documentId: tid } })).toBe(0);
  });
  it('durably deduplicates scan producers and persists bounded continuation cursors', async () => {
    const pid = await project();
    await db.tenantSettings.update({ where: { tenantId }, data: { timezone: 'UTC' } });
    await db.tasks.createMany({
      data: Array.from({ length: 201 }, () => ({
        code: fixtureCode('T'),
        id: newId(),
        tenantId,
        projectId: pid,
        title: 'Scan candidate',
        priority: 'medium',
        createdBy: leader,
        assigneeId: member,
        dueDate: new Date('2090-01-01T00:00:00Z'),
      })),
    });
    await Promise.all([
      app.get(RemindersService).enqueue(new Date(scanAt)),
      app.get(RemindersService).enqueue(new Date(scanAt)),
    ]);
    expect(await db.jobs.count({ where: { dedupeKey: 'reminders.scan.' + scanAt } })).toBe(1);
    const job = await db.jobs.findUniqueOrThrow({
        where: { dedupeKey: 'reminders.scan.' + scanAt },
      }),
      token = newId();
    await db.jobs.update({
      where: { id: job.id },
      data: { status: 'running', runToken: token, leaseExpiresAt: new Date(Date.now() + 60000) },
    });
    const commit = await app
      .get(RemindersService)
      .handler()
      .run(job.payloadJson, { id: job.id, runToken: token, signal: new AbortController().signal });
    expect(
      await app.get(JobsService).complete({ id: job.id, runToken: token }, commit ?? undefined),
    ).toBe(true);
    expect(
      await db.jobs.count({ where: { dedupeKey: { startsWith: 'reminders.scan.' + scanAt } } }),
    ).toBe(2);
    const taskJobs = await db.jobs.findMany({
      where: { type: 'due_reminder', dedupeKey: { startsWith: 'reminder.' } },
      select: { payloadJson: true },
    });
    const own = taskJobs.filter(
      (row) =>
        typeof row.payloadJson === 'object' &&
        row.payloadJson !== null &&
        !Array.isArray(row.payloadJson) &&
        row.payloadJson.tenantId === tenantId,
    );
    expect(own.length).toBeLessThanOrEqual(200);
    expect(own.length).toBeGreaterThan(0);
  });
  it('cleans only old succeeded jobs and preserves failed, pending and fresh results', async () => {
    const cutoff = new Date('1900-01-01T00:00:00Z');
    // Refuse to run the global handler if its predicate would include any unrelated fixture.
    expect(await db.jobs.count({ where: { status: 'succeeded', updatedAt: { lt: cutoff } } })).toBe(
      0,
    );
    const ids = [newId(), newId(), newId(), newId()];
    extraJobs.push(...ids);
    const [old, failed, pending, fresh] = ids;
    if (!old || !failed || !pending || !fresh) throw new Error('Missing job fixture');
    await db.jobs.createMany({
      data: ids.map((id) => ({
        id,
        type: 'due_reminder',
        payloadJson: {},
        status: id === failed ? 'failed' : id === pending ? 'pending' : 'succeeded',
        runAt: new Date(),
        updatedAt: id === fresh ? new Date() : new Date('1899-01-01T00:00:00Z'),
      })),
    });
    const id = newId(),
      token = newId();
    extraJobs.push(id);
    await db.jobs.create({
      data: {
        id,
        type: 'job_retention_cleanup',
        payloadJson: {},
        status: 'running',
        runAt: new Date(),
        runToken: token,
        leaseExpiresAt: new Date(Date.now() + 60000),
      },
    });
    const commit = await app
      .get(RemindersService)
      .retentionHandler()
      .run(
        { before: cutoff.toISOString(), round: newId(), page: 0 },
        { id, runToken: token, signal: new AbortController().signal },
      );
    expect(await app.get(JobsService).complete({ id, runToken: token }, commit ?? undefined)).toBe(
      true,
    );
    expect(await db.jobs.findUnique({ where: { id: old } })).toBeNull();
    expect(await db.jobs.count({ where: { id: { in: [failed, pending, fresh] } } })).toBe(3);
  });
});
