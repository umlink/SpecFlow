import { beforeAll, afterAll, it, expect } from 'vitest';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { calendarDate, todayIn } from '../src/common/utils/calendar.js';
import { iterationResponseSchema } from '../src/modules/iterations/dto/iterations.dto.js';
import { taskResponse } from '../src/modules/tasks/dto/tasks.dto.js';
import * as dto from '../src/modules/iterations/dto/iteration-execution.dto.js';
let f: ScopedFixture;
beforeAll(async () => {
  f = await scopedFixture();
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
  expect(response.statusCode, response.body).toBe(200);
  return iterationResponseSchema.parse(response.json<unknown>());
}
it('ST11 uses actual cross-timezone coverage after a late start and keeps the ideal line zero', async () => {
  const timezone = 'Pacific/Kiritimati';
  await f.db.tenantSettings.update({ where: { tenantId: f.tenantId }, data: { timezone } });
  const row = await create();
  expect(
    (
      await f.request(f.leader, 'POST', `/iterations/${row.id}/transition`, {
        version: 0,
        to: 'in_development',
      })
    ).statusCode,
  ).toBe(200);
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
  expect(created.statusCode, created.body).toBe(200);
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
    expect(response.statusCode, response.body).toBe(200);
  }
  const preview = await f.request(f.leader, 'GET', `/iterations/${row.id}`);
  expect(preview.statusCode, preview.body).toBe(200);
  const summary = iterationResponseSchema.parse(preview.json<unknown>()).summary;
  if (!summary || summary.actualHours === null)
    throw new Error('Expected measured iteration summary');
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
