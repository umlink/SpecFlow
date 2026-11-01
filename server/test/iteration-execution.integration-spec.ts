import { fixtureCode } from './support/business-code.js';
import { errorCodeNumbers } from '../src/common/errors/error-code-numbers.js';
import { beforeAll, beforeEach, afterAll, describe, it, expect } from 'vitest';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { newId } from '../src/common/utils/id.js';
import { todayIn, calendarDate } from '../src/common/utils/calendar.js';
import { iterationResponseSchema } from '../src/modules/iterations/dto/iterations.dto.js';
import * as dto from '../src/modules/iterations/dto/iteration-execution.dto.js';
import { taskResponse } from '../src/modules/tasks/dto/tasks.dto.js';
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
async function iteration() {
  const r = await f.request(f.leader, 'POST', '/iterations', {
    name: 'Execution',
    plannedStartDate: '2026-01-01',
    plannedEndDate: '2026-01-30',
  });
  expect(r.statusCode, r.body).toBe(200);
  return iterationResponseSchema.parse(r.json<unknown>());
}
async function start(id: string) {
  const r = await f.request(f.leader, 'POST', `/iterations/${id}/start`, { version: 0 });
  expect(r.statusCode, r.body).toBe(200);
  return iterationResponseSchema.parse(r.json<unknown>());
}
async function preview(id: string) {
  const r = await f.request(f.leader, 'GET', `/iterations/${id}/close-preview`);
  expect(r.statusCode, r.body).toBe(200);
  return dto.closePreview.parse(r.json<unknown>());
}
async function close(id: string) {
  const p = await preview(id),
    r = await f.request(f.leader, 'POST', `/iterations/${id}/close`, {
      version: p.version,
      summaryHash: p.summaryHash,
      confirmCarryOver: true,
    });
  expect(r.statusCode, r.body).toBe(200);
  return dto.closeResponse.parse(r.json<unknown>());
}
async function detail(id: string, seq: number) {
  const r = await f.request(f.member, 'GET', `/iterations/${id}/closes/${seq}`);
  expect(r.statusCode, r.body).toBe(200);
  return dto.closeDetail.parse(r.json<unknown>());
}
describe('iteration execution, snapshots and burndown', () => {
  it('enforces management and one active iteration under concurrent starts', async () => {
    const a = await iteration(),
      b = await iteration();
    expect(
      (await f.request(f.member, 'POST', `/iterations/${a.id}/start`, { version: 0 })).statusCode,
    ).toBe(403);
    const r = await Promise.all([
      f.request(f.leader, 'POST', `/iterations/${a.id}/start`, { version: 0 }),
      f.request(f.leader, 'POST', `/iterations/${b.id}/start`, { version: 0 }),
    ]);
    expect(r.map((x) => x.statusCode).sort()).toEqual([200, 409]);
    expect(
      await f.db.iterations.count({
        where: { tenantId: f.tenantId, projectId: f.projectId, status: 'active' },
      }),
    ).toBe(1);
    expect(
      (
        await f.request(f.leader, 'POST', `/iterations/${b.id}/close`, {
          version: 0,
          summaryHash: '0'.repeat(64),
          confirmCarryOver: true,
        })
      ).statusCode,
    ).toBe(409);
  });
  it('detects preview context changes and atomically snapshots mixed states before carry-over', async () => {
    const row = await iteration();
    await start(row.id);
    const reqs = ['draft', 'done', 'cancelled'].map((status) => ({
      id: newId(),
      code: fixtureCode('R'),
      tenantId: f.tenantId,
      projectId: f.projectId,
      iterationId: row.id,
      title: status,
      priority: 'P2',
      status,
      createdBy: f.member.userId,
    }));
    await f.db.requirements.createMany({ data: reqs });
    const states = ['todo', 'in_progress', 'blocked', 'done', 'cancelled', 'todo'];
    const tasks = states.map((status, i) => ({
      id: newId(),
      code: fixtureCode('T'),
      tenantId: f.tenantId,
      projectId: f.projectId,
      iterationId: row.id,
      requirementId: i < 3 ? (reqs[i]?.id ?? null) : null,
      title: status,
      priority: 'P2',
      status,
      estimateHours: i < 2 ? '9999.99' : null,
      createdBy: f.member.userId,
    }));
    await f.db.tasks.createMany({ data: tasks });
    const p = await preview(row.id);
    expect(p.summary.remainingCount).toBe(4);
    expect(p.summary.remainingRequirementCount).toBe(1);
    expect(p.summary.estimateHours).toBe('19999.98');
    const first = tasks[0];
    if (!first) throw new Error('fixture');
    await f.db.tasks.update({
      where: { id: first.id },
      data: { title: 'Changed', version: { increment: 1 } },
    });
    const stale = await f.request(f.leader, 'POST', `/iterations/${row.id}/close`, {
      version: p.version,
      summaryHash: p.summaryHash,
      confirmCarryOver: true,
    });
    expect(stale.statusCode, stale.body).toBe(409);
    expect(stale.json<{ code: number }>().code).toBe(errorCodeNumbers.CONTEXT_CHANGED);
    expect(await f.db.iterationCloseSnapshots.count({ where: { iterationId: row.id } })).toBe(0);
    await close(row.id);
    const snapshot = await detail(row.id, 1);
    expect(snapshot.snapshot.tasks).toHaveLength(6);
    const frozen = await f.request(f.member, 'GET', `/iterations/${row.id}`);
    expect(frozen.statusCode, frozen.body).toBe(200);
    const frozenDetail = iterationResponseSchema.parse(frozen.json<unknown>());
    expect(frozenDetail.taskCount).toBe(6);
    expect(frozenDetail.requirementCount).toBe(3);
    expect(frozenDetail.currentExecution?.closeSeq).toBe(1);
    expect(frozenDetail.summary?.estimateHours).toBe('19999.98');

    expect(snapshot.snapshot.requirements).toHaveLength(3);
    expect(snapshot.snapshot.summary.estimateHours).toBe('19999.98');
    expect(snapshot.snapshot.burndown.historyInsufficient).toBe(true);
    const savedTasks = await f.db.tasks.findMany({
      where: { tenantId: f.tenantId, iterationId: row.id },
    });
    expect(savedTasks.map((t) => t.status).sort()).toEqual(['cancelled', 'done']);
    expect(
      await f.db.tasks.count({
        where: { tenantId: f.tenantId, id: { in: tasks.map((t) => t.id) }, hasCloseSnapshot: true },
      }),
    ).toBe(6);
    for (const t of tasks) {
      const saved = await f.db.tasks.findUniqueOrThrow({ where: { id: t.id } });
      expect(saved.status).toBe(t.status);
      expect(saved.iterationId).toBe(['done', 'cancelled'].includes(t.status) ? row.id : null);
    }
    for (const req of reqs) {
      const saved = await f.db.requirements.findUniqueOrThrow({ where: { id: req.id } });
      expect(saved.hasCloseSnapshot).toBe(true);
      expect(saved.iterationId).toBe(req.status === 'draft' ? null : row.id);
    }
  });
  it('freezes same-day 4h/6h closes without adding snapshots or pulling carried tasks on reopen', async () => {
    const row = await iteration();
    await start(row.id);
    const created = await f.request(f.member, 'POST', '/tasks', {
      title: 'Measured',
      iterationId: row.id,
      estimateHours: '5',
    });
    expect(created.statusCode, created.body).toBe(200);
    const task = taskResponse.parse(created.json<unknown>());
    const settings = await f.db.tenantSettings.findUniqueOrThrow({
        where: { tenantId: f.tenantId },
      }),
      workDate = todayIn(settings.timezone);
    const time = await f.request(f.member, 'POST', '/time-entries', {
      taskId: task.id,
      workDate,
      hours: '4',
    });
    expect(time.statusCode, time.body).toBe(200);
    await f.request(f.member, 'POST', `/tasks/${task.id}/transition`, { version: 0, to: 'done' });
    const first = await close(row.id);
    const old = await detail(row.id, 1);
    expect(old.snapshot.summary.actualHours).toBe('4.00');
    expect(old.snapshot.summary.nonExclusive).toBe(true);
    const reopened = await f.request(f.leader, 'POST', `/iterations/${row.id}/reopen`, {
      version: first.version,
    });
    expect(reopened.statusCode, reopened.body).toBe(200);
    const iterationState = iterationResponseSchema.parse(reopened.json<unknown>());
    const saved = await f.db.tasks.findUniqueOrThrow({ where: { id: task.id } });
    expect(
      (
        await f.request(f.member, 'POST', `/tasks/${task.id}/reopen`, {
          version: saved.version,
          confirm: true,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await f.request(f.member, 'POST', '/time-entries', {
          taskId: task.id,
          workDate,
          hours: '2',
        })
      ).statusCode,
    ).toBe(200);
    const taskNow = await f.db.tasks.findUniqueOrThrow({ where: { id: task.id } });
    await f.request(f.member, 'POST', `/tasks/${task.id}/transition`, {
      version: taskNow.version,
      to: 'done',
    });
    const second = await close(row.id);
    expect(second.version).toBe(iterationState.version + 1);
    expect((await detail(row.id, 2)).snapshot.summary.actualHours).toBe('6.00');
    expect((await detail(row.id, 1)).snapshot).toEqual(old.snapshot);
    const totals = await f.db.timeEntries.aggregate({
      where: { tenantId: f.tenantId, taskId: task.id, workDate: calendarDate(workDate) },
      _sum: { hours: true },
    });
    expect(totals._sum.hours?.toFixed(2)).toBe('6.00');
  });
  it('reconstructs task-count burndown from state/scope events, preserves deleted task history and future boundary', async () => {
    const row = await iteration();
    const created = await f.request(f.member, 'POST', '/tasks', {
      title: 'Before start',
      iterationId: row.id,
    });
    const t = taskResponse.parse(created.json<unknown>());
    await start(row.id);
    let response = await f.request(f.member, 'GET', `/iterations/${row.id}/burndown`);
    expect(response.statusCode, response.body).toBe(200);
    let data = dto.burndownResponse.parse(response.json<unknown>());
    expect(data.historyInsufficient).toBe(false);
    expect(data.points.at(-1)?.remaining).toBe(1);
    expect(data.plannedOverdue).toBe(true);
    expect(data.idealPoints[0]?.remaining).toBe(0);
    expect(
      (await f.request(f.member, 'PATCH', '/tasks/' + t.id, { version: 0, iterationId: null }))
        .statusCode,
    ).toBe(200);
    response = await f.request(f.member, 'GET', `/iterations/${row.id}/burndown`);
    data = dto.burndownResponse.parse(response.json<unknown>());
    expect(data.points.at(-1)?.remaining).toBe(0);
    expect((await f.request(f.member, 'DELETE', `/tasks/${t.id}?version=1`)).statusCode).toBe(204);
    response = await f.request(f.member, 'GET', `/iterations/${row.id}/burndown`);
    expect(dto.burndownResponse.parse(response.json<unknown>()).points.at(-1)?.remaining).toBe(0);
    const now = todayIn(
      (await f.db.tenantSettings.findUniqueOrThrow({ where: { tenantId: f.tenantId } })).timezone,
    );
    expect(data.points.every((point) => point.date <= now)).toBe(true);
  });
  it('forbids deleting snapshot work items, keeps completed stats/curve immutable after edits and detects other active reopen', async () => {
    const row = await iteration();
    await start(row.id);
    const created = await f.request(f.member, 'POST', '/tasks', {
      title: 'Remaining',
      iterationId: row.id,
    });
    const t = taskResponse.parse(created.json<unknown>());
    const closed = await close(row.id),
      snapshot = await detail(row.id, 1);
    const saved = await f.db.tasks.findUniqueOrThrow({ where: { id: t.id } });
    expect(
      (await f.request(f.member, 'DELETE', `/tasks/${t.id}?version=${saved.version}`)).statusCode,
    ).toBe(409);
    await f.request(f.member, 'PATCH', '/tasks/' + t.id, {
      version: saved.version,
      title: 'Later',
    });
    expect((await detail(row.id, 1)).snapshot).toEqual(snapshot.snapshot);
    const other = await iteration();
    await start(other.id);
    expect(
      (
        await f.request(f.leader, 'POST', `/iterations/${row.id}/reopen`, {
          version: closed.version,
        })
      ).statusCode,
    ).toBe(409);
  });
  it('rejects unbounded ideal dates before generating daily arrays or SQL parameters', async () => {
    const row = await iteration();
    await start(row.id);
    await f.db.iterations.update({
      where: { id: row.id },
      data: { plannedEndDate: new Date('9999-12-31') },
    });
    const response = await f.request(f.member, 'GET', `/iterations/${row.id}/burndown`);
    expect(response.statusCode, response.body).toBe(400);
    expect(response.json<{ code: number }>().code).toBe(errorCodeNumbers.FIELD_VALIDATION);
    expect(await f.db.iterationCloseSnapshots.count({ where: { iterationId: row.id } })).toBe(0);
  });
  it('reconstructs multi-day scope/status interleavings and legacy date buckets without clamping', async () => {
    const row = await iteration();
    await f.db.iterations.update({
      where: { id: row.id },
      data: {
        status: 'active',
        actualStartedAt: new Date('2026-10-20T00:00:00Z'),
        plannedEndDate: new Date('2026-10-30'),
      },
    });
    const id = newId(),
      legacyId = newId();
    await f.db.tasks.createMany({
      data: [id, legacyId].map((id) => ({
        code: fixtureCode('T'),
        id,
        tenantId: f.tenantId,
        projectId: f.projectId,
        iterationId: row.id,
        title: 'Timeline',
        status: id === legacyId ? 'done' : 'todo',
        priority: 'P2',
        createdBy: f.member.userId,
      })),
    });
    const transitions = [
      ['2026-10-20', null, 'todo'],
      ['2026-10-21', 'todo', 'done'],
      ['2026-10-22', 'done', 'todo'],
      ['2026-10-25', 'todo', 'cancelled'],
      ['2026-10-26', 'cancelled', 'todo'],
    ];
    for (const [version, event] of transitions.entries()) {
      const [date, fromStatus, toStatus] = event;
      if (!date || !toStatus) throw new Error('Fixture');
      await f.db.taskStatusHistory.create({
        data: {
          id: newId(),
          tenantId: f.tenantId,
          projectId: f.projectId,
          taskId: id,
          taskVersion: version,
          fromStatus: fromStatus ?? null,
          toStatus,
          actorId: f.member.userId,
          createdAt: new Date(date + 'T01:00:00Z'),
          metadata: { effectiveDate: date },
        },
      });
    }
    for (const [date, eventType] of [
      ['2026-10-20', 'added'],
      ['2026-10-23', 'removed'],
      ['2026-10-24', 'added'],
    ]) {
      if (!date || !eventType) throw new Error('Fixture');
      await f.db.iterationScopeEvents.create({
        data: {
          id: newId(),
          tenantId: f.tenantId,
          iterationId: row.id,
          objectType: 'task',
          taskId: id,
          eventType,
          effectiveDate: calendarDate(date),
          actorId: f.member.userId,
          createdAt: new Date(date + 'T02:00:00Z'),
          metadata: {},
        },
      });
    }
    for (const [version, date, toStatus] of [
      [0, '2026-10-20', 'todo'],
      [1, '2026-10-21', 'done'],
    ] as const) {
      await f.db.taskStatusHistory.create({
        data: {
          id: newId(),
          tenantId: f.tenantId,
          projectId: f.projectId,
          taskId: legacyId,
          taskVersion: version,
          fromStatus: version ? 'todo' : null,
          toStatus,
          actorId: f.member.userId,
          createdAt: new Date(date + 'T01:00:00Z'),
          metadata: {},
        },
      });
    }
    await f.db.iterationScopeEvents.create({
      data: {
        id: newId(),
        tenantId: f.tenantId,
        iterationId: row.id,
        objectType: 'task',
        taskId: legacyId,
        eventType: 'added',
        effectiveDate: calendarDate('2026-10-20'),
        actorId: f.member.userId,
        createdAt: new Date('2026-10-20T02:00:00Z'),
        metadata: {},
      },
    });
    const response = await f.request(f.member, 'GET', `/iterations/${row.id}/burndown`);
    expect(response.statusCode, response.body).toBe(200);
    const data = dto.burndownResponse.parse(response.json<unknown>());
    expect(data.historyInsufficient).toBe(false);
    const actual = new Map(data.points.map((point) => [point.date, point.remaining]));
    for (const [date, value] of [
      ['2026-10-20', 2],
      ['2026-10-21', 0],
      ['2026-10-22', 1],
      ['2026-10-23', 0],
      ['2026-10-24', 1],
      ['2026-10-25', 0],
      ['2026-10-26', 1],
    ] as const)
      expect(actual.get(date)).toBe(value);
  });
});
