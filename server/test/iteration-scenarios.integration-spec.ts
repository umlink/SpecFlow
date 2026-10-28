import { beforeAll, beforeEach, afterAll, describe, it, expect, vi } from 'vitest';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { PrismaService } from '../src/infrastructure/database/prisma.service.js';
import { calendarDate, todayIn } from '../src/common/utils/calendar.js';
import { iterationResponseSchema } from '../src/modules/iterations/dto/iterations.dto.js';
import { taskResponse } from '../src/modules/tasks/dto/tasks.dto.js';
import * as dto from '../src/modules/iterations/dto/iteration-execution.dto.js';
let f: ScopedFixture;
beforeAll(async () => {
  f = await scopedFixture();
});
beforeEach(async () => {
  await f.db.iterations.updateMany({
    where: { tenantId: f.tenantId, status: 'active' },
    data: { status: 'completed', actualEndedAt: new Date() },
  });
});
afterAll(async () => {
  await f?.cleanup();
});
async function create() {
  const response = await f.request(f.leader, 'POST', '/iterations', {
    name: 'Scenario execution',
    plannedStartDate: '2026-01-01',
    plannedEndDate: '2026-01-02',
  });
  expect(response.statusCode, response.body).toBe(201);
  return iterationResponseSchema.parse(response.json<unknown>());
}
async function start(id: string, version = 0, action = 'start') {
  const response = await f.request(f.leader, 'POST', `/iterations/${id}/${action}`, { version });
  expect(response.statusCode, response.body).toBe(200);
  return iterationResponseSchema.parse(response.json<unknown>());
}
async function close(id: string) {
  const preview = await f.request(f.leader, 'GET', `/iterations/${id}/close-preview`);
  expect(preview.statusCode, preview.body).toBe(200);
  const data = dto.closePreview.parse(preview.json<unknown>());
  const response = await f.request(f.leader, 'POST', `/iterations/${id}/close`, {
    version: data.version,
    summaryHash: data.summaryHash,
    confirmCarryOver: true,
  });
  expect(response.statusCode, response.body).toBe(200);
  return dto.closeResponse.parse(response.json<unknown>());
}
async function snapshot(id: string, seq: number) {
  const response = await f.request(f.member, 'GET', `/iterations/${id}/closes/${seq}`);
  expect(response.statusCode, response.body).toBe(200);
  return dto.closeDetail.parse(response.json<unknown>()).snapshot;
}
describe('precise iteration state scenarios ST10 ST11 ST34', () => {
  it('ST10 logs time while completed before reopen, keeping the earlier close immutable', async () => {
    const iteration = await create();
    await start(iteration.id);
    const response = await f.request(f.member, 'POST', '/tasks', {
      title: 'Historical time',
      iterationId: iteration.id,
    });
    expect(response.statusCode, response.body).toBe(201);
    const task = taskResponse.parse(response.json<unknown>());
    expect(
      (
        await f.request(f.member, 'POST', `/tasks/${task.id}/transition`, {
          version: task.version,
          to: 'done',
        })
      ).statusCode,
    ).toBe(200);
    const first = await close(iteration.id),
      frozen = await snapshot(iteration.id, 1);
    expect(frozen.summary.actualHours).toBe('0.00');
    const settings = await f.db.tenantSettings.findUniqueOrThrow({
      where: { tenantId: f.tenantId },
    });
    const workDate = todayIn(settings.timezone);
    const logged = await f.request(f.member, 'POST', '/time-entries', {
      taskId: task.id,
      workDate,
      hours: '2',
    });
    expect(logged.statusCode, logged.body).toBe(201);
    expect(await snapshot(iteration.id, 1)).toEqual(frozen);
    await start(iteration.id, first.version, 'reopen');
    await close(iteration.id);
    const second = await snapshot(iteration.id, 2);
    expect(second.summary.actualHours).toBe('2.00');
    expect(second.summary.nonExclusive).toBe(true);
    expect(second.summary.dateRange).toEqual({ startDate: workDate, endDate: workDate });
    expect(await snapshot(iteration.id, 1)).toEqual(frozen);
    expect(
      (
        await f.db.timeEntries.aggregate({
          where: { tenantId: f.tenantId, taskId: task.id },
          _sum: { hours: true },
        })
      )._sum.hours?.toFixed(2),
    ).toBe('2.00');
  });
  it('ST11 uses actual cross-timezone coverage after a late start and keeps the ideal line zero', async () => {
    const timezone = 'Pacific/Kiritimati';
    await f.db.tenantSettings.update({ where: { tenantId: f.tenantId }, data: { timezone } });
    const row = await create();
    await start(row.id);
    // The controlled execution starts at 23:59 local time on the previous date.
    const endDate = todayIn(timezone),
      previous = new Date(calendarDate(endDate).getTime() - 86400000),
      startDate = previous.toISOString().slice(0, 10);
    const startedAt = new Date(previous.getTime() + 9 * 3600000 + 59 * 60000);
    await f.db.iterations.update({ where: { id: row.id }, data: { actualStartedAt: startedAt } });
    const created = await f.request(f.member, 'POST', '/tasks', {
      title: 'Overdue actual facts',
      iterationId: row.id,
    });
    expect(created.statusCode, created.body).toBe(201);
    const task = taskResponse.parse(created.json<unknown>());
    for (const [workDate, hours] of [
      [startDate, '1.5'],
      [endDate, '1'],
    ]) {
      const response = await f.request(f.member, 'POST', '/time-entries', {
        taskId: task.id,
        workDate,
        hours,
      });
      expect(response.statusCode, response.body).toBe(201);
    }
    const preview = await f.request(f.leader, 'GET', `/iterations/${row.id}/close-preview`);
    expect(preview.statusCode, preview.body).toBe(200);
    const summary = dto.closePreview.parse(preview.json<unknown>()).summary;
    expect(summary.dateRange).toEqual({ startDate, endDate });
    expect(summary.actualHours).toBe('2.50');
    expect(summary.timezone).toBe(timezone);
    expect(summary.nonExclusive).toBe(true);
    const curve = await f.request(f.member, 'GET', `/iterations/${row.id}/burndown`);
    expect(curve.statusCode, curve.body).toBe(200);
    const data = dto.burndownResponse.parse(curve.json<unknown>());
    expect(data.plannedOverdue).toBe(true);
    expect(data.historyInsufficient).toBe(false);
    expect(data.points.map((point) => point.date)).toEqual([startDate, endDate]);
    expect(data.points.at(-1)?.remaining).toBe(1);
    expect(data.idealPoints).toEqual([{ date: startDate, remaining: 0 }]);
  });
  it('ST34 rechecks current active state after both real transactions observed an older RR view', async () => {
    const a = await create(),
      b = await create();
    const db = f.app.get(PrismaService),
      transaction = db.$transaction.bind(db);
    let entered = 0,
      release: () => void = () => {};
    const bothRead = new Promise<void>((resolve) => {
      release = resolve;
    });
    const seen: number[] = [];
    // Inject an earlier ordinary read into the real service transaction. Business
    // callbacks, scope locks, active locking read and commits are unchanged.
    const spy = vi.spyOn(db, '$transaction').mockImplementation(async (action, options) =>
      transaction(
        async (tx) => {
          seen.push(
            await tx.iterations.count({
              where: { tenantId: f.tenantId, projectId: f.projectId, status: 'active' },
            }),
          );
          entered++;
          if (entered === 2) release();
          await bothRead;
          return action(tx);
        },
        { ...options, timeout: 10000, isolationLevel: 'RepeatableRead' },
      ),
    );
    try {
      const results = await Promise.all([
        f.request(f.leader, 'POST', `/iterations/${a.id}/start`, { version: 0 }),
        f.request(f.leader, 'POST', `/iterations/${b.id}/start`, { version: 0 }),
      ]);
      expect(seen).toEqual([0, 0]);
      expect(results.map((result) => result.statusCode).sort()).toEqual([200, 409]);
      expect(
        await f.db.iterations.count({
          where: { tenantId: f.tenantId, projectId: f.projectId, status: 'active' },
        }),
      ).toBe(1);
    } finally {
      release();
      spy.mockRestore();
    }
  });
});
