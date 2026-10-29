import { fixtureCode } from './support/business-code.js';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { newId } from '../src/common/utils/id.js';
import { requirementResponse } from '../src/modules/requirements/dto/requirements.dto.js';
import { taskResponse } from '../src/modules/tasks/dto/tasks.dto.js';
let f: ScopedFixture;
beforeAll(async () => {
  f = await scopedFixture();
});
afterAll(async () => {
  await f?.cleanup();
});
async function iteration(status = 'planned') {
  const id = newId();
  await f.db.iterations.create({
    data: {
      code: fixtureCode('I'),
      id,
      tenantId: f.tenantId,
      projectId: f.projectId,
      name: 'Plan',
      status,
      plannedStartDate: new Date('2026-10-01'),
      plannedEndDate: new Date('2026-10-28'),
      createdBy: f.leader.userId,
    },
  });
  return id;
}
async function requirement(extra: object = {}) {
  const r = await f.request(f.member, 'POST', '/requirements', { title: 'Requirement', ...extra });
  expect(r.statusCode, r.body).toBe(201);
  return requirementResponse.parse(r.json<unknown>());
}
async function task(extra: object = {}) {
  const r = await f.request(f.member, 'POST', '/tasks', { title: 'Task', ...extra });
  expect(r.statusCode, r.body).toBe(201);
  return taskResponse.parse(r.json<unknown>());
}
describe('explicit requirement/task state and atomic alignment', () => {
  it('requires completion confirmation and planning, never creates fake same-state history', async () => {
    const row = await requirement();
    expect(
      (
        await f.request(f.member, 'POST', `/requirements/${row.id}/transition`, {
          version: 0,
          to: 'in_progress',
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await f.request(f.member, 'POST', `/requirements/${row.id}/transition`, {
          version: 0,
          to: 'done',
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await f.request(f.member, 'POST', `/requirements/${row.id}/transition`, {
          version: 0,
          to: 'draft',
        })
      ).statusCode,
    ).toBe(200);
    expect(await f.db.requirementStatusHistory.count({ where: { requirementId: row.id } })).toBe(1);
    const done = await f.request(f.member, 'POST', `/requirements/${row.id}/transition`, {
      version: 0,
      to: 'done',
      confirmCompletion: true,
    });
    expect(done.statusCode, done.body).toBe(200);
    expect(
      (
        await f.request(f.member, 'POST', `/requirements/${row.id}/transition`, {
          version: 1,
          to: 'confirmed',
        })
      ).statusCode,
    ).toBe(409);
  });
  it('moves all unfinished tasks together, keeps terminal tasks and writes valid UUIDv7 events', async () => {
    const a = await iteration(),
      b = await iteration(),
      row = await requirement({ iterationId: a });
    const todo = await task({ requirementId: row.id }),
      done = await task({ requirementId: row.id }),
      cancelled = await task({ requirementId: row.id });
    await f.db.tasks.update({ where: { id: done.id }, data: { status: 'done' } });
    await f.db.tasks.update({ where: { id: cancelled.id }, data: { status: 'cancelled' } });
    const moved = await f.request(f.member, 'POST', `/requirements/${row.id}/move-iteration`, {
      version: 0,
      iterationId: b,
    });
    expect(moved.statusCode, moved.body).toBe(200);
    expect((await f.db.tasks.findUniqueOrThrow({ where: { id: todo.id } })).iterationId).toBe(b);
    for (const id of [done.id, cancelled.id])
      expect((await f.db.tasks.findUniqueOrThrow({ where: { id } })).iterationId).toBe(a);
    const events = await f.db.iterationScopeEvents.findMany({ where: { taskId: todo.id } });
    expect(events).toHaveLength(3);
    for (const event of events)
      expect(event.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
  });
  it('reopens closed requirement by clearing scope and aligning only unfinished tasks without changing states', async () => {
    const iid = await iteration(),
      row = await requirement({ iterationId: iid }),
      todo = await task({ requirementId: row.id }),
      done = await task({ requirementId: row.id });
    await f.db.tasks.update({ where: { id: done.id }, data: { status: 'done' } });
    await f.db.requirements.update({
      where: { id: row.id },
      data: { status: 'done', hasCloseSnapshot: true },
    });
    await f.db.iterations.update({ where: { id: iid }, data: { status: 'completed' } });
    expect(
      (
        await f.request(f.member, 'POST', `/requirements/${row.id}/reopen`, {
          version: 0,
          target: 'in_progress',
        })
      ).statusCode,
    ).toBe(400);
    const r = await f.request(f.member, 'POST', `/requirements/${row.id}/reopen`, {
      version: 0,
      target: 'confirmed',
    });
    expect(r.statusCode, r.body).toBe(200);
    const reopened = requirementResponse.parse(r.json<unknown>());
    expect(reopened.iterationId).toBeNull();
    expect(reopened.hasCloseSnapshot).toBe(true);
    expect((await f.db.tasks.findUniqueOrThrow({ where: { id: todo.id } })).iterationId).toBeNull();
    expect((await f.db.tasks.findUniqueOrThrow({ where: { id: todo.id } })).status).toBe('todo');
    expect((await f.db.tasks.findUniqueOrThrow({ where: { id: done.id } })).iterationId).toBe(iid);
  });
  it('refuses task reopen from closed requirement, then follows the current reopened requirement', async () => {
    const a = await iteration(),
      b = await iteration(),
      row = await requirement({ iterationId: a }),
      t = await task({ requirementId: row.id });
    await f.db.tasks.update({ where: { id: t.id }, data: { status: 'done' } });
    await f.db.requirements.update({ where: { id: row.id }, data: { status: 'done' } });
    await f.db.iterations.update({ where: { id: a }, data: { status: 'completed' } });
    expect(
      (await f.request(f.member, 'POST', `/tasks/${t.id}/reopen`, { version: 0, confirm: true }))
        .statusCode,
    ).toBe(409);
    await f.request(f.member, 'POST', `/requirements/${row.id}/reopen`, {
      version: 0,
      target: 'draft',
    });
    await f.request(f.member, 'POST', `/requirements/${row.id}/move-iteration`, {
      version: 1,
      iterationId: b,
    });
    const response = await f.request(f.member, 'POST', `/tasks/${t.id}/reopen`, {
      version: 0,
      confirm: true,
    });
    expect(response.statusCode, response.body).toBe(200);
    const result = taskResponse.parse(response.json<unknown>());
    expect(result.status).toBe('todo');
    expect(result.iterationId).toBe(b);
  });
  it('preserves carry-over exception even if old iteration is open, permits confirmed cancellation', async () => {
    const iid = await iteration('active'),
      row = await requirement({ iterationId: iid }),
      t = await task({ requirementId: row.id });
    await f.db.requirements.update({ where: { id: row.id }, data: { status: 'done' } });
    await f.db.tasks.update({ where: { id: t.id }, data: { iterationId: null } });
    for (const to of ['in_progress', 'done'])
      expect(
        (await f.request(f.member, 'POST', `/tasks/${t.id}/transition`, { version: 0, to }))
          .statusCode,
      ).toBe(409);
    const cancelled = await f.request(f.member, 'POST', `/tasks/${t.id}/cancel`, {
      version: 0,
      confirm: true,
    });
    expect(cancelled.statusCode, cancelled.body).toBe(200);
    expect(taskResponse.parse(cancelled.json<unknown>()).status).toBe('cancelled');
  });
  it('validates blocked reason and same-key replay cannot undo later transitions or duplicate events', async () => {
    const row = await task({ assigneeId: f.leader.userId });
    expect(
      (
        await f.request(f.member, 'POST', `/tasks/${row.id}/transition`, {
          version: 0,
          to: 'blocked',
        })
      ).statusCode,
    ).toBe(400);
    const key = newId(),
      body = { version: 0, to: 'blocked', blockedReason: 'Waiting on API' };
    const first = await f.request(f.member, 'POST', `/tasks/${row.id}/transition`, body, key);
    expect(first.statusCode, first.body).toBe(200);
    expect(
      (await f.request(f.member, 'POST', `/tasks/${row.id}/transition`, { version: 1, to: 'done' }))
        .statusCode,
    ).toBe(200);
    const replay = await f.request(f.member, 'POST', `/tasks/${row.id}/transition`, body, key);
    expect(replay.statusCode, replay.body).toBe(200);
    expect(await f.db.taskStatusHistory.count({ where: { taskId: row.id } })).toBe(3);
    expect((await f.db.tasks.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('done');
    expect(
      (await f.request(f.member, 'POST', `/tasks/${row.id}/cancel`, { version: 2, confirm: true }))
        .statusCode,
    ).toBe(409);
  });
  it('same-version competing commands have one winner and rollback loser histories/notifications', async () => {
    const row = await task();
    const rs = await Promise.all([
      f.request(f.member, 'POST', `/tasks/${row.id}/transition`, { version: 0, to: 'in_progress' }),
      f.request(f.member, 'POST', `/tasks/${row.id}/transition`, { version: 0, to: 'done' }),
    ]);
    expect(rs.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(await f.db.taskStatusHistory.count({ where: { taskId: row.id } })).toBe(2);
  });
  it('serializes requirement movement against creation so no unfinished task splits iterations', async () => {
    const a = await iteration(),
      b = await iteration(),
      row = await requirement({ iterationId: a });
    const rs = await Promise.all([
      f.request(f.member, 'POST', `/requirements/${row.id}/move-iteration`, {
        version: 0,
        iterationId: b,
      }),
      f.request(f.member, 'POST', '/tasks', { title: 'Racing create', requirementId: row.id }),
    ]);
    expect(rs.map((r) => r.statusCode).sort()).toEqual([200, 201]);
    const tasks = await f.db.tasks.findMany({ where: { requirementId: row.id } });
    expect(tasks.every((t) => t.iterationId === b)).toBe(true);
  });
  it('deletes only authorized unsnapshotted objects, preserves time and unlinks surviving tasks', async () => {
    const row = await requirement(),
      t = await task({ requirementId: row.id });
    const comment = await f.request(f.leader, 'POST', '/comments', {
      documentType: 'requirement',
      documentId: row.id,
      bodyMd: 'Parent deletion',
    });
    expect(comment.statusCode, comment.body).toBe(201);
    const deleted = await f.request(f.member, 'DELETE', `/requirements/${row.id}?version=0`);
    expect(deleted.statusCode, deleted.body).toBe(204);
    const saved = await f.db.tasks.findUniqueOrThrow({ where: { id: t.id } });
    expect(saved.requirementId).toBeNull();
    expect(saved.version).toBe(1);
    expect(
      await f.db.comments.count({
        where: { tenantId: f.tenantId, documentId: row.id, deletedAt: null },
      }),
    ).toBe(0);
    const date = new Date().toISOString().slice(0, 10);
    const time = await f.request(f.member, 'POST', '/time-entries', {
      taskId: t.id,
      workDate: date,
      hours: '0.5',
    });
    expect(time.statusCode, time.body).toBe(201);
    expect((await f.request(f.member, 'DELETE', `/tasks/${t.id}?version=1`)).statusCode).toBe(409);
    const other = await f.request(f.leader, 'POST', '/tasks', { title: 'Leader created' });
    const otherTask = taskResponse.parse(other.json<unknown>());
    expect(
      (await f.request(f.member, 'DELETE', `/tasks/${otherTask.id}?version=0`)).statusCode,
    ).toBe(403);
    expect(
      (await f.request(f.leader, 'DELETE', `/tasks/${otherTask.id}?version=0`)).statusCode,
    ).toBe(204);
  });
  it('task deletion and time creation cannot both commit an orphaned entry', async () => {
    const t = await task();
    const date = new Date().toISOString().slice(0, 10);
    const results = await Promise.all([
      f.request(f.member, 'DELETE', `/tasks/${t.id}?version=0`),
      f.request(f.member, 'POST', '/time-entries', { taskId: t.id, workDate: date, hours: '0.5' }),
    ]);
    const codes = results.map((result) => result.statusCode);
    expect((codes[0] === 204 && codes[1] === 404) || (codes[0] === 409 && codes[1] === 201)).toBe(
      true,
    );
    const exists = await f.db.tasks.count({ where: { id: t.id } }),
      entries = await f.db.timeEntries.count({ where: { taskId: t.id } });
    expect(!entries || exists === 1).toBe(true);
  });
});
