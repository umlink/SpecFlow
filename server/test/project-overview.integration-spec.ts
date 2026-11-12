import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scopedFixture, type ScopedFixture } from './support/scoped-fixture.js';
import { fixtureCode } from './support/business-code.js';
import { newId } from '../src/common/utils/id.js';
import { calendarDate, todayIn } from '../src/common/utils/calendar.js';
import {
  overviewResponseSchema,
  overviewWorkloadSchema,
  overviewDelaysSchema,
  overviewTasksSchema,
} from '../src/modules/insights/dto/project-overview.dto.js';

let f: ScopedFixture;
const today = todayIn('Asia/Shanghai');
const shift = (offset: number) => {
  const date = calendarDate(today);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
};
const iterationA = newId(),
  iterationB = newId(),
  lateOpen = newId(),
  lateDone = newId(),
  onTime = newId(),
  blocked = newId(),
  cancelled = newId(),
  noDate = newId(),
  unknownDone = newId(),
  dueToday = newId();
beforeAll(async () => {
  f = await scopedFixture();
  for (const [id, name] of [
    [iterationA, '交付迭代 A'],
    [iterationB, '交付迭代 B'],
  ] as const)
    await f.db.iterations.create({
      data: {
        id,
        code: fixtureCode('I'),
        tenantId: f.tenantId,
        projectId: f.projectId,
        name,
        plannedStartDate: calendarDate(shift(-10)),
        plannedEndDate: calendarDate(shift(5)),
        createdBy: f.leader.userId,
      },
    });
  for (const status of ['confirmed', 'cancelled'])
    await f.db.requirements.create({
      data: {
        id: newId(),
        code: fixtureCode('R'),
        tenantId: f.tenantId,
        projectId: f.projectId,
        title: status,
        priority: 'P2',
        status,
        iterationId: iterationA,
        assigneeId: f.leader.userId,
        createdBy: f.leader.userId,
      },
    });
  for (const [id, status, due, iterationId] of [
    [lateOpen, 'todo', shift(-3), iterationA],
    [lateDone, 'done', shift(-5), iterationA],
    [onTime, 'done', shift(-5), iterationA],
    [blocked, 'blocked', today, iterationA],
    [cancelled, 'cancelled', shift(-5), iterationA],
    [noDate, 'todo', null, iterationA],
    [unknownDone, 'done', shift(-5), iterationB],
    [dueToday, 'todo', today, iterationB],
  ] as const) {
    await f.db.tasks.create({
      data: {
        id,
        code: fixtureCode('T'),
        tenantId: f.tenantId,
        projectId: f.projectId,
        title: id,
        priority: 'P2',
        status,
        iterationId,
        assigneeId: f.leader.userId,
        dueDate: due ? calendarDate(due) : null,
        blockedReason: status === 'blocked' ? '等待依赖接口' : null,
        version: id === lateDone ? 3 : 1,
        createdBy: f.leader.userId,
      },
    });
  }
  for (const [taskId, taskVersion, toStatus, date] of [
    [lateDone, 1, 'done', shift(-6)],
    [lateDone, 2, 'in_progress', shift(-5)],
    [lateDone, 3, 'done', shift(-4)],
    [onTime, 1, 'done', shift(-5)],
  ] as const)
    await f.db.taskStatusHistory.create({
      data: {
        id: newId(),
        tenantId: f.tenantId,
        projectId: f.projectId,
        taskId,
        taskVersion,
        toStatus,
        actorId: f.leader.userId,
        metadata: { effectiveDate: date },
      },
    });
  for (const [taskId, hours] of [
    [lateOpen, '2.50'],
    [lateDone, '1.00'],
    [cancelled, '9.00'],
    [null, '1.00'],
  ] as const)
    await f.db.timeEntries.create({
      data: {
        id: newId(),
        tenantId: f.tenantId,
        projectId: f.projectId,
        taskId,
        userId: f.member.userId,
        workDate: calendarDate(today),
        hours,
        createdBy: f.member.userId,
        updatedBy: f.member.userId,
      },
    });
});
afterAll(async () => {
  await f?.cleanup();
});
async function readOverview(path: string, params: URLSearchParams) {
  const response = await f.request(
    f.member,
    'GET',
    path + (params.size ? '?' + params.toString() : ''),
  );
  expect(response.statusCode, response.body).toBe(200);
  return response.json<unknown>();
}
async function overview(query = '') {
  const params = new URLSearchParams(query);
  const scope = new URLSearchParams();
  for (const key of ['iteration', 'assignee']) {
    const value = params.get(key);
    if (value) scope.set(key, value);
  }
  const page = (key: string) => {
    const result = new URLSearchParams(scope);
    result.set('offset', params.get(key) ?? '0');
    result.set('limit', params.get('limit') ?? '10');
    return result;
  };
  const summary = overviewResponseSchema.parse(await readOverview('/overview', scope));
  const load = overviewWorkloadSchema.parse(
    await readOverview('/overview/workload', page('loadOffset')),
  );
  const delayParams = page('iterationOffset');
  for (const key of ['period', 'startDate', 'endDate']) {
    const value = params.get(key);
    if (value) delayParams.set(key, value);
  }
  const { dateRange, ...iterations } = overviewDelaysSchema.parse(
    await readOverview('/overview/iteration-delays', delayParams),
  );
  const blocked = overviewTasksSchema.parse(
    await readOverview('/overview/blocked-tasks', page('blockedOffset')),
  );
  const overdue = overviewTasksSchema.parse(
    await readOverview('/overview/overdue-tasks', page('overdueOffset')),
  );
  return { ...summary, load, iterations, dateRange, blocked, overdue };
}

describe('delivery project overview, real MySQL', () => {
  it('serves five independent modules in parallel without hitting the three-heavy-query budget', async () => {
    const urls = [
      '/overview',
      '/overview/workload',
      '/overview/iteration-delays',
      '/overview/blocked-tasks',
      '/overview/overdue-tasks',
    ];
    const responses = await Promise.all(urls.map((path) => f.request(f.member, 'GET', path)));
    for (const response of responses) expect(response.statusCode, response.body).toBe(200);
    const summary = overviewResponseSchema.parse(responses[0]?.json<unknown>());
    expect(Object.keys(summary).sort()).toEqual(
      ['projectId', 'dataAsOf', 'timezone', 'project', 'scope', 'totals'].sort(),
    );
    for (const path of urls) {
      expect((await f.request(f.outsider, 'GET', path)).statusCode).toBe(404);
      expect((await f.request(f.member, 'GET', path + '?iteration=' + newId())).statusCode).toBe(
        404,
      );
    }
    for (const path of [
      '/overview',
      '/overview/workload',
      '/overview/blocked-tasks',
      '/overview/overdue-tasks',
    ])
      expect((await f.request(f.member, 'GET', path + '?period=month')).statusCode).toBe(400);
  });
  it('excludes cancelled items and their hours, keeps cumulative hours and zero-load members', async () => {
    const data = await overview();
    expect(data.project.id).toBe(f.projectId);
    expect(data.project.leader.id).toBe(f.leader.userId);
    expect(data.totals).toEqual({
      requirements: 1,
      iterations: 2,
      tasks: 7,
      members: 2,
      cumulativeHours: '4.50',
    });
    expect(data.load.items.find((item) => item.userId === f.member.userId)?.taskCount).toBe(0);
    expect(data.load.items.find((item) => item.userId === f.leader.userId)).toMatchObject({
      taskCount: 4,
      inProgress: 0,
      blocked: 1,
      overdue: 1,
    });
    expect(data.blocked.items.map((item) => item.id)).toEqual([blocked]);
    expect(data.overdue.items.map((item) => item.id)).toEqual([lateOpen]);
    expect(data.overdue.total).toBe(1);
    expect(data.dateRange).toBeNull();
  });
  it('uses the latest completion business date, includes late completion, and reports missing history honestly', async () => {
    const data = await overview();
    expect(data.iterations.items.find((item) => item.id === iterationA)).toMatchObject({
      taskCount: 5,
      done: 2,
      due: 3,
      late: 2,
      unknown: 0,
      delayRate: '0.6667',
    });
    expect(data.iterations.items.find((item) => item.id === iterationB)).toMatchObject({
      taskCount: 2,
      due: 1,
      late: 0,
      unknown: 1,
      delayRate: null,
    });
    const period = await overview(`?period=custom&startDate=${shift(-3)}&endDate=${shift(-3)}`);
    expect(period.iterations.items.find((item) => item.id === iterationA)).toMatchObject({
      due: 1,
      late: 1,
      delayRate: '1.0000',
    });
    expect(period.totals.cumulativeHours).toBe('4.50');
    expect(period.overdue.total).toBe(1);
  });
  it('applies iteration/member scopes and keeps exact totals on empty page offsets', async () => {
    const iteration = await overview(`?iteration=${iterationA}`);
    expect(iteration.totals).toMatchObject({
      requirements: 1,
      iterations: 1,
      tasks: 5,
      cumulativeHours: '3.50',
    });
    const mine = await overview('?assignee=me');
    expect(mine.scope.assignee?.id).toBe(f.member.userId);
    expect(mine.totals.tasks).toBe(0);
    expect(mine.totals.cumulativeHours).toBe('1.00');
    expect(mine.load.items).toHaveLength(1);
    expect(mine.load.items[0]?.taskCount).toBe(0);
    const pages = await overview(
      '?limit=1&loadOffset=1&iterationOffset=1&blockedOffset=99&overdueOffset=99',
    );
    expect(pages.load.items).toHaveLength(1);
    expect(pages.load.total).toBe(2);
    expect(pages.iterations.items).toHaveLength(1);
    expect(pages.iterations.total).toBe(2);
    expect(pages.blocked).toMatchObject({ items: [], total: 1, offset: 99 });
    expect(pages.overdue).toMatchObject({ items: [], total: 1, offset: 99 });
  });
  it('validates input, rechecks project access and rejects foreign iteration/member identifiers', async () => {
    for (const query of [
      '?period=custom',
      '?period=custom&startDate=2026-02-30&endDate=2026-03-01',
      `?period=custom&startDate=${today}&endDate=${shift(1)}`,
      '?period=all&startDate=2026-01-01',
      '?limit=1000',
    ])
      expect(
        (await f.request(f.member, 'GET', '/overview/iteration-delays' + query)).statusCode,
      ).toBe(400);
    expect((await f.request(f.outsider, 'GET', '/overview')).statusCode).toBe(404);
    expect((await f.request(f.member, 'GET', `/overview?iteration=${newId()}`)).statusCode).toBe(
      404,
    );
    expect(
      (await f.request(f.member, 'GET', `/overview?assignee=${f.outsider.userId}`)).statusCode,
    ).toBe(404);
    await f.db.projectMembers.update({
      where: { projectId_userId: { projectId: f.projectId, userId: f.member.userId } },
      data: { status: 'removed' },
    });
    try {
      expect((await f.request(f.member, 'GET', '/overview')).statusCode).toBe(404);
    } finally {
      await f.db.projectMembers.update({
        where: { projectId_userId: { projectId: f.projectId, userId: f.member.userId } },
        data: { status: 'active' },
      });
    }
  });
});
