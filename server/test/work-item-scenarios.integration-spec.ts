import { requirementCommandResult } from '../src/modules/work-items/dto/work-item-commands.dto.js';
import { errorCodeNumbers } from '../src/common/errors/error-code-numbers.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { todayIn } from '../src/common/utils/calendar.js';
import { iterationResponseSchema } from '../src/modules/iterations/dto/iterations.dto.js';
import {
  closeDetail,
  closePreview,
  closeResponse,
} from '../src/modules/iterations/dto/iteration-execution.dto.js';
import { taskResponse, taskWriteResult } from '../src/modules/tasks/dto/tasks.dto.js';
import { requirementResponse } from '../src/modules/requirements/dto/requirements.dto.js';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
let f: ScopedFixture;
beforeAll(async () => {
  f = await scopedFixture();
});
beforeEach(async () => {
  // Isolate active-iteration eligibility between this file's scenarios only.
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
    name: 'Scenario',
    plannedStartDate: '2026-01-01',
    plannedEndDate: '2026-12-31',
  });
  expect(r.statusCode, r.body).toBe(200);
  return iterationResponseSchema.parse(r.json<unknown>());
}
async function start(id: string) {
  const row = await f.db.iterations.findUniqueOrThrow({ where: { id } });
  const r = await f.request(f.leader, 'POST', `/iterations/${id}/start`, { version: row.version });
  expect(r.statusCode, r.body).toBe(200);
  return iterationResponseSchema.parse(r.json<unknown>());
}
async function close(id: string) {
  const p = await f.request(f.leader, 'GET', `/iterations/${id}/close-preview`);
  expect(p.statusCode, p.body).toBe(200);
  const preview = closePreview.parse(p.json<unknown>());
  const r = await f.request(f.leader, 'POST', `/iterations/${id}/close`, {
    version: preview.version,
    summaryHash: preview.summaryHash,
    confirmCarryOver: true,
  });
  expect(r.statusCode, r.body).toBe(200);
  return closeResponse.parse(r.json<unknown>());
}
async function snapshot(id: string) {
  const r = await f.request(f.member, 'GET', `/iterations/${id}/closes/1`);
  expect(r.statusCode, r.body).toBe(200);
  return closeDetail.parse(r.json<unknown>()).snapshot;
}
async function task(input: object) {
  const r = await f.request(f.member, 'POST', '/tasks', { title: 'Scenario task', ...input });
  expect(r.statusCode, r.body).toBe(200);
  return taskResponse.parse(r.json<unknown>());
}
async function requirement(iterationId: string) {
  const r = await f.request(f.member, 'POST', '/requirements', {
    title: 'Scenario requirement',
    iterationId,
  });
  expect(r.statusCode, r.body).toBe(200);
  return requirementResponse.parse(r.json<unknown>());
}
async function taskState(id: string, action: 'transition' | 'cancel' | 'reopen', extra: object) {
  const row = await f.db.tasks.findUniqueOrThrow({ where: { id } });
  const r = await f.request(f.member, 'POST', `/tasks/${id}/${action}`, {
    version: row.version,
    ...extra,
  });
  expect(r.statusCode, r.body).toBe(200);
  return taskWriteResult.parse(r.json<unknown>());
}
async function requirementState(id: string, action: 'transition' | 'reopen', extra: object) {
  const row = await f.db.requirements.findUniqueOrThrow({ where: { id } });
  const r = await f.request(f.member, 'POST', `/requirements/${id}/${action}`, {
    version: row.version,
    ...extra,
  });
  expect(r.statusCode, r.body).toBe(200);
  return requirementCommandResult.parse(r.json<unknown>());
}
async function move(id: string, iterationId: string | null) {
  const row = await f.db.requirements.findUniqueOrThrow({ where: { id } });
  const r = await f.request(f.member, 'POST', `/requirements/${id}/move-iteration`, {
    version: row.version,
    iterationId,
  });
  expect(r.statusCode, r.body).toBe(200);
  return requirementCommandResult.parse(r.json<unknown>());
}

describe('precise work-item state review scenarios', () => {
  it('ST-05/ST-35: clears a closed independent task on reopen while another iteration is active; snapshot deletion stays protected against time creation', async () => {
    const a = await iteration();
    await start(a.id);
    const t = await task({ iterationId: a.id });
    await taskState(t.id, 'transition', { to: 'done' });
    await close(a.id);
    const frozen = await snapshot(a.id);
    const b = await iteration();
    await start(b.id);
    const reopened = await taskState(t.id, 'reopen', { confirm: true });
    expect(reopened.status).toBe('todo');
    expect(reopened.iterationId).toBeNull();
    expect((await f.db.tasks.findUniqueOrThrow({ where: { id: t.id } })).hasCloseSnapshot).toBe(
      true,
    );
    const moved = await f.request(f.member, 'PATCH', `/tasks/${t.id}`, {
      version: reopened.version,
      iterationId: b.id,
    });
    expect(moved.statusCode, moved.body).toBe(200);
    const current = taskWriteResult.parse(moved.json<unknown>());
    const settings = await f.db.tenantSettings.findUniqueOrThrow({
      where: { tenantId: f.tenantId },
    });
    const [deletion, time] = await Promise.all([
      f.request(f.member, 'DELETE', `/tasks/${t.id}?version=${current.version}`),
      f.request(f.member, 'POST', '/time-entries', {
        taskId: t.id,
        workDate: todayIn(settings.timezone),
        hours: '1',
      }),
    ]);
    expect(deletion.statusCode, deletion.body).toBe(409);
    expect(time.statusCode, time.body).toBe(200);
    const saved = await f.db.tasks.findUniqueOrThrow({ where: { id: t.id } });
    expect(saved.hasCloseSnapshot).toBe(true);
    expect(saved.iterationId).toBe(b.id);
    expect(await f.db.timeEntries.count({ where: { tenantId: f.tenantId, taskId: t.id } })).toBe(1);
    const entry = await f.db.timeEntries.findFirstOrThrow({
      where: { tenantId: f.tenantId, taskId: t.id },
    });
    expect(entry.taskId).toBe(t.id);
    expect(await snapshot(a.id)).toEqual(frozen);
    expect(
      await f.db.iterationScopeEvents.count({
        where: { tenantId: f.tenantId, taskId: t.id, eventType: 'removed', iterationId: a.id },
      }),
    ).toBeGreaterThan(0);
  });
  it('ST-06/ST-07: retains an active independent task on reopen and rejects both prohibited iteration directions', async () => {
    const a = await iteration(),
      active = await start(a.id),
      t = await task({ iterationId: a.id });
    await taskState(t.id, 'transition', { to: 'done' });
    const reopened = await taskState(t.id, 'reopen', { confirm: true });
    expect(reopened.iterationId).toBe(a.id);
    expect(reopened.status).toBe('todo');
    const invalid = await f.request(f.leader, 'PATCH', `/iterations/${a.id}`, {
      version: active.version,
      status: 'planned',
    });
    expect(invalid.statusCode, invalid.body).toBe(400);
    const saved = await f.db.iterations.findUniqueOrThrow({ where: { id: a.id } });
    expect(saved.status).toBe('active');
    expect(saved.version).toBe(active.version);
    expect(saved.actualStartedAt?.toISOString()).toBe(active.actualStartedAt);
    const b = await iteration();
    const plannedClose = await f.request(f.leader, 'POST', `/iterations/${b.id}/close`, {
      version: b.version,
      summaryHash: '0'.repeat(64),
      confirmCarryOver: true,
    });
    expect(plannedClose.statusCode, plannedClose.body).toBe(409);
    expect((await f.db.iterations.findUniqueOrThrow({ where: { id: b.id } })).status).toBe(
      'planned',
    );
    expect(
      await f.db.iterationCloseSnapshots.count({
        where: { tenantId: f.tenantId, iterationId: b.id },
      }),
    ).toBe(0);
  });
  it('ST-48/ST-49/ST-50: terminal tasks follow the current requirement or null, cancelled tasks cannot reopen under a still-closed requirement, and snapshot requirements remain undeletable after movement', async () => {
    const a = await iteration();
    await start(a.id);
    const req = await requirement(a.id),
      done = await task({ requirementId: req.id }),
      cancelled = await task({ requirementId: req.id }),
      retained = await task({ requirementId: req.id });
    await taskState(done.id, 'transition', { to: 'done' });
    await taskState(cancelled.id, 'cancel', { confirm: true });
    await taskState(retained.id, 'transition', { to: 'done' });
    await requirementState(req.id, 'transition', { to: 'done', confirmCompletion: true });
    await close(a.id);
    const frozen = await snapshot(a.id);
    const blockedBefore = await f.db.tasks.findUniqueOrThrow({ where: { id: cancelled.id } });
    const blocked = await f.request(f.member, 'POST', `/tasks/${cancelled.id}/reopen`, {
      version: blockedBefore.version,
      confirm: true,
    });
    expect(blocked.statusCode, blocked.body).toBe(409);
    expect(blocked.json<{ code: number }>().code).toBe(errorCodeNumbers.STATE_CONFLICT);
    expect(await f.db.tasks.findUniqueOrThrow({ where: { id: cancelled.id } })).toEqual(
      blockedBefore,
    );
    const unplanned = await requirementState(req.id, 'reopen', { target: 'confirmed' });
    expect(unplanned.iterationId).toBeNull();
    expect((await taskState(done.id, 'reopen', { confirm: true })).iterationId).toBeNull();
    const b = await iteration(),
      moved = await move(req.id, b.id);
    const followed = await taskState(cancelled.id, 'reopen', { confirm: true });
    expect(followed.status).toBe('todo');
    expect(followed.iterationId).toBe(b.id);
    expect((await f.db.tasks.findUniqueOrThrow({ where: { id: done.id } })).iterationId).toBe(b.id);
    expect((await f.db.tasks.findUniqueOrThrow({ where: { id: retained.id } })).iterationId).toBe(
      a.id,
    );
    const deletion = await f.request(
      f.member,
      'DELETE',
      `/requirements/${req.id}?version=${moved.version}`,
    );
    expect(deletion.statusCode, deletion.body).toBe(409);
    expect(
      (await f.db.requirements.findUniqueOrThrow({ where: { id: req.id } })).hasCloseSnapshot,
    ).toBe(true);
    expect(await snapshot(a.id)).toEqual(frozen);
  });
  it('ST-51: reopening an iteration alone does not pull carry-over; reopening its requirement aligns execution tasks without pulling terminal tasks or changing states', async () => {
    const historical = await iteration(),
      a = await iteration();
    await start(a.id);
    const req = await requirement(historical.id),
      terminal = await task({ requirementId: req.id });
    await taskState(terminal.id, 'transition', { to: 'done' });
    await move(req.id, a.id);
    const execution = await task({ requirementId: req.id });
    await requirementState(req.id, 'transition', { to: 'done', confirmCompletion: true });
    const closed = await close(a.id),
      frozen = await snapshot(a.id);
    expect(
      (await f.db.tasks.findUniqueOrThrow({ where: { id: execution.id } })).iterationId,
    ).toBeNull();
    const reopened = await f.request(f.leader, 'POST', `/iterations/${a.id}/reopen`, {
      version: closed.version,
    });
    expect(reopened.statusCode, reopened.body).toBe(200);
    const carried = await f.db.tasks.findUniqueOrThrow({ where: { id: execution.id } });
    expect(carried.iterationId).toBeNull();
    const stillBlocked = await f.request(f.member, 'POST', `/tasks/${execution.id}/transition`, {
      version: carried.version,
      to: 'in_progress',
    });
    expect(stillBlocked.statusCode, stillBlocked.body).toBe(409);
    const aligned = await requirementState(req.id, 'reopen', { target: 'confirmed' });
    expect(aligned.iterationId).toBe(a.id);
    const savedExecution = await f.db.tasks.findUniqueOrThrow({ where: { id: execution.id } }),
      savedTerminal = await f.db.tasks.findUniqueOrThrow({ where: { id: terminal.id } });
    expect(savedExecution.iterationId).toBe(a.id);
    expect(savedExecution.status).toBe('todo');
    expect(savedTerminal.iterationId).toBe(historical.id);
    expect(savedTerminal.status).toBe('done');
    expect(await snapshot(a.id)).toEqual(frozen);
  });
  it('ST-44: concurrent requirement movement, task creation and iteration close never split execution tasks from their requirement', async () => {
    const a = await iteration();
    await start(a.id);
    const b = await iteration(),
      req = await requirement(a.id),
      existing = await task({ requirementId: req.id });
    const p = await f.request(f.leader, 'GET', `/iterations/${a.id}/close-preview`);
    expect(p.statusCode, p.body).toBe(200);
    const preview = closePreview.parse(p.json<unknown>());
    const [movement, creation, closing] = await Promise.all([
      f.request(f.member, 'POST', `/requirements/${req.id}/move-iteration`, {
        version: req.version,
        iterationId: b.id,
      }),
      f.request(f.member, 'POST', '/tasks', {
        title: 'Concurrent creation',
        requirementId: req.id,
      }),
      f.request(f.leader, 'POST', `/iterations/${a.id}/close`, {
        version: preview.version,
        summaryHash: preview.summaryHash,
        confirmCarryOver: true,
      }),
    ]);
    expect([200, 409]).toContain(movement.statusCode);
    expect(creation.statusCode, creation.body).toBe(200);
    expect([200, 409]).toContain(closing.statusCode);
    expect([movement.statusCode, closing.statusCode]).toContain(409);
    for (const response of [movement, closing])
      if (response.statusCode === 409)
        expect([
          errorCodeNumbers.STATE_CONFLICT,
          errorCodeNumbers.CONTEXT_CHANGED,
          errorCodeNumbers.VERSION_CONFLICT,
        ]).toContain(response.json<{ code: number }>().code);
    const savedRequirement = await f.db.requirements.findUniqueOrThrow({ where: { id: req.id } }),
      created = taskResponse.parse(creation.json<unknown>()),
      tasks = await f.db.tasks.findMany({ where: { tenantId: f.tenantId, requirementId: req.id } });
    expect(tasks).toHaveLength(2);
    expect(tasks.map((t) => t.id).sort()).toEqual([existing.id, created.id].sort());
    for (const t of tasks) {
      expect(t.status).toBe('todo');
      expect(t.iterationId).toBe(savedRequirement.iterationId);
    }
    if (closing.statusCode === 200) {
      const frozen = await snapshot(a.id);
      expect(frozen.tasks.some((t) => t.id === existing.id)).toBe(true);
      expect(
        (await f.db.tasks.findUniqueOrThrow({ where: { id: existing.id } })).hasCloseSnapshot,
      ).toBe(true);
    } else
      expect(
        await f.db.iterationCloseSnapshots.count({
          where: { tenantId: f.tenantId, iterationId: a.id },
        }),
      ).toBe(0);
  });
});
