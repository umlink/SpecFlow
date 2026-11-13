import { cleanupRequirementSources } from './support/requirement-cleanup.js';
import { projectTimeFacts } from '../src/modules/timesheets/project-time-facts.js';
import { taskListCount } from '../src/modules/tasks/task-list-count.js';
import { fixtureCode } from './support/business-code.js';
import { installEnvelopePayloadReader } from './support/envelope.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { InsightsModule } from '../src/modules/insights/insights.module.js';
import {
  dashboardResponseSchema,
  riskResponseSchema,
} from '../src/modules/insights/dto/insights.dto.js';
import { newId } from '../src/common/utils/id.js';
import { calendarDate, todayIn } from '../src/common/utils/calendar.js';
import { runHeavyQuery } from '../src/common/utils/query-budget.js';
import { testDatabase } from './support/database.js';
const db = testDatabase(),
  tenantId = newId(),
  otherTenant = newId(),
  owner = newId(),
  member = newId(),
  nonmember = newId(),
  p1 = newId(),
  p2 = newId(),
  overdue = newId(),
  blocked = newId(),
  done = newId(),
  cancelled = newId(),
  unestimated = newId(),
  requirement = newId();
const users = [owner, member, nonmember],
  tokens = new Map<string, string>();
let app: NestFastifyApplication;
const today = todayIn('Asia/Shanghai'),
  shift = (n: number) => {
    const d = calendarDate(today);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
function get(path: string, userId = member, pid = p1, tid = tenantId) {
  return app.inject({
    method: 'GET',
    url: '/api/tenants/' + tid + '/projects/' + pid + path,
    headers: { authorization: 'Bearer ' + tokens.get(userId) },
  });
}
beforeAll(async () => {
  const module = await Test.createTestingModule({ imports: [AppModule, InsightsModule] }).compile();
  app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  await setupApp(app);

  installEnvelopePayloadReader(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  for (const id of users) {
    await db.users.create({
      data: {
        id,
        email: id + '@insights.test',
        username: id,
        passwordHash: 'fixture',
        displayName: id,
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
  for (const tid of [tenantId, otherTenant])
    await db.tenants.create({
      data: { id: tid, name: 'Insight test', slug: tid, ownerUserId: owner, status: 'active' },
    });
  await db.tenantSettings.create({
    data: {
      tenantId,
      notificationDefaults: {},
      riskOverloadTaskCount: 1,
      riskOverloadHours: '4.00',
      riskDueSoonDays: 7,
    },
  });
  for (const userId of users)
    await db.tenantMembers.create({
      data: {
        id: newId(),
        tenantId,
        userId,
        role: userId === member ? 'member' : 'owner',
        status: 'active',
        joinedAt: new Date(),
      },
    });
  for (const id of [p1, p2])
    await db.projects.create({
      data: {
        id,
        tenantId,
        key: id.slice(-12),
        name: 'Insights',
        leaderId: owner,
        createdBy: owner,
        endDate: calendarDate(shift(3)),
      },
    });
  for (const userId of [owner, member])
    await db.projectMembers.create({
      data: {
        id: newId(),
        tenantId,
        projectId: p1,
        userId,
        role: userId === owner ? 'leader' : 'member',
        status: 'active',
        joinedAt: new Date(),
      },
    });
  await db.requirements.create({
    data: {
      code: fixtureCode('R'),
      id: requirement,
      tenantId,
      projectId: p1,
      title: 'Confirmed without effective tasks',
      priority: 'P1',
      status: 'confirmed',
      createdBy: owner,
    },
  });
  for (const [id, status, estimate] of [
    [overdue, 'todo', '2.00'],
    [blocked, 'blocked', '3.00'],
    [done, 'done', '4.00'],
    [cancelled, 'cancelled', '9.00'],
    [unestimated, 'todo', null],
  ] as const)
    await db.tasks.create({
      data: {
        code: fixtureCode('T'),
        id,
        tenantId,
        projectId: p1,
        title: 'Insight ' + status,
        priority: 'P1',
        status,
        estimateHours: estimate,
        assigneeId: id === unestimated ? owner : member,
        dueDate: calendarDate(shift(-1)),
        blockedReason: status === 'blocked' ? 'External blocker' : null,
        requirementId: id === cancelled ? requirement : null,
        createdBy: owner,
      },
    });
  for (const [taskId, hours, date] of [
    [overdue, '3.00', today],
    [overdue, '4.00', shift(-30)],
    [done, '1.00', today],
    [cancelled, '7.00', today],
    [unestimated, '1.00', today],
  ] as const)
    await db.timeEntries.create({
      data: {
        id: newId(),
        tenantId,
        projectId: p1,
        taskId,
        userId: member,
        workDate: calendarDate(date),
        hours,
        createdBy: member,
        updatedBy: member,
        note: 'private record',
      },
    });
});
afterAll(async () => {
  await app?.close();
  await db.$transaction(async (tx) => {
    await tx.timeEntries.deleteMany({ where: { tenantId } });
    await tx.tasks.deleteMany({ where: { tenantId } });
    await cleanupRequirementSources(tx, { tenantId });
    await tx.requirements.deleteMany({ where: { tenantId } });
    await tx.projectMembers.deleteMany({ where: { tenantId } });
    await tx.projects.deleteMany({ where: { tenantId } });
    await tx.tenantSettings.deleteMany({ where: { tenantId } });
    await tx.tenantMembers.deleteMany({ where: { tenantId } });
    await tx.tenants.deleteMany({ where: { id: { in: [tenantId, otherTenant] } } });
    await tx.refreshTokens.deleteMany({ where: { userId: { in: users } } });
    await tx.users.deleteMany({ where: { id: { in: users } } });
  });
  await db.$disconnect();
});
describe('insights real Fastify/MySQL', () => {
  it('filters iteration/member consistently, keeps current status independent of time, and rejects foreign filters', async () => {
    const iteration = newId(),
      foreignIteration = newId();
    for (const [id, projectId] of [
      [iteration, p1],
      [foreignIteration, p2],
    ] as const)
      await db.iterations.create({
        data: {
          id,
          code: fixtureCode('I'),
          tenantId,
          projectId,
          name: 'Overview scope',
          createdBy: owner,
          plannedStartDate: calendarDate(today),
          plannedEndDate: calendarDate(shift(7)),
        },
      });
    await db.tasks.update({ where: { id: overdue }, data: { iterationId: iteration } });
    try {
      const selection = `iteration=${iteration}&assignee=${member}`;
      const response = await get(`/dashboard?${selection}`);
      expect(response.statusCode, response.body).toBe(200);
      const current = dashboardResponseSchema.parse(response.json<unknown>());
      expect(current.scope.iteration).toEqual({ id: iteration, name: 'Overview scope' });
      expect(current.scope.assignee?.id).toBe(member);
      expect(current.completion).toEqual({ done: 0, effective: 1, cancelled: 0, rate: '0.0000' });
      expect(current.load.items).toMatchObject([{ userId: member, taskCount: 1 }]);
      expect(current.time.totalHours).toBe('3.00');
      expect(current.time.nonTaskHours).toBe('0.00');
      expect(current.time.cumulative.active.actualHours).toBe('7.00');
      expect(current.timeTrend).toEqual([{ date: today, hours: '3.00' }]);
      expect(current.risks.counts).toMatchObject({
        overdue: 1,
        overtime: 1,
        overload: 0,
        project_due: 0,
      });
      const risks = riskResponseSchema.parse(
        (await get(`/risks?${selection}&limit=5`)).json<unknown>(),
      );
      expect(current.risks).toEqual({
        total: risks.total,
        counts: risks.counts,
        preview: risks.items,
      });
      const past = dashboardResponseSchema.parse(
        (
          await get(
            `/dashboard?${selection}&period=custom&startDate=${shift(-30)}&endDate=${shift(-30)}`,
          )
        ).json<unknown>(),
      );
      expect(past.completion).toEqual(current.completion);
      expect(past.time.totalHours).toBe('4.00');
      expect(past.time.cumulative).toEqual(current.time.cumulative);
      expect(past.recent).toEqual([]);
      const empty = dashboardResponseSchema.parse(
        (await get(`/dashboard?iteration=${iteration}&assignee=${owner}`)).json<unknown>(),
      );
      expect(empty.completion.effective).toBe(0);
      expect(empty.time.totalHours).toBe('0.00');
      expect(empty.risks.total).toBe(0);
      const mine = dashboardResponseSchema.parse(
        (await get('/dashboard?assignee=me')).json<unknown>(),
      );
      expect(mine.scope.assignee?.id).toBe(member);
      const unplanned = dashboardResponseSchema.parse(
        (await get('/dashboard?iteration=unplanned')).json<unknown>(),
      );
      expect(unplanned.scope.unplanned).toBe(true);
      expect(unplanned.time.totalHours).toBe('9.00');
      expect(unplanned.completion.effective).toBe(3);
      for (const path of ['/dashboard', '/risks']) {
        expect((await get(`${path}?iteration=${foreignIteration}`)).statusCode).toBe(404);
        expect((await get(`${path}?assignee=${nonmember}`)).statusCode).toBe(404);
      }
      const page = riskResponseSchema.parse(
        (await get(`/risks?${selection}&limit=1`)).json<unknown>(),
      );
      expect(page.pageInfo.nextCursor).not.toBeNull();
      expect(
        (await get(`/risks?iteration=unplanned&limit=1&cursor=${page.pageInfo.nextCursor}`))
          .statusCode,
      ).toBe(400);
    } finally {
      await db.tasks.update({ where: { id: overdue }, data: { iterationId: null } });
      await db.iterations.deleteMany({ where: { id: { in: [iteration, foreignIteration] } } });
    }
  });
  it('validates dates, preset conflicts, maximum range and future dates', async () => {
    for (const query of [
      'period=custom',
      'period=custom&startDate=2026-02-30&endDate=2026-03-01',
      'period=custom&startDate=2026-03-02&endDate=2026-03-01',
      'period=custom&startDate=2024-01-01&endDate=2025-01-01',
      'period=week&startDate=2026-01-01',
      `period=custom&startDate=${today}&endDate=${shift(1)}`,
      'iteration=not-a-uuid',
    ])
      expect((await get('/dashboard?' + query)).statusCode, query).toBe(400);
    for (const period of ['month', 'last30']) {
      const response = await get('/dashboard?period=' + period);
      expect(response.statusCode, response.body).toBe(200);
      const data = dashboardResponseSchema.parse(response.json<unknown>());
      expect(data.time.dateRange.endDate).toBe(today);
    }
  });
  it('keeps indexed priority totals identical to Prisma for every list filter', async () => {
    const missingId = newId();
    const cases: [Record<string, unknown>, Prisma.TasksWhereInput][] = [
      [{}, {}],
      [{ status: 'todo' }, { status: 'todo' }],
      [{ assigneeId: member }, { assigneeId: member }],
      [{ unassigned: true }, { assigneeId: null }],
      [{ unplanned: true }, { iterationId: null }],
      [{ iterationId: missingId }, { iterationId: missingId }],
      [{ requirementId: requirement }, { requirementId: requirement }],
      [{ parentTaskId: overdue }, { parentTaskId: overdue }],
      [{ code: 'MISSING-T-1' }, { code: 'MISSING-T-1' }],
      [
        { dueFrom: shift(-1), dueTo: today },
        { dueDate: { gte: calendarDate(shift(-1)), lte: calendarDate(today) } },
      ],
      [{ dueFrom: today }, { dueDate: { gte: calendarDate(today) } }],
      [{ dueTo: shift(-2) }, { dueDate: { lte: calendarDate(shift(-2)) } }],
      [{ labelId: missingId }, { labelLinks: { some: { labelId: missingId } } }],
      [
        { status: 'cancelled', assigneeId: member, requirementId: requirement },
        { status: 'cancelled', assigneeId: member, requirementId: requirement },
      ],
    ];
    for (const [input, filter] of cases) {
      const actual = await taskListCount(db, {
        tenantId,
        projectId: p1,
        priority: 'P1',
        ...filter,
      });
      const expected = await db.tasks.count({
        where: { tenantId, projectId: p1, priority: 'P1', ...filter },
      });
      expect(actual, JSON.stringify(input)).toBe(expected);
    }
    expect(await taskListCount(db, { tenantId: otherTenant, projectId: p1, priority: 'P1' })).toBe(
      0,
    );
  });
  it('keeps dashboard risk totals and preview consistent with the risk list', async () => {
    const dashboard = dashboardResponseSchema.parse((await get('/dashboard')).json<unknown>());
    const risks = riskResponseSchema.parse((await get('/risks?limit=5')).json<unknown>());
    expect(dashboard.risks).toEqual({
      total: risks.total,
      counts: risks.counts,
      preview: risks.items,
    });
  });
  it('matches the independent time query for mixed estimates, cancelled/unassigned tasks and non-task hours', async () => {
    const ids = Array.from({ length: 5 }, () => newId());
    const entries = Array.from({ length: 6 }, () => newId());
    try {
      for (const [i, id] of ids.entries())
        await db.tasks.create({
          data: {
            id,
            code: fixtureCode('T'),
            tenantId,
            projectId: p1,
            createdBy: owner,
            title: 'Mixed aggregate',
            priority: 'P2',
            status: i >= 3 ? 'cancelled' : 'todo',
            assigneeId: i === 2 ? null : member,
            estimateHours: i % 2 === 0 ? '2.00' : null,
          },
        });
      for (const [i, id] of entries.entries())
        await db.timeEntries.create({
          data: {
            id,
            tenantId,
            projectId: p1,
            taskId: ids[i] ?? null,
            userId: member,
            workDate: calendarDate(today),
            hours: '0.50',
            createdBy: member,
            updatedBy: member,
          },
        });
      const monday = calendarDate(today);
      monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
      const sunday = new Date(monday);
      sunday.setUTCDate(sunday.getUTCDate() + 6);
      const reference = await projectTimeFacts(db, tenantId, p1, {
        startDate: monday.toISOString().slice(0, 10),
        endDate: sunday.toISOString().slice(0, 10),
      });
      const response = await get('/dashboard');
      expect(response.statusCode, response.body).toBe(200);
      const actual = dashboardResponseSchema.parse(response.json<unknown>());
      expect(actual.time.cumulative).toEqual(reference.cumulative);
      expect(actual.time.totalHours).toBe(reference.interval.totalHours);
      expect(actual.time.taskHours).toBe(reference.interval.taskHours);
      expect(actual.time.cancelledTaskHours).toBe(reference.interval.cancelledTaskHours);
      expect(actual.time.nonTaskHours).toBe('0.50');
      const unplanned = dashboardResponseSchema.parse(
        (await get('/dashboard?iteration=unplanned')).json<unknown>(),
      );
      expect(unplanned.time.nonTaskHours).toBe('0.00');
      expect(unplanned.time.totalHours).toBe(
        new Prisma.Decimal(actual.time.totalHours).minus('0.50').toFixed(2),
      );
      const ownerScope = dashboardResponseSchema.parse(
        (await get(`/dashboard?assignee=${owner}`)).json<unknown>(),
      );
      // The owner's task was logged by another member: attribution follows the current task owner.
      expect(ownerScope.time.totalHours).toBe('1.00');
      const unassigned = dashboardResponseSchema.parse(
        (await get('/dashboard?assignee=unassigned')).json<unknown>(),
      );
      expect(unassigned.scope.unassigned).toBe(true);
      expect(unassigned.time.totalHours).toBe('0.50');
      expect(unassigned.time.nonTaskHours).toBe('0.00');
      const load = await db.tasks.groupBy({
        by: ['assigneeId'],
        where: { tenantId, projectId: p1, status: { in: ['todo', 'in_progress', 'blocked'] } },
        _count: true,
        _sum: { estimateHours: true },
      });
      expect(actual.load.total).toBe(load.length);
      for (const row of load) {
        const item = actual.load.items.find((item) => item.userId === row.assigneeId);
        expect(item?.taskCount).toBe(row._count);
        expect(item?.estimateHours).toBe(
          (row._sum.estimateHours ?? new Prisma.Decimal(0)).toFixed(2),
        );
      }
      const risks = riskResponseSchema.parse((await get('/risks?limit=5')).json<unknown>());
      expect(actual.risks).toEqual({
        total: risks.total,
        counts: risks.counts,
        preview: risks.items,
      });
    } finally {
      await db.timeEntries.deleteMany({ where: { id: { in: entries } } });
      await db.tasks.deleteMany({ where: { id: { in: ids } } });
    }
  });
  it('calculates effective completion, weekly investment, whole-task deviation and project task load', async () => {
    const response = await get('/dashboard');
    expect(response.statusCode, response.body).toBe(200);
    const data = dashboardResponseSchema.parse(response.json<unknown>());
    expect(data.completion).toEqual({ done: 1, effective: 4, cancelled: 1, rate: '0.2500' });
    expect(data.time.totalHours).toBe('12.00');
    expect(data.time.cancelledTaskHours).toBe('7.00');
    expect(data.time.cumulative.active.actualHours).toBe('8.00');
    expect(data.time.cumulative.active.deviationHours).toBe('-1.00');
    expect(data.time.cumulative.unestimated.actualHours).toBe('1.00');
    expect(data.time.cumulative.unestimated.deviationApplicable).toBe(false);
    expect(data.load.items.find((item) => item.userId === member)?.taskCount).toBe(2);
    expect(response.body).not.toContain('private record');
    expect(data.load.items.every((item) => !('actualHours' in item))).toBe(true);
  });
  it('returns all six deterministic risk types with precise independent totals and stable pages', async () => {
    const response = await get('/risks?limit=2');
    expect(response.statusCode, response.body).toBe(200);
    const data = riskResponseSchema.parse(response.json<unknown>());
    expect(data.total).toBe(8);
    expect(data.counts).toEqual({
      overdue: 3,
      blocked: 1,
      overload: 1,
      requirement_without_tasks: 1,
      project_due: 1,
      overtime: 1,
    });
    expect(data.items).toHaveLength(2);
    const page = await get('/risks?limit=100&cursor=' + data.pageInfo.nextCursor);
    expect(page.statusCode, page.body).toBe(200);
    const next = riskResponseSchema.parse(page.json<unknown>());
    expect(next.total).toBe(data.total);
    expect(
      new Set([...data.items, ...next.items].map((item) => item.type + item.subject.id)).size,
    ).toBe(data.total);
    expect((await get('/risks?type=overdue&cursor=' + data.pageInfo.nextCursor)).statusCode).toBe(
      400,
    );
    const overtime = riskResponseSchema.parse((await get('/risks?type=overtime')).json<unknown>());
    expect(overtime.items[0]?.actualHours).toBe('7.00');
    expect(overtime.items[0]?.deviationHours).toBe('5.00');
  });
  it('applies changed tenant thresholds immediately and excludes canceled task risks', async () => {
    await db.tenantSettings.update({
      where: { tenantId },
      data: {
        riskOverloadTaskCount: 20,
        riskOverloadHours: '100.00',
        riskOvertimeMultiplier: '4.00',
      },
    });
    try {
      const data = riskResponseSchema.parse((await get('/risks')).json<unknown>());
      expect(data.counts.overload).toBe(0);
      expect(data.counts.overtime).toBe(0);
      expect(data.items.every((item) => item.subject.id !== cancelled)).toBe(true);
    } finally {
      await db.tenantSettings.update({
        where: { tenantId },
        data: {
          riskOverloadTaskCount: 1,
          riskOverloadHours: '4.00',
          riskOvertimeMultiplier: '1.20',
        },
      });
    }
  });
  it('requires actual project access even for Owner and rejects tenant switching in an old token', async () => {
    expect((await get('/dashboard', nonmember)).statusCode).toBe(404);
    expect((await get('/risks', member, p2)).statusCode).toBe(404);
    expect((await get('/dashboard', member, p1, otherTenant)).statusCode).toBe(403);
    await db.projectMembers.update({
      where: { projectId_userId: { projectId: p1, userId: member } },
      data: { status: 'removed' },
    });
    expect((await get('/dashboard')).statusCode).toBe(404);
    await db.projectMembers.update({
      where: { projectId_userId: { projectId: p1, userId: member } },
      data: { status: 'active' },
    });
  });
  it('shows archived aggregates but no current risk and handles empty effective task populations', async () => {
    await db.projects.update({ where: { id: p1 }, data: { status: 'archived' } });
    try {
      const data = riskResponseSchema.parse((await get('/risks')).json<unknown>());
      expect(data.total).toBe(0);
      expect(data.items).toEqual([]);
      expect((await get('/dashboard')).statusCode).toBe(200);
    } finally {
      await db.projects.update({ where: { id: p1 }, data: { status: 'active' } });
    }
    await db.projectMembers.create({
      data: {
        id: newId(),
        tenantId,
        projectId: p2,
        userId: member,
        role: 'member',
        status: 'active',
        joinedAt: new Date(),
      },
    });
    const empty = dashboardResponseSchema.parse(
      (await get('/dashboard', member, p2)).json<unknown>(),
    );
    expect(empty.completion.rate).toBe('0.0000');
    expect(empty.completion.effective).toBe(0);
  });
  it('shares heavy-query admission and releases slots after failures', async () => {
    let release = () => {};
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    const held: Promise<PromiseSettledResult<void>[]>[] = [];
    let outcomes: PromiseSettledResult<void>[][];
    try {
      // Current policy allows three per tenant and six for this process.
      held.push(
        Promise.allSettled(Array.from({ length: 3 }, () => runHeavyQuery(tenantId, () => blocked))),
      );
      expect((await get('/risks')).statusCode).toBe(429);
      await expect(runHeavyQuery(tenantId, () => Promise.resolve())).rejects.toMatchObject({
        status: 429,
      });
      held.push(
        Promise.allSettled(
          Array.from({ length: 3 }, () => runHeavyQuery(otherTenant, () => blocked)),
        ),
      );
      await expect(runHeavyQuery(newId(), () => Promise.resolve())).rejects.toMatchObject({
        status: 429,
      });
    } finally {
      release();
      outcomes = await Promise.all(held);
    }
    expect(outcomes.flat()).toEqual(
      Array.from({ length: 6 }, () => ({ status: 'fulfilled', value: undefined })),
    );
    await expect(
      runHeavyQuery(tenantId, () => Promise.reject(new Error('deliberate failure'))),
    ).rejects.toThrow('deliberate failure');
    expect((await get('/risks')).statusCode).toBe(200);
  });
  it('maps real database execution-budget interruption without returning partial success', async () => {
    await expect(
      runHeavyQuery(tenantId, () =>
        db.$queryRaw(
          Prisma.sql`SELECT /*+ MAX_EXECUTION_TIME(1) */ SUM(a.x*b.x*c.x*d.x) FROM (SELECT 1 x UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9 UNION ALL SELECT 10) a CROSS JOIN (SELECT 1 x UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9 UNION ALL SELECT 10) b CROSS JOIN (SELECT 1 x UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9 UNION ALL SELECT 10) c CROSS JOIN (SELECT 1 x UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9 UNION ALL SELECT 10) d CROSS JOIN (SELECT 1 x UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9 UNION ALL SELECT 10) e`,
        ),
      ),
    ).rejects.toMatchObject({ response: { code: 'QUERY_TIMEOUT' }, status: 504 });
  });
});
