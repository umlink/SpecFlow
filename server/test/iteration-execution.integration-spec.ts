import { fixtureCode } from './support/business-code.js';
import { errorCodeNumbers } from '../src/common/errors/error-code-numbers.js';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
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
async function transition(id: string, version: number, to: string) {
  return f.request(f.leader, 'POST', `/iterations/${id}/transition`, { version, to });
}

async function start(id: string) {
  const response = await transition(id, 0, 'in_development');
  expect(response.statusCode, response.body).toBe(200);
  return iterationResponseSchema.parse(response.json<unknown>());
}

async function pendingRelease(id: string) {
  await start(id);
  expect((await transition(id, 1, 'in_testing')).statusCode).toBe(200);
  expect((await transition(id, 2, 'pending_release')).statusCode).toBe(200);
}

async function preview(id: string) {
  const response = await f.request(f.leader, 'GET', `/iterations/${id}/release-preview`);
  expect(response.statusCode, response.body).toBe(200);
  return dto.releasePreview.parse(response.json<unknown>());
}

describe('parallel iterations, release and burndown', () => {
  it('allows parallel starts but rejects outsider writes, stale versions, skips and rollback without reason', async () => {
    const first = await iteration();
    const second = await iteration();
    expect(
      (
        await f.request(f.member, 'POST', `/iterations/${first.id}/transition`, {
          version: 0,
          to: 'in_development',
        })
      ).statusCode,
    ).toBe(403);
    expect((await transition(first.id, 0, 'in_testing')).statusCode).toBe(409);
    const started = await Promise.all([
      transition(first.id, 0, 'in_development'),
      transition(second.id, 0, 'in_development'),
    ]);
    expect(started.map((response) => response.statusCode)).toEqual([200, 200]);
    const competing = await Promise.all([
      transition(second.id, 1, 'in_testing'),
      transition(second.id, 1, 'in_testing'),
    ]);
    expect(competing.map((response) => response.statusCode).sort()).toEqual([200, 409]);
    expect((await transition(first.id, 0, 'in_testing')).statusCode).toBe(409);
    expect((await transition(first.id, 1, 'not_started')).statusCode).toBe(400);
    const rollback = await f.request(f.leader, 'POST', `/iterations/${first.id}/transition`, {
      version: 1,
      to: 'not_started',
      reasonMd: 'Need more clarification',
    });
    expect(rollback.statusCode, rollback.body).toBe(200);
    expect(iterationResponseSchema.parse(rollback.json<unknown>()).actualStartedAt).not.toBeNull();
    expect(
      (await f.request(f.leader, 'DELETE', `/iterations/${first.id}?version=2`)).statusCode,
    ).toBe(409);
  });

  it('publishes an empty risk list without a note', async () => {
    const row = await iteration();
    await pendingRelease(row.id);
    const clean = await preview(row.id);
    expect(clean.risks).toEqual({ tasks: [], testCases: [], defects: [] });
    const response = await f.request(f.leader, 'POST', `/iterations/${row.id}/transition`, {
      version: clean.version,
      to: 'published',
      riskHash: clean.riskHash,
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(iterationResponseSchema.parse(response.json<unknown>()).status).toBe('published');
  });

  it('detects replaced risks with unchanged counts and retains the confirmed record without moving work', async () => {
    const first = await iteration();
    const next = await iteration();
    await pendingRelease(first.id);
    const requirementResponse = await f.request(f.member, 'POST', '/requirements', {
      title: 'Requirement',
      iterationId: first.id,
    });
    expect(requirementResponse.statusCode, requirementResponse.body).toBe(200);
    const requirement = requirementResponse.json<{ id: string }>();
    const createTask = async (title: string, linked: boolean) => {
      const response = await f.request(f.member, 'POST', '/tasks', {
        title,
        ...(linked ? { requirementId: requirement.id } : { iterationId: first.id }),
      });
      expect(response.statusCode, response.body).toBe(200);
      return taskResponse.parse(response.json<unknown>());
    };
    const oldRisk = await createTask('Old risk', false);
    const complete = await createTask('Completed linked task', true);
    await f.db.tasks.update({ where: { id: complete.id }, data: { status: 'done' } });
    const bug = await f.request(f.member, 'POST', '/defects', {
      title: 'Active bug',
      requirementId: requirement.id,
    });
    expect(bug.statusCode, bug.body).toBe(200);
    const original = await preview(first.id);
    expect(original.risks.tasks.map((item) => item.id)).toEqual([oldRisk.id]);
    expect(original.risks.defects).toHaveLength(1);
    await f.db.tasks.update({ where: { id: oldRisk.id }, data: { status: 'done' } });
    const newRisk = await createTask('New risk', true);
    const rejected = await f.request(f.leader, 'POST', `/iterations/${first.id}/transition`, {
      version: original.version,
      to: 'published',
      riskHash: original.riskHash,
      confirmRisk: true,
      reasonMd: 'Known issue',
    });
    expect(rejected.statusCode, rejected.body).toBe(409);
    expect(rejected.json<{ code: number }>().code).toBe(errorCodeNumbers.CONTEXT_CHANGED);
    const current = await preview(first.id);
    expect(current.risks.tasks.map((item) => item.id)).toEqual([newRisk.id]);
    const body = {
      version: current.version,
      to: 'published',
      riskHash: current.riskHash,
      confirmRisk: true,
    };
    expect(
      (await f.request(f.leader, 'POST', `/iterations/${first.id}/transition`, body)).statusCode,
    ).toBe(400);
    const key = newId();
    const confirmed = { ...body, reasonMd: 'Known issue' };
    const publish = await f.request(
      f.leader,
      'POST',
      `/iterations/${first.id}/transition`,
      confirmed,
      key,
    );
    expect(publish.statusCode, publish.body).toBe(200);
    expect(await f.db.tasks.findUnique({ where: { id: newRisk.id } })).toMatchObject({
      iterationId: first.id,
      status: 'todo',
    });
    expect(
      (
        await f.request(f.leader, 'POST', `/iterations/${first.id}/transition`, confirmed, key)
      ).json(),
    ).toEqual(publish.json());
    expect((await transition(first.id, current.version + 1, 'in_testing')).statusCode).toBe(409);
    const move = await f.request(
      f.member,
      'POST',
      `/requirements/${requirement.id}/move-iteration`,
      {
        version: 0,
        iterationId: next.id,
      },
    );
    expect(move.statusCode, move.body).toBe(200);
    expect(await f.db.tasks.findUnique({ where: { id: newRisk.id } })).toMatchObject({
      iterationId: next.id,
      status: 'todo',
    });
    expect(await f.db.tasks.findUnique({ where: { id: complete.id } })).toMatchObject({
      iterationId: next.id,
      status: 'done',
    });
    expect(await f.db.tasks.findUnique({ where: { id: oldRisk.id } })).toMatchObject({
      iterationId: first.id,
      status: 'done',
    });
    const names = await f.request(f.member, 'GET', '/iterations/names');
    expect(
      names
        .json<{ items: { id: string; name: string; status: string }[] }>()
        .items.find((row) => row.id === first.id),
    ).toMatchObject({ id: first.id, status: 'published' });
    const records = await f.request(f.member, 'GET', `/iterations/${first.id}/history`);
    expect(records.statusCode, records.body).toBe(200);
    const history = dto.iterationHistory.parse(records.json<unknown>());
    expect(history.items.filter((item) => item.to === 'published')).toHaveLength(1);
    const historySummary = await f.request(
      f.member,
      'GET',
      `/iterations/${first.id}/history?summary=true`,
    );
    expect(dto.iterationHistory.parse(historySummary.json()).items[0]).toMatchObject({
      to: 'published',
      risks: null,
    });
    const record = history.items[0];
    if (!record) throw new Error('Missing published history');
    const selected = await f.request(
      f.member,
      'GET',
      `/iterations/${first.id}/history?recordId=${record.id}`,
    );
    expect(dto.iterationHistory.parse(selected.json()).items).toEqual([record]);
    expect(history.items[0]).toMatchObject({
      to: 'published',
      reasonMd: 'Known issue',
      risks: current.risks,
    });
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
  });
  it('reconstructs multi-day scope/status interleavings and legacy date buckets without clamping', async () => {
    const row = await iteration();
    await f.db.iterations.update({
      where: { id: row.id },
      data: {
        status: 'in_development',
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
