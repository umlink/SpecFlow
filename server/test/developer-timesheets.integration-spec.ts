import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import { workCalendarResponseSchema } from '../src/modules/timesheets/dto/work-calendar.dto.js';
import { newId } from '../src/common/utils/id.js';
import { DeveloperTokensService } from '../src/modules/developer-access/developer-tokens.service.js';
import { sessionResponse } from '../src/modules/developer-access/developer-rest.dto.js';
import { timeReportDay, timeReportResult } from '../src/modules/timesheets/dto/time-reports.dto.js';
import * as audit from '../src/common/utils/audit.js';

let f: ScopedFixture;
let bearer: string;
let outsider: string;
async function post(path: string, payload: object, token = bearer) {
  return f.app.inject({
    method: 'POST',
    url: '/api/developer/timesheets/day/' + path,
    headers: { authorization: 'Bearer ' + token },
    payload,
  });
}
async function day(limit = 50) {
  const response = await post('query', { limit });
  expect(response.statusCode, response.body).toBe(200);
  return timeReportDay.parse(response.json());
}
function activity(note = '核对工时填报', amount = '2.00') {
  return {
    projectId: f.projectId,
    source: { type: 'activity', repositoryKey: 'a'.repeat(64), activityId: newId() },
    hours: amount,
    note,
  };
}
async function submit(entries: object[], mode = 'manual_entry', targetHours?: string) {
  const snapshot = await day();
  return post('submit', {
    mode,
    workDate: snapshot.today,
    expectedDayVersion: snapshot.dayVersion,
    idempotencyKey: newId(),
    entries,
    ...(targetHours ? { targetHours } : {}),
  });
}
beforeAll(async () => {
  f = await scopedFixture();
  await f.db.tenantSettings.update({
    where: { tenantId: f.tenantId },
    data: { developerAccessEnabled: true },
  });
  const tokens = f.app.get(DeveloperTokensService);
  for (const [actor, name] of [
    [f.member, 'reporter'],
    [f.outsider, 'outsider'],
  ] as const) {
    const pat = await tokens.create(actor, f.tenantId, { name });
    const response = await f.app.inject({
      method: 'POST',
      url: '/api/developer/token',
      headers: { authorization: 'Bearer ' + pat.token },
      payload: {},
    });
    expect(response.statusCode).toBe(200);
    const session = sessionResponse.parse(response.json()).accessToken;
    if (name === 'reporter') bearer = session;
    else outsider = session;
  }
});
beforeEach(async () => {
  vi.restoreAllMocks();
  await f.db.auditLogs.deleteMany({ where: { tenantId: f.tenantId } });
  await f.db.idempotencyKeys.deleteMany({ where: { tenantId: f.tenantId } });
  await f.db.timeEntries.deleteMany({ where: { tenantId: f.tenantId } });
  await f.db.timeEntryDailyTotals.deleteMany({ where: { tenantId: f.tenantId } });
  await f.db.tenantSettings.update({
    where: { tenantId: f.tenantId },
    data: { timesheetStepHours: '0.50', workdays: [1, 2, 3, 4, 5] },
  });
  await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'active' } });
  await f.db.projectMembers.updateMany({
    where: { projectId: f.projectId, userId: f.member.userId },
    data: { status: 'active' },
  });
});
afterAll(async () => {
  vi.restoreAllMocks();
  if (f) {
    await f.db.personalAccessTokens.deleteMany({ where: { tenantId: f.tenantId } });
    await f.cleanup();
  }
});

it('adds a manual entry to a fractional existing day and safely replays after later edits', async () => {
  await f.db.tenantSettings.update({
    where: { tenantId: f.tenantId },
    data: { timesheetStepHours: '0.25' },
  });
  const snapshot = await day();
  const initial = await f.request(f.member, 'POST', '/time-entries', {
    workDate: snapshot.today,
    hours: '0.25',
  });
  expect(initial.statusCode).toBe(200);
  const current = await day();
  const entry = activity();
  const payload = {
    mode: 'manual_entry',
    workDate: current.today,
    expectedDayVersion: current.dayVersion,
    idempotencyKey: newId(),
    entries: [entry],
  };
  const response = await post('submit', payload);
  expect(response.statusCode, response.body).toBe(200);
  const saved = timeReportResult.parse(response.json());
  expect(saved).toMatchObject({ submittedHours: '2.00', totalHours: '2.25' });
  const row = (await day()).items.find((item) => item.id === saved.entryIds[0]);
  expect(row?.reportSourceKey).toBe('activity:' + 'a'.repeat(64) + ':' + entry.source.activityId);
  const edited = await f.request(f.member, 'PATCH', '/time-entries/' + row?.id, {
    version: row?.version,
    note: '核对后更新备注',
  });
  expect(edited.statusCode).toBe(200);
  expect((await post('submit', payload)).statusCode).toBe(200);
  expect((await post('submit', { ...payload, entries: [activity('不同内容')] })).statusCode).toBe(
    409,
  );
  expect((await submit([entry])).statusCode).toBe(409);
  expect((await day()).totalHours).toBe('2.25');
  expect(await f.db.timeEntries.count({ where: { tenantId: f.tenantId } })).toBe(2);
});

it('writes task and defect time atomically, excludes recorded sources and preserves ordinary task entry behavior', async () => {
  const task = await f.db.tasks.create({
    data: {
      id: newId(),
      tenantId: f.tenantId,
      projectId: f.projectId,
      code: 'SCOPED-T-1',
      title: '工时任务',
      priority: 'P2',
      createdBy: f.member.userId,
      assigneeId: f.member.userId,
    },
  });
  const defect = await f.db.defects.create({
    data: {
      id: newId(),
      tenantId: f.tenantId,
      projectId: f.projectId,
      code: 'SCOPED-D-1',
      title: '修复工时',
      reporterId: f.member.userId,
      severity: 'medium',
      priority: 'P2',
      createdBy: f.member.userId,
    },
  });
  const entries = [
    {
      projectId: f.projectId,
      source: { type: 'task', taskId: task.id },
      hours: '5.00',
      note: '完成任务',
    },
    {
      projectId: f.projectId,
      source: { type: 'defect', defectId: defect.id },
      hours: '3.00',
      note: '修复 SCOPED-D-1',
    },
  ];
  const response = await submit(entries, 'daily_target', '8.00');
  expect(response.statusCode, response.body).toBe(200);
  const result = await day();
  expect(result.totalHours).toBe('8.00');
  expect(result.items.find((item) => item.taskId === task.id)?.taskCode).toBe(task.code);
  expect(
    result.items.find((item) => item.reportSourceKey === 'defect:' + defect.id)?.taskId,
  ).toBeNull();
  expect((await submit([entries[0] ?? {}])).statusCode).toBe(409);
  expect(
    (
      await submit([
        {
          projectId: f.projectId.toUpperCase(),
          source: { type: 'task', taskId: task.id.toUpperCase() },
          hours: '0.50',
          note: '相同UUID不同大小写',
        },
      ])
    ).statusCode,
  ).toBe(409);
  const ordinary = await f.request(f.member, 'POST', '/time-entries', {
    workDate: result.today,
    taskId: task.id,
    hours: '0.50',
  });
  expect(ordinary.statusCode).toBe(200);
  const oldDefect = result.items.find((item) => item.reportSourceKey === 'defect:' + defect.id);
  const changed = await f.request(f.member, 'PATCH', '/time-entries/' + oldDefect?.id, {
    version: oldDefect?.version,
    taskId: task.id,
  });
  expect(changed.statusCode).toBe(200);
  expect(await f.db.timeEntries.findUnique({ where: { id: oldDefect?.id } })).toMatchObject({
    reportSourceKey: null,
  });
});

it('checks each project in a mixed report and rejects replay after membership loss', async () => {
  const projectId = newId();
  const tenantId = f.tenantId;
  await f.db.projects.create({
    data: {
      id: projectId,
      tenantId,
      key: 'SECOND',
      name: 'Second',
      leaderId: f.leader.userId,
      createdBy: f.leader.userId,
    },
  });
  const snapshot = await day();
  const entries = [{ ...activity('second'), projectId }, activity('first')];
  const payload = {
    mode: 'daily_target',
    targetHours: '4.00',
    workDate: snapshot.today,
    expectedDayVersion: snapshot.dayVersion,
    idempotencyKey: newId(),
    entries,
  };
  expect((await post('submit', payload)).statusCode).toBe(404);
  expect(await f.db.timeEntries.count({ where: { tenantId } })).toBe(0);
  const memberId = newId();
  await f.db.projectMembers.create({
    data: {
      id: memberId,
      tenantId,
      projectId,
      userId: f.member.userId,
      role: 'member',
      joinedAt: new Date(),
    },
  });
  const saved = await post('submit', payload);
  expect(saved.statusCode, saved.body).toBe(200);
  expect((await post('submit', payload)).json()).toEqual(saved.json());
  await f.db.projectMembers.update({ where: { id: memberId }, data: { status: 'removed' } });
  expect((await post('submit', payload)).statusCode).toBe(404);
  expect(await f.db.timeEntries.count({ where: { tenantId } })).toBe(2);
});

it('rejects stale day versions and paginated snapshots, including simultaneous submissions', async () => {
  const snapshot = await day();
  const make = () => ({
    mode: 'manual_entry',
    workDate: snapshot.today,
    expectedDayVersion: snapshot.dayVersion,
    idempotencyKey: newId(),
    entries: [activity()],
  });
  const responses = await Promise.all([post('submit', make()), post('submit', make())]);
  expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 409]);
  expect((await submit([activity()])).statusCode).toBe(200);
  const page = await day(1);
  expect(page.nextCursor).not.toBeNull();
  const first = page.items[0];
  const update = await f.request(f.member, 'PATCH', '/time-entries/' + first?.id, {
    version: first?.version,
    note: '只改备注也改变快照',
  });
  expect(update.statusCode).toBe(200);
  expect((await post('query', { limit: 1, cursor: page.nextCursor })).statusCode).toBe(409);
  expect((await post('submit', make())).statusCode).toBe(409);
  expect((await day()).totalHours).toBe('4.00');
});

it('rejects invalid totals, modes and steps and rolls back a write that fails during audit', async () => {
  expect((await submit([activity()], 'daily_target', '8.00')).statusCode).toBe(409);
  expect((await submit([activity()], 'manual_entry', '8.00')).statusCode).toBe(400);
  expect((await submit([activity('bad step', '0.25')])).statusCode).toBe(400);
  await f.db.tenantSettings.update({
    where: { tenantId: f.tenantId },
    data: { timesheetStepHours: '0.75' },
  });
  expect((await submit([activity()])).statusCode).toBe(400);
  const spy = vi.spyOn(audit, 'writeAudit').mockRejectedValueOnce(new Error('audit unavailable'));
  try {
    expect((await submit([activity('合法交集步长', '1.50')])).statusCode).toBe(500);
  } finally {
    spy.mockRestore();
  }
  expect((await day()).totalHours).toBe('0.00');
  expect(await f.db.timeEntries.count({ where: { tenantId: f.tenantId } })).toBe(0);
  expect(
    await f.db.idempotencyKeys.count({ where: { tenantId: f.tenantId, scope: 'time.report' } }),
  ).toBe(0);
  expect((await submit([activity('合法交集步长', '1.50')])).statusCode).toBe(200);
});

it('keeps restricted project details hidden while accounting for all own daily hours', async () => {
  expect((await submit([activity('原项目机密内容')])).statusCode).toBe(200);
  await f.db.projectMembers.updateMany({
    where: { projectId: f.projectId, userId: f.member.userId },
    data: { status: 'inactive' },
  });
  const hidden = await day();
  expect(hidden).toMatchObject({ totalHours: '2.00', hasRestrictedEntries: true, items: [] });
  expect((await submit([activity()])).statusCode).toBe(404);
  await f.db.tenantMembers.updateMany({
    where: { tenantId: f.tenantId, userId: f.outsider.userId },
    data: { role: 'admin' },
  });
  const payload = {
    mode: 'manual_entry',
    workDate: hidden.today,
    expectedDayVersion: 0,
    idempotencyKey: newId(),
    entries: [activity()],
  };
  expect((await post('submit', payload, outsider)).statusCode).toBe(404);
  const ownOutsider = await post('query', {}, outsider);
  expect(timeReportDay.parse(ownOutsider.json()).totalHours).toBe('0.00');
  await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
  await f.db.projectMembers.updateMany({
    where: { projectId: f.projectId, userId: f.member.userId },
    data: { status: 'active' },
  });
  expect((await submit([activity()])).statusCode).toBe(409);
});

it('enforces the half-hour and 24-hour limits, date scope and project source ownership', async () => {
  const snapshot = await day();
  for (const value of ['0', '0.25', '24.5', '25', 'NaN'])
    expect((await submit([activity('无效时长', value)])).statusCode).toBe(400);
  const wrongDay = await post('submit', {
    mode: 'manual_entry',
    workDate: '2020-01-01',
    expectedDayVersion: 0,
    idempotencyKey: newId(),
    entries: [activity()],
  });
  expect(wrongDay.statusCode).toBe(409);
  const unknownSource = {
    projectId: f.projectId,
    source: { type: 'task', taskId: newId() },
    hours: '0.50',
    note: '未知任务',
  };
  expect((await submit([activity(), unknownSource], 'daily_target', '2.50')).statusCode).toBe(404);
  expect((await day()).totalHours).toBe('0.00');
  expect((await submit([activity('半小时边界', '0.50')])).statusCode).toBe(200);
  expect(
    (await submit([activity('总量到24小时', '23.50')], 'daily_target', '24.00')).statusCode,
  ).toBe(200);
  expect((await submit([activity('超过组织每日上限', '0.50')])).statusCode).toBe(400);
  expect((await day()).totalHours).toBe('24.00');
  expect(snapshot.totalHours).toBe('0.00');
});

it('resolves task and defect codes in the authorized project regardless of assignment', async () => {
  const task = await f.db.tasks.create({
    data: {
      id: newId(),
      tenantId: f.tenantId,
      projectId: f.projectId,
      code: 'SCOPED-T-13',
      title: '其他成员任务',
      priority: 'P2',
      createdBy: f.leader.userId,
      assigneeId: f.leader.userId,
    },
  });
  const defect = await f.db.defects.create({
    data: {
      id: newId(),
      tenantId: f.tenantId,
      projectId: f.projectId,
      code: 'SCOPED-D-13',
      title: '协作缺陷',
      reporterId: f.leader.userId,
      createdBy: f.leader.userId,
    },
  });
  const response = await post('query', {
    references: [
      { projectId: f.projectId, code: task.code },
      { projectId: f.projectId, code: defect.code },
    ],
  });
  expect(response.statusCode, response.body).toBe(200);
  expect(timeReportDay.parse(response.json()).resolvedSources).toContainEqual({
    projectId: f.projectId,
    type: 'defect',
    id: defect.id,
    code: defect.code,
    title: defect.title,
  });
  expect(timeReportDay.parse(response.json()).resolvedSources).toContainEqual({
    projectId: f.projectId,
    type: 'task',
    id: task.id,
    code: task.code,
    title: task.title,
  });
  expect(
    (
      await submit([
        {
          projectId: f.projectId,
          source: { type: 'task', taskId: task.id },
          hours: '1.00',
          note: '协作修复',
        },
      ])
    ).statusCode,
  ).toBe(200);
  expect(
    (await post('query', { references: [{ projectId: f.projectId, code: task.code }] }, outsider))
      .statusCode,
  ).toBe(404);
  expect(
    (await post('query', { references: [{ projectId: f.projectId, code: 'SCOPED-T-99999' }] }))
      .statusCode,
  ).toBe(404);
  expect(
    (await post('query', { references: [{ projectId: f.projectId, code: 'SCOPED-R-13' }] }))
      .statusCode,
  ).toBe(400);
});

it('serves cross-year calendars with live tenant workdays and shares the report date result', async () => {
  await f.db.tenantSettings.update({ where: { tenantId: f.tenantId }, data: { workdays: [7] } });
  const session = await f.app.get(AuthService).issueAccess(f.outsider, f.tenantId);
  const request = (start: string, end: string, tenant = f.tenantId) =>
    f.app.inject({
      method: 'GET',
      url: '/api/tenants/' + tenant + '/my-time/calendar?startDate=' + start + '&endDate=' + end,
      headers: { authorization: 'Bearer ' + session.accessToken },
    });
  const response = await request('2026-12-28', '2027-01-03');
  expect(response.statusCode, response.body).toBe(200);
  const result = workCalendarResponseSchema.parse(response.json());
  expect(result.days).toHaveLength(7);
  expect(result.days.find((entry) => entry.date === '2027-01-01')?.festivals).toContainEqual({
    id: 'new_year',
    name: '元旦',
  });
  expect(result.days.at(-1)?.isWorkday).toBe(true);
  expect((await request('2026-12-01', '2027-01-12')).statusCode).toBe(400);
  expect((await request('2026-02-30', '2026-03-01')).statusCode).toBe(400);
  expect((await request('2027-01-03', '2027-01-01')).statusCode).toBe(400);
  expect([403, 404]).toContain((await request('2027-01-01', '2027-01-03', newId())).statusCode);
  const snapshot = await day();
  expect(snapshot.calendarDay.date).toBe(snapshot.today);
  expect(snapshot.calendarDay.festivalStatus).toBe('calculated');
  expect(snapshot.calendarDay.lunarDateText).not.toBeNull();
});
