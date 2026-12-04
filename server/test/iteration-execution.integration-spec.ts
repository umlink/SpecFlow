import { fixtureCode } from './support/business-code.js';
import { errorCodeNumbers } from '../src/common/errors/error-code-numbers.js';
import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest';
import { setTimeout as delay } from 'node:timers/promises';
import { AccessService } from '../src/modules/access/access.service.js';
import { IterationsService } from '../src/modules/iterations/iterations.service.js';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { newId } from '../src/common/utils/id.js';
import { todayIn, calendarDate } from '../src/common/utils/calendar.js';
import { iterationResponseSchema } from '../src/modules/iterations/dto/iterations.dto.js';
import * as dto from '../src/modules/iterations/dto/iteration-execution.dto.js';
import { taskResponse } from '../src/modules/tasks/dto/tasks.dto.js';
function transactionGate() {
  let resolve = () => {};
  const promise = new Promise<void>((release) => {
    resolve = release;
  });
  return { promise, resolve };
}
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

  it('lets another iteration write while release waits for an in-flight risk update', async () => {
    const target = await iteration();
    const other = await iteration();
    await pendingRelease(target.id);
    const task = async (iterationId: string) => {
      const created = await f.request(f.member, 'POST', '/tasks', { title: 'Before', iterationId });
      expect(created.statusCode, created.body).toBe(200);
      return taskResponse.parse(created.json<unknown>());
    };
    const risk = await task(target.id);
    const unrelated = await task(other.id);
    const beforeEdit = await preview(target.id);
    const changed = transactionGate();
    const release = transactionGate();
    const writer = f.db.$transaction(
      async (tx) => {
        await tx.tasks.update({
          where: { id: risk.id },
          data: { title: 'Committed concurrently' },
        });
        changed.resolve();
        await release.promise;
      },
      { timeout: 10000 },
    );
    await Promise.race([changed.promise, writer]);

    const access = f.app.get(AccessService);
    const authorize = access.project.bind(access);
    const authorized = transactionGate();
    const spy = vi.spyOn(access, 'project').mockImplementation(async (...args) => {
      const result = await authorize(...args);
      if (args[3]?.manage && args[3]?.write) authorized.resolve();
      return result;
    });
    const publishing = f.request(f.leader, 'POST', `/iterations/${target.id}/transition`, {
      version: beforeEdit.version,
      to: 'published',
      riskHash: beforeEdit.riskHash,
      confirmRisk: true,
      reasonMd: 'Reviewed known work',
    });
    const timer = new AbortController();
    try {
      const unrelatedWrite = await Promise.race([
        authorized.promise.then(() =>
          f.request(f.member, 'PATCH', `/tasks/${unrelated.id}`, {
            title: 'Other iteration continued',
            version: unrelated.version,
          }),
        ),
        delay(2500, null, { signal: timer.signal }),
      ]);
      expect(unrelatedWrite?.statusCode, unrelatedWrite?.body).toBe(200);
    } finally {
      timer.abort();
      release.resolve();
      await Promise.allSettled([writer, publishing]);
      spy.mockRestore();
    }
    const response = await publishing;
    expect(response.statusCode, response.body).toBe(409);
    expect(response.json<{ code: number }>().code).toBe(errorCodeNumbers.CONTEXT_CHANGED);
    expect(await f.db.iterations.findUnique({ where: { id: target.id } })).toMatchObject({
      status: 'pending_release',
    });
  });

  it('holds newly linked work outside the confirmed risk snapshot until publication commits', async () => {
    const target = await iteration();
    await pendingRelease(target.id);
    const requirement = await f.request(f.member, 'POST', '/requirements', {
      title: 'Candidate for release',
      iterationId: target.id,
    });
    expect(requirement.statusCode, requirement.body).toBe(200);
    const requirementId = requirement.json<{ id: string }>().id;
    const confirmation = await preview(target.id);

    const written = transactionGate();
    const commit = transactionGate();
    const iterations = f.app.get(IterationsService);
    const render = iterations.responseForAuthorizedRow.bind(iterations);
    const spy = vi
      .spyOn(iterations, 'responseForAuthorizedRow')
      .mockImplementation(async (...args) => {
        if (args[1].id === target.id && args[1].status === 'published') {
          written.resolve();
          await commit.promise;
        }
        return render(...args);
      });
    const publishing = f.request(f.leader, 'POST', `/iterations/${target.id}/transition`, {
      version: confirmation.version,
      to: 'published',
      riskHash: confirmation.riskHash,
    });
    const timer = new AbortController();
    let insertion: Promise<unknown> | undefined;
    try {
      await Promise.race([
        written.promise,
        publishing.then((response) => {
          throw new Error('Release finished before the commit gate: ' + response.body);
        }),
      ]);
      insertion = f.db.testCases.create({
        data: {
          id: newId(),
          code: 'SCOPED-C-9010',
          tenantId: f.tenantId,
          projectId: f.projectId,
          requirementId,
          title: 'Case added during publication',
          priority: 'P2',
          method: 'manual',
          stepsJson: [],
          sourceRefsJson: [],
          createdBy: f.member.userId,
          updatedBy: f.member.userId,
        },
      });
      const completedEarly = await Promise.race([
        insertion.then(() => true),
        delay(500, false, { signal: timer.signal }),
      ]);
      expect(completedEarly).toBe(false);
    } finally {
      timer.abort();
      commit.resolve();
      await Promise.allSettled([insertion, publishing]);
      spy.mockRestore();
    }
    const response = await publishing;
    expect(response.statusCode, response.body).toBe(200);
    await expect(insertion).resolves.toMatchObject({ requirementId });
    expect(
      await f.db.iterationStatusHistories.findFirst({
        where: { iterationId: target.id, toStatus: 'published' },
      }),
    ).toMatchObject({ risks: { tasks: [], testCases: [], defects: [] } });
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
    const riskCase = newId();
    const commonCase = {
      tenantId: f.tenantId,
      projectId: f.projectId,
      requirementId: requirement.id,
      title: 'Release verification',
      priority: 'P2',
      method: 'manual',
      stepsJson: [],
      sourceRefsJson: [],
      createdBy: f.member.userId,
      updatedBy: f.member.userId,
    };
    await f.db.testCases.createMany({
      data: [
        { ...commonCase, id: riskCase, code: 'SCOPED-C-9001' },
        { ...commonCase, id: newId(), code: 'SCOPED-C-9002', executionStatus: 'passed' },
        { ...commonCase, id: newId(), code: 'SCOPED-C-9003', state: 'retired' },
      ],
    });
    const original = await preview(first.id);
    expect(original.risks.tasks.map((item) => item.id)).toEqual([oldRisk.id]);
    expect(original.risks.defects).toHaveLength(1);
    expect(original.risks.testCases.map((item) => item.id)).toEqual([riskCase]);
    const planned = await f.request(f.leader, 'GET', `/iterations/${first.id}`);
    expect(planned.statusCode, planned.body).toBe(200);
    expect(iterationResponseSchema.parse(planned.json())).toMatchObject({
      requirementCount: 1,
      taskCount: 2,
    });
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
