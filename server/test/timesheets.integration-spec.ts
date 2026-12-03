import { fixtureCode } from './support/business-code.js';
import { installEnvelopePayloadReader } from './support/envelope.js';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { JwtService } from '@nestjs/jwt';
import { Readable } from 'node:stream';
import ExcelJS from 'exceljs';
import { AccessService } from '../src/modules/access/access.service.js';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { TimesheetsModule } from '../src/modules/timesheets/timesheets.module.js';
import {
  entryResponseSchema,
  entriesListSchema,
  summaryResponseSchema,
  myTimeResponseSchema,
  myTimeSummaryResponseSchema,
  myTimeRowsResponseSchema,
  myDayEntriesSchema,
  timePolicySchema,
} from '../src/modules/timesheets/dto/timesheets.dto.js';
import { taskHoursInRange } from '../src/modules/timesheets/timesheet-queries.js';
import { newId } from '../src/common/utils/id.js';
import { calendarDate, todayIn } from '../src/common/utils/calendar.js';
import { testDatabase } from './support/database.js';
const db = testDatabase();
let app: NestFastifyApplication;
const tenantId = newId(),
  owner = newId(),
  member = newId(),
  other = newId(),
  outsider = newId(),
  p1 = newId(),
  p2 = newId(),
  task = newId(),
  unestimated = newId(),
  cancelled = newId();
const users = [owner, member, other, outsider],
  projects = [p1, p2],
  tokens = new Map<string, string>();
const today = todayIn('Asia/Shanghai');
const shift = (n: number) => {
  const date = calendarDate(today);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
};
function request(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  userId: string,
  pid: string,
  path: string,
  payload?: object,
  key = newId(),
) {
  return app.inject({
    method,
    url: '/api/tenants/' + tenantId + '/projects/' + pid + path,
    headers: { authorization: 'Bearer ' + tokens.get(userId), 'idempotency-key': key },
    ...(payload ? { payload } : {}),
  });
}
const range = (start = today, end = today) => 'startDate=' + start + '&endDate=' + end;
async function create(userId = member, pid = p1, body: object = {}, key = newId()) {
  const response = await request(
    'POST',
    userId,
    pid,
    '/time-entries',
    { workDate: today, hours: '2.00', ...body },
    key,
  );
  expect(response.statusCode, response.body).toBe(200);
  return entryResponseSchema.parse(response.json<unknown>());
}
async function daily(userId = member, date = today) {
  return (
    (
      await db.timeEntryDailyTotals.findUnique({
        where: { tenantId_userId_workDate: { tenantId, userId, workDate: calendarDate(date) } },
      })
    )?.totalHours.toFixed(2) ?? '0.00'
  );
}
beforeAll(async () => {
  const module = await Test.createTestingModule({
    imports: [AppModule, TimesheetsModule],
  }).compile();
  app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  await setupApp(app);

  installEnvelopePayloadReader(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  for (const id of users)
    await db.users.create({
      data: {
        id,
        email: id + '@timesheets.test',
        username: id,
        passwordHash: 'fixture-not-login',
        displayName: 'Timesheet ' + id,
      },
    });
  await db.tenants.create({
    data: {
      id: tenantId,
      name: 'Timesheet test',
      slug: tenantId,
      status: 'active',
      ownerUserId: owner,
    },
  });
  await db.tenantSettings.create({
    data: { tenantId, notificationDefaults: {}, workdays: [1, 2, 3, 4, 5] },
  });
  for (const id of users) {
    await db.tenantMembers.create({
      data: {
        id: newId(),
        tenantId,
        userId: id,
        role: id === owner ? 'owner' : 'member',
        status: 'active',
        joinedAt: new Date(),
      },
    });
    const sid = newId();
    await db.refreshTokens.create({
      data: {
        id: newId(),
        userId: id,
        familyId: sid,
        tokenHash: newId().replaceAll('-', '').padEnd(64, '0'),
        userTokenVersion: 0,
        expiresAt: new Date(Date.now() + 86400000),
      },
    });
    tokens.set(
      id,
      await new JwtService().signAsync(
        { sub: id, sid, tokenVersion: 0, tenantId },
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
  for (const pid of projects) {
    await db.projects.create({
      data: {
        id: pid,
        tenantId,
        key: pid.slice(-12),
        name: 'Time project',
        leaderId: owner,
        createdBy: owner,
      },
    });
    for (const uid of [owner, member, other]) {
      await db.projectMembers.create({
        data: {
          id: newId(),
          tenantId,
          projectId: pid,
          userId: uid,
          role: uid === owner ? 'leader' : 'member',
          joinedAt: new Date(),
          status: 'active',
        },
      });
      await db.projectMemberPeriods.create({
        data: {
          id: newId(),
          tenantId,
          projectId: pid,
          userId: uid,
          joinedAt: new Date(Date.now() - 100 * 86400000),
        },
      });
    }
  }
  for (const [id, status, estimate] of [
    [task, 'todo', '8.00'],
    [unestimated, 'todo', null],
    [cancelled, 'cancelled', '4.00'],
  ] as const)
    await db.tasks.create({
      data: {
        code: fixtureCode('T'),
        id,
        tenantId,
        projectId: p1,
        title: 'Time task',
        priority: 'P1',
        status,
        estimateHours: estimate,
        createdBy: owner,
      },
    });
  await db.taskStatusHistory.create({
    data: {
      id: newId(),
      tenantId,
      projectId: p1,
      taskId: cancelled,
      fromStatus: 'todo',
      toStatus: 'cancelled',
      taskVersion: 1,
      actorId: owner,
      metadata: {},
      createdAt: new Date(Date.now() - 86400000),
    },
  });
});
afterEach(async () => {
  await db.timeEntries.deleteMany({ where: { tenantId } });
  await db.timeEntryDailyTotals.deleteMany({ where: { tenantId } });
  await db.idempotencyKeys.deleteMany({ where: { tenantId } });
  await db.auditLogs.deleteMany({ where: { tenantId } });
  await db.projects.updateMany({ where: { id: { in: projects } }, data: { status: 'active' } });
  await db.projectMembers.updateMany({ where: { tenantId }, data: { status: 'active' } });
  await db.tenantSettings.update({
    where: { tenantId },
    data: { timesheetStepHours: '0.50', timesheetDailyMaxHours: '24.00' },
  });
});
afterAll(async () => {
  await app?.close();
  await db.$transaction(async (tx) => {
    await tx.taskStatusHistory.deleteMany({ where: { tenantId } });
    await tx.tasks.deleteMany({ where: { tenantId } });
    await tx.requirements.deleteMany({ where: { tenantId } });
    await tx.iterations.deleteMany({ where: { tenantId } });
    await tx.projectMemberPeriods.deleteMany({ where: { tenantId } });
    await tx.projectMembers.deleteMany({ where: { tenantId } });
    await tx.projects.deleteMany({ where: { tenantId } });
    await tx.tenantSettings.deleteMany({ where: { tenantId } });
    await tx.tenantMembers.deleteMany({ where: { tenantId } });
    await tx.tenants.deleteMany({ where: { id: tenantId } });
    await tx.refreshTokens.deleteMany({ where: { userId: { in: users } } });
    await tx.users.deleteMany({ where: { id: { in: users } } });
  });
  await db.$disconnect();
});
describe('timesheets real Fastify/MySQL', () => {
  it('exposes only time policy to members and rechecks project access and archive state', async () => {
    const policy = (userId: string, projectId = p1) =>
      app.inject({
        method: 'GET',
        url: `/api/tenants/${tenantId}/my-time/policy?projectId=${projectId}`,
        headers: { authorization: 'Bearer ' + tokens.get(userId) },
      });
    const memberResponse = await policy(member);
    expect(memberResponse.statusCode).toBe(200);
    expect(timePolicySchema.parse(memberResponse.json<unknown>())).toMatchObject({
      stepHours: '0.50',
      dailyMaxHours: '24.00',
      canManage: false,
      projectArchived: false,
    });
    expect(memberResponse.body).not.toContain('aiMonthlyQuota');
    expect(timePolicySchema.parse((await policy(owner)).json<unknown>()).canManage).toBe(true);
    expect((await policy(outsider)).statusCode).toBeGreaterThanOrEqual(400);
    await db.projects.update({ where: { id: p1 }, data: { status: 'archived' } });
    expect(timePolicySchema.parse((await policy(member)).json<unknown>()).projectArchived).toBe(
      true,
    );
    await db.projectMembers.updateMany({
      where: { projectId: p1, userId: member },
      data: { status: 'removed' },
    });
    expect((await policy(member)).statusCode).toBe(404);
  });

  it('filters non-task cells without exposing task entries and labels authorized weekly rows', async () => {
    await create(member, p1, { taskId: task, hours: '1.00' });
    const nonTask = await create(member, p1, { taskId: null, hours: '0.50' });
    const response = await request('GET', member, p1, '/time-entries?' + range() + '&nonTask=true');
    expect(response.statusCode).toBe(200);
    expect(
      entriesListSchema.parse(response.json<unknown>()).items.map((entry) => entry.id),
    ).toEqual([nonTask.id]);
    expect(
      (
        await request(
          'GET',
          member,
          p1,
          '/time-entries?' + range() + '&nonTask=true&taskId=' + task,
        )
      ).statusCode,
    ).toBe(400);
    const week = await app.inject({
      method: 'GET',
      url: `/api/tenants/${tenantId}/my-time?${range()}`,
      headers: { authorization: 'Bearer ' + tokens.get(member) },
    });
    const rows = myTimeResponseSchema.parse(week.json<unknown>()).rows;
    expect(rows.every((row) => row.projectName.length > 0)).toBe(true);
    expect(rows.find((row) => row.taskId === task)?.taskCode).toBeTruthy();
    expect(rows.find((row) => row.taskId === null)?.taskTitle).toBeNull();
    const summary = myTimeSummaryResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: `/api/tenants/${tenantId}/my-time/summary?${range()}`,
          headers: { authorization: 'Bearer ' + tokens.get(member) },
        })
      ).json<unknown>(),
    );
    const splitRowsResponse = await app.inject({
      method: 'GET',
      url: `/api/tenants/${tenantId}/my-time/rows?${range()}`,
      headers: { authorization: 'Bearer ' + tokens.get(member) },
    });
    expect(splitRowsResponse.statusCode, splitRowsResponse.body).toBe(200);
    const splitRows = myTimeRowsResponseSchema.parse(splitRowsResponse.json<unknown>());
    expect(splitRows.rows).toEqual(rows);
    expect(splitRows.totalRows).toBe(myTimeResponseSchema.parse(week.json<unknown>()).totalRows);
    expect(summary.totalHours).toBe(myTimeResponseSchema.parse(week.json<unknown>()).totalHours);
  });
  it('authorizes once per transaction when recording personal hours', async () => {
    const check = vi.spyOn(app.get(AccessService), 'tenant');
    try {
      await create(member, p1, { taskId: task, hours: '0.50' });
      expect(check.mock.calls.filter(([, , opts]) => opts?.tx)).toHaveLength(1);
    } finally {
      check.mockRestore();
    }
  });
  it('creates exact entries, replays creates/deletes, validates version and maintains move totals', async () => {
    const key = newId(),
      body = { hours: '1.50', taskId: task };
    const row = await create(member, p1, body, key);
    expect((await create(member, p1, body, key)).id).toBe(row.id);
    expect(await daily()).toBe('1.50');
    expect(
      (await request('PATCH', member, p1, '/time-entries/' + row.id, { version: 7, hours: '3.00' }))
        .statusCode,
    ).toBe(409);
    const moved = await request('PATCH', owner, p1, '/time-entries/' + row.id, {
      version: 0,
      userId: other,
      workDate: shift(-1),
      hours: '3.00',
    });
    expect(moved.statusCode, moved.body).toBe(200);
    expect(await daily()).toBe('0.00');
    expect(await daily(other, shift(-1))).toBe('3.00');
    const deletion = newId();
    expect(
      (
        await request(
          'DELETE',
          owner,
          p1,
          '/time-entries/' + row.id + '?version=1',
          undefined,
          deletion,
        )
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await request(
          'DELETE',
          owner,
          p1,
          '/time-entries/' + row.id + '?version=1',
          undefined,
          deletion,
        )
      ).statusCode,
    ).toBe(204);
    expect(await daily(other, shift(-1))).toBe('0.00');
  });
  it('does not replay deleted time-entry bodies from create or update keys', async () => {
    const createKey = newId(),
      updateKey = newId(),
      body = { hours: '1.50', note: 'private deleted entry' };
    const row = await create(member, p1, body, createKey),
      patch = { version: 0, note: 'updated private note' };
    expect(
      (await request('PATCH', member, p1, '/time-entries/' + row.id, patch, updateKey)).statusCode,
    ).toBe(200);
    expect(
      (await request('DELETE', member, p1, '/time-entries/' + row.id + '?version=1')).statusCode,
    ).toBe(204);
    const created = await request(
      'POST',
      member,
      p1,
      '/time-entries',
      { workDate: today, ...body },
      createKey,
    );
    const updated = await request('PATCH', member, p1, '/time-entries/' + row.id, patch, updateKey);
    expect(created.statusCode).toBe(404);
    expect(updated.statusCode).toBe(404);
    expect(created.body + updated.body).not.toContain('private');
  });
  it('rechecks current manager and edit-window rights before replaying successful update bodies', async () => {
    const project = await db.projects.findUniqueOrThrow({ where: { id: p1 } });
    const assigned = await request('POST', owner, p1, '/leader-transfer', {
      version: project.version,
      targetUserId: member,
    });
    expect(assigned.statusCode, assigned.body).toBe(200);
    const keyOther = newId(),
      keyOld = newId(),
      patch = { version: 0, note: 'manager-only saved content' };
    const another = await create(member, p1, { userId: other }),
      old = await create(member, p1, { workDate: shift(-30) });
    expect(
      (await request('PATCH', member, p1, '/time-entries/' + another.id, patch, keyOther))
        .statusCode,
    ).toBe(200);
    expect(
      (await request('PATCH', member, p1, '/time-entries/' + old.id, patch, keyOld)).statusCode,
    ).toBe(200);
    const restored = await request('POST', owner, p1, '/leader-transfer', {
      version: project.version + 1,
      targetUserId: owner,
    });
    expect(restored.statusCode, restored.body).toBe(200);
    const others = await request(
        'PATCH',
        member,
        p1,
        '/time-entries/' + another.id,
        patch,
        keyOther,
      ),
      historical = await request('PATCH', member, p1, '/time-entries/' + old.id, patch, keyOld);
    expect(others.statusCode).toBe(403);
    expect(historical.statusCode).toBe(403);
    expect(others.body + historical.body).not.toContain('manager-only');
  });
  it('enforces own records, inclusive editing window, future dates and current project access', async () => {
    expect(
      (await request('POST', member, p1, '/time-entries', { workDate: shift(-7), hours: '1.00' }))
        .statusCode,
    ).toBe(403);
    await create(member, p1, { workDate: shift(-6) });
    expect(
      (await request('POST', owner, p1, '/time-entries', { workDate: shift(1), hours: '1.00' }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await request('POST', member, p1, '/time-entries', {
          workDate: today,
          hours: '1.00',
          userId: other,
        })
      ).statusCode,
    ).toBe(403);
    expect((await request('GET', outsider, p1, '/time-entries?' + range())).statusCode).toBe(404);
    await create(owner, p1, { workDate: shift(-30), userId: other });
  });
  it('serializes first-day cross-project creates without exceeding the shared cap', async () => {
    const results = await Promise.all([
      request('POST', member, p1, '/time-entries', { workDate: today, hours: '13.00' }),
      request('POST', member, p2, '/time-entries', { workDate: today, hours: '13.00' }),
    ]);
    expect(results.map((r) => r.statusCode).sort(), results.map((r) => r.body).join()).toEqual([
      200, 400,
    ]);
    expect(await daily()).toBe('13.00');
    expect(
      (
        await db.timeEntries.aggregate({
          where: { tenantId, userId: member },
          _sum: { hours: true },
        })
      )._sum.hours?.toFixed(2),
    ).toBe('13.00');
  });
  it('rejects racing same-version moves and keeps both dates consistent', async () => {
    const row = await create();
    const results = await Promise.all([
      request('PATCH', member, p1, '/time-entries/' + row.id, {
        version: 0,
        workDate: shift(-1),
        hours: '3.00',
      }),
      request('PATCH', member, p1, '/time-entries/' + row.id, {
        version: 0,
        workDate: shift(-2),
        hours: '4.00',
      }),
    ]);
    expect(results.map((r) => r.statusCode).sort(), results.map((r) => r.body).join()).toEqual([
      200, 409,
    ]);
    const entries = await db.timeEntries.findMany({ where: { tenantId } });
    expect(entries).toHaveLength(1);
    expect(await daily()).toBe('0.00');
    expect(await daily(member, entries[0]?.workDate.toISOString().slice(0, 10))).toBe(
      entries[0]?.hours.toFixed(2),
    );
  });
  it('permits deleting old entries after stricter step/cap settings', async () => {
    const row = await create(member, p1, { hours: '3.50' });
    await db.tenantSettings.update({
      where: { tenantId },
      data: { timesheetStepHours: '1.00', timesheetDailyMaxHours: '2.00' },
    });
    expect(
      (await request('DELETE', member, p1, '/time-entries/' + row.id + '?version=0')).statusCode,
    ).toBe(204);
    expect(await daily()).toBe('0.00');
  });
  it('keeps archives read-only and lets managers correct historical removed members without granting access', async () => {
    const row = await create(owner, p1, { userId: other, workDate: shift(-30) });
    await db.projectMembers.update({
      where: { projectId_userId: { projectId: p1, userId: other } },
      data: { status: 'removed' },
    });
    expect(
      (await request('PATCH', owner, p1, '/time-entries/' + row.id, { version: 0, hours: '4.00' }))
        .statusCode,
    ).toBe(200);
    expect(
      (
        await request('POST', owner, p1, '/time-entries', {
          userId: other,
          workDate: today,
          hours: '1.00',
        })
      ).statusCode,
    ).toBe(400);
    expect((await request('GET', other, p1, '/time-entries?' + range(shift(-40)))).statusCode).toBe(
      404,
    );
    await db.projects.update({ where: { id: p1 }, data: { status: 'archived' } });
    expect(
      (await request('PATCH', owner, p1, '/time-entries/' + row.id, { version: 1, hours: '5.00' }))
        .statusCode,
    ).toBe(409);
    expect((await request('GET', owner, p1, '/time-entries?' + range(shift(-40)))).statusCode).toBe(
      200,
    );
  });
  it('uses actual cancellation date and task FK protects recorded time', async () => {
    expect(
      (
        await request('POST', member, p1, '/time-entries', {
          workDate: today,
          hours: '1.00',
          taskId: cancelled,
        })
      ).statusCode,
    ).toBe(400);
    await create(member, p1, { workDate: shift(-1), taskId: cancelled });
    await expect(db.tasks.delete({ where: { id: cancelled } })).rejects.toMatchObject({
      code: 'P2003',
    });
  });
  it('reads full calendar months and paginates visible individual day entries', async () => {
    const get = (path: string, user = member) =>
      app.inject({
        method: 'GET',
        url: '/api/tenants/' + tenantId + '/my-time/' + path,
        headers: { authorization: 'Bearer ' + tokens.get(user) },
      });
    const start = today.slice(0, 7) + '-01',
      end = calendarDate(start);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
    const summaryPath = 'summary?' + range(start, end.toISOString().slice(0, 10));
    const dayPath = 'entries?date=' + today;
    await create(member, p1, { taskId: task, note: 'first' });
    await create(member, p1, { taskId: task, note: 'second' });
    await create(member, p2, { hours: '1.50' });
    await create(owner, p1, { userId: other, hours: '3.00' });
    await db.projects.update({ where: { id: p2 }, data: { status: 'archived' } });
    const month = myTimeSummaryResponseSchema.parse((await get(summaryPath)).json<unknown>());
    expect(month.totalHours).toBe('5.50');
    expect(month.dailyTotals[today]).toBe('5.50');
    const first = myDayEntriesSchema.parse((await get(dayPath + '&limit=1')).json<unknown>());
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).toEqual(expect.any(String));
    const cursor = '&cursor=' + encodeURIComponent(first.nextCursor ?? '');
    const second = myDayEntriesSchema.parse((await get(dayPath + cursor)).json<unknown>());
    expect(second.nextCursor).toBeNull();
    const all = [...first.items, ...second.items];
    expect(all.map((row) => row.note)).toEqual(expect.arrayContaining(['first', 'second', null]));
    expect(new Set(all.map((row) => row.id)).size).toBe(3);
    expect(all.filter((row) => row.taskTitle === 'Time task')).toHaveLength(2);
    expect((await get('entries?date=' + shift(-1) + cursor)).statusCode).toBe(400);
    expect((await get(dayPath + cursor, other)).statusCode).toBe(400);
    await db.projectMembers.updateMany({
      where: { tenantId, projectId: p2, userId: member },
      data: { status: 'removed' },
    });
    const visible = myDayEntriesSchema.parse((await get(dayPath)).json<unknown>());
    expect(visible.items).toHaveLength(2);
    expect(
      myTimeSummaryResponseSchema.parse((await get(summaryPath)).json<unknown>()).totalHours,
    ).toBe('4.00');
    const leap = range('2024-02-01', '2024-02-29');
    expect(
      Object.keys(
        myTimeSummaryResponseSchema.parse((await get('summary?' + leap)).json<unknown>())
          .dailyTotals,
      ),
    ).toHaveLength(29);
    expect((await get('summary?' + range('2024-02-25', '2024-03-03'))).statusCode).toBe(400);
    expect((await get('rows?' + leap)).statusCode).toBe(400);
  });
  it('keeps list privacy and paginated weekly totals exact across projects including archives', async () => {
    await create(member, p1, { taskId: task, note: 'private' });
    await create(member, p2, { hours: '1.50' });
    await create(owner, p1, { userId: other, hours: '5.00' });
    await db.projects.update({ where: { id: p2 }, data: { status: 'archived' } });
    const own = entriesListSchema.parse(
      (await request('GET', member, p1, '/time-entries?' + range())).json<unknown>(),
    );
    expect(own.total).toBe(1);
    expect(
      (await request('GET', member, p1, '/time-entries?' + range() + '&userId=' + other))
        .statusCode,
    ).toBe(403);
    const response = await app.inject({
      method: 'GET',
      url: '/api/tenants/' + tenantId + '/my-time?' + range() + '&limit=1',
      headers: { authorization: 'Bearer ' + tokens.get(member) },
    });
    expect(response.statusCode, response.body).toBe(200);
    const grid = myTimeResponseSchema.parse(response.json<unknown>());
    expect(grid.rows).toHaveLength(1);
    expect(grid.totalRows).toBe(2);
    expect(grid.totalHours).toBe('3.50');
    expect(grid.dailyTotals[today]).toBe('3.50');
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/tenants/' + tenantId + '/my-time?' + range(shift(-7)),
          headers: { authorization: 'Bearer ' + tokens.get(member) },
        })
      ).statusCode,
    ).toBe(400);
  });
  it('separates interval categories and historical member task cumulative from the date range', async () => {
    await create(owner, p1, { userId: member, taskId: task, workDate: shift(-30), hours: '3.00' });
    await create(owner, p1, { userId: other, taskId: task, hours: '2.00' });
    await create(member, p1, { taskId: unestimated, hours: '1.00' });
    await create(member, p1, { taskId: cancelled, workDate: shift(-1), hours: '1.00' });
    await create(member, p1, { hours: '1.50' });
    const query = '/time-summary?' + range(shift(-1)) + '&userId=' + member;
    const response = await request('GET', owner, p1, query);
    expect(response.statusCode, response.body).toBe(200);
    const summary = summaryResponseSchema.parse(response.json<unknown>());
    expect(summary.interval.totalHours).toBe('3.50');
    expect(summary.interval.nonTaskHours).toBe('1.50');
    expect(summary.interval.cancelledTaskHours).toBe('1.00');
    expect(summary.cumulative.active.actualHours).toBe('5.00');
    expect(summary.cumulative.active.deviationHours).toBe('-3.00');
    expect(summary.cumulative.selectionBasis).toBe('member_historical_entries');
    expect(summary.cumulative.unestimated.actualHours).toBe('1.00');
    expect(summary.cumulative.unestimated.deviationApplicable).toBe(false);
    const grouped = summaryResponseSchema.parse(
      (
        await request('GET', owner, p1, '/time-summary?' + range(shift(-1)) + '&groupBy=user')
      ).json<unknown>(),
    );
    expect(grouped.interval.groupCount).toBe(2);
    expect(grouped.members).toHaveLength(2);
    expect(grouped.members?.map((row) => row.userId)).toEqual([member, other]);
    expect(grouped.members?.[0]?.displayName).toBeTruthy();
    const next = summaryResponseSchema.parse(
      (
        await request(
          'GET',
          owner,
          p1,
          '/time-summary?' + range(shift(-1)) + '&groupBy=user&offset=1&limit=1',
        )
      ).json<unknown>(),
    );
    expect(next.interval.groupCount).toBe(2);
    expect(next.members).toEqual([grouped.members?.[1]]);

    expect((await request('GET', member, p1, query.replace(member, other))).statusCode).toBe(403);
    expect(
      (await request('GET', member, p1, '/time-summary?' + range() + '&groupBy=user')).statusCode,
    ).toBe(403);
    const aggregate = summaryResponseSchema.parse(
      (await request('GET', member, p1, '/time-summary?' + range())).json<unknown>(),
    );
    expect(aggregate.members).toBeUndefined();
    expect(aggregate.interval.totalHours).toBe('4.50');
  });
  it('intersects requirement, iteration and member filters for entries, analysis and export', async () => {
    const iterationId = newId();
    const requirementId = newId();
    const avatarUrl = 'https://example.test/member-avatar.png';
    await db.users.update({ where: { id: member }, data: { avatarUrl } });
    await db.iterations.create({
      data: {
        id: iterationId,
        tenantId,
        projectId: p1,
        code: fixtureCode('I'),
        name: '工时迭代',
        plannedStartDate: calendarDate(shift(-7)),
        plannedEndDate: calendarDate(today),
        createdBy: owner,
      },
    });
    await db.requirements.create({
      data: {
        id: requirementId,
        tenantId,
        projectId: p1,
        code: fixtureCode('R'),
        title: '工时需求',
        status: 'confirmed',
        priority: 'P2',
        createdBy: owner,
      },
    });
    await db.tasks.update({ where: { id: task }, data: { requirementId, iterationId } });
    await db.tasks.update({ where: { id: unestimated }, data: { requirementId } });
    const included = await create(member, p1, { taskId: task, hours: '1.50' });
    await create(other, p1, { taskId: task, hours: '2.00' });
    await create(member, p1, { taskId: unestimated, hours: '3.00' });
    await create(member, p1, { hours: '4.00' });

    const requirement = range() + '&requirementId=' + requirementId;
    const scoped = requirement + '&iterationId=' + iterationId;
    const personal = scoped + '&userId=' + member;
    const allRequirement = await request('GET', owner, p1, '/time-entries?' + requirement);
    expect(entriesListSchema.parse(allRequirement.json<unknown>()).total).toBe(3);
    const response = await request('GET', owner, p1, '/time-entries?' + personal);
    expect(response.statusCode, response.body).toBe(200);
    expect(entriesListSchema.parse(response.json<unknown>()).items).toEqual([
      { ...included, user: { ...included.user, avatarUrl } },
    ]);
    const grouped = await request('GET', owner, p1, '/time-summary?' + scoped + '&groupBy=user');
    expect(grouped.statusCode, grouped.body).toBe(200);
    expect(summaryResponseSchema.parse(grouped.json<unknown>())).toMatchObject({
      interval: { totalHours: '3.50', nonTaskHours: '0.00', groupCount: 2 },
      cumulative: { selectionBasis: 'filtered_tasks', active: { taskCount: 1 } },
      members: [
        { userId: other, hours: '2.00' },
        { userId: member, hours: '1.50' },
      ],
    });
    const own = await request('GET', member, p1, '/time-summary?' + personal);
    expect(own.statusCode, own.body).toBe(200);
    expect(summaryResponseSchema.parse(own.json<unknown>()).interval.totalHours).toBe('1.50');
    expect(
      (await request('GET', member, p1, '/time-entries?' + scoped + '&userId=' + other)).statusCode,
    ).toBe(403);
    const excel = await request('GET', owner, p1, '/exports/time-entries.xlsx?' + personal);
    expect(excel.statusCode, excel.body).toBe(200);
    const book = new ExcelJS.Workbook();
    await book.xlsx.read(Readable.from([excel.rawPayload]));
    expect(book.getWorksheet(1)?.rowCount).toBe(2);
    expect(book.getWorksheet(1)?.getCell('A2').value).toBe(included.id);
  });
  it('snapshots task work-date sums only up to the supplied statsAsOf cutoff', async () => {
    const row = await create(member, p1, { taskId: task, hours: '4.00' });
    const cutoff = new Date();
    await new Promise((resolve) => setTimeout(resolve, 5));
    await create(member, p1, { taskId: task, hours: '2.00' });
    const sum = await db.$transaction((tx) =>
      taskHoursInRange(tx, tenantId, p1, [task, unestimated], {
        startDate: today,
        endDate: today,
        statsAsOf: cutoff,
      }),
    );
    expect(sum.get(task)).toBe('4.00');
    expect(sum.get(unestimated)).toBe('0.00');
    expect(row.hours).toBe('4.00');
  });
});
