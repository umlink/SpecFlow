import { fixtureCode } from './support/business-code.js';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { rawJson } from './support/envelope.js';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { errorCodeNumbers } from '../src/common/errors/error-code-numbers.js';
import { newId } from '../src/common/utils/id.js';
import * as dto from '../src/modules/tasks/dto/tasks.dto.js';
let f: ScopedFixture;
beforeAll(async () => {
  f = await scopedFixture();
});
afterAll(async () => {
  await f?.cleanup();
});
async function create(extra: object = {}) {
  const r = await f.request(f.member, 'POST', '/tasks', {
    title: 'Task',
    descriptionMd: 'Body',
    ...extra,
  });
  expect(r.statusCode, r.body).toBe(200);
  return dto.taskResponse.parse(r.json<unknown>());
}
async function iteration() {
  const id = newId();
  await f.db.iterations.create({
    data: {
      code: fixtureCode('I'),
      id,
      tenantId: f.tenantId,
      projectId: f.projectId,
      name: 'Plan',
      plannedStartDate: new Date('2026-10-01'),
      plannedEndDate: new Date('2026-10-28'),
      createdBy: f.leader.userId,
    },
  });
  return id;
}
async function requirement(iterationId: string | null = null, status = 'draft') {
  const id = newId();
  await f.db.requirements.create({
    data: {
      code: fixtureCode('R'),
      id,
      tenantId: f.tenantId,
      projectId: f.projectId,
      iterationId,
      status,
      title: 'Requirement',
      priority: 'P2',
      createdBy: f.member.userId,
    },
  });
  return id;
}
describe('tasks basic APIs and relationship invariants', () => {
  it('returns only changed fields and preserves rich content, precision, relationships and optimistic locking', async () => {
    const row = await create({ descriptionMd: 'Large existing description. '.repeat(2000) });
    const priority = await f.request(f.member, 'PATCH', `/tasks/${row.id}`, {
      version: 0,
      priority: 'P0',
    });
    expect(priority.statusCode, priority.body).toBe(200);
    const result = dto.taskWriteResult.parse(priority.json<unknown>());
    expect(Object.keys(result).sort()).toEqual(['id', 'priority', 'updatedAt', 'version']);
    expect(result).toMatchObject({ id: row.id, version: 1, priority: 'P0' });
    expect(JSON.stringify(result).length).toBeLessThan(200);
    const stored = await f.db.tasks.findUniqueOrThrow({ where: { id: row.id } });
    expect(stored.descriptionMd).toBe(row.descriptionMd);
    expect(stored.updatedAt.toISOString()).toBe(result.updatedAt);
    expect(
      (await f.request(f.member, 'PATCH', `/tasks/${row.id}`, { version: 0, priority: 'P3' }))
        .statusCode,
    ).toBe(409);
    const facts = await f.request(f.member, 'PATCH', `/tasks/${row.id}`, {
      version: 1,
      estimateHours: '1.5',
      dueDate: null,
      assigneeId: f.leader.userId,
    });
    expect(facts.statusCode, facts.body).toBe(200);
    expect(dto.taskWriteResult.parse(facts.json<unknown>())).toMatchObject({
      version: 2,
      estimateHours: '1.50',
      dueDate: null,
      assignee: { id: f.leader.userId },
    });
    const text = await f.request(f.member, 'PATCH', `/tasks/${row.id}`, {
      version: 2,
      title: 'Updated',
      descriptionMd: null,
    });
    expect(text.statusCode, text.body).toBe(200);
    expect(dto.taskWriteResult.parse(text.json<unknown>())).toMatchObject({
      version: 3,
      title: 'Updated',
      descriptionMd: null,
      documents: {},
    });
    expect(
      (await f.db.tasks.findUniqueOrThrow({ where: { id: row.id } })).descriptionMd,
    ).toBeNull();
    const replayKey = newId();
    const state = await f.request(
      f.member,
      'POST',
      `/tasks/${row.id}/transition`,
      { version: 3, to: 'in_progress' },
      replayKey,
    );
    expect(state.statusCode, state.body).toBe(200);
    const stateResult = dto.taskWriteResult.parse(state.json<unknown>());
    expect(Object.keys(stateResult).sort()).toEqual([
      'blockedReason',
      'id',
      'iterationId',
      'status',
      'updatedAt',
      'version',
    ]);
    expect(stateResult).toMatchObject({ version: 4, status: 'in_progress' });
    // Old deployments persisted full details for this same idempotency identity.
    const full = await f.request(f.member, 'GET', `/tasks/${row.id}`);
    await f.db.idempotencyKeys.updateMany({
      where: { tenantId: f.tenantId, key: replayKey },
      data: { responseJson: full.json<dto.TaskResponse>() },
    });
    const replay = await f.request(
      f.member,
      'POST',
      `/tasks/${row.id}/transition`,
      { version: 3, to: 'in_progress' },
      replayKey,
    );
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json()).toEqual(stateResult);
    expect(await f.db.taskStatusHistory.count({ where: { taskId: row.id, taskVersion: 4 } })).toBe(
      1,
    );
  });
  it('creates todo with optional estimate and iteration, preserves decimal strings and history', async () => {
    const row = await create({
      estimateHours: '0.25',
      assigneeId: f.leader.userId,
      dueDate: '2026-10-28',
    });
    expect(row.status).toBe('todo');
    expect(row.estimateHours).toBe('0.25');
    expect(row.iterationId).toBeNull();
    expect(row.blockedReason).toBeNull();
    expect(
      await f.db.taskStatusHistory.count({
        where: { taskId: row.id, taskVersion: 0, toStatus: 'todo' },
      }),
    ).toBe(1);
    for (const estimateHours of ['0', '-1', '1.001', '10000'])
      expect(
        (await f.request(f.member, 'POST', '/tasks', { title: 'Bad', estimateHours })).statusCode,
      ).toBe(400);
  });
  it('inherits requirement iteration and rejects unplanned/mismatched associations', async () => {
    const iid = await iteration(),
      rid = await requirement(iid);
    expect((await create({ requirementId: rid })).iterationId).toBe(iid);
    expect(
      (
        await f.request(f.member, 'POST', '/tasks', {
          title: 'Bad',
          requirementId: rid,
          iterationId: null,
        })
      ).statusCode,
    ).toBe(400);
    const unplanned = await requirement();
    const response = await f.request(f.member, 'POST', '/tasks', {
      title: 'Bad',
      requirementId: unplanned,
      iterationId: iid,
    });
    expect(response.statusCode, response.body).toBe(400);
    expect(response.json<{ code: number }>().code).toBe(errorCodeNumbers.REQUIREMENT_NOT_PLANNED);
  });
  it('requires explicit confirmation on completed requirement and rejects cancelled/closed sources', async () => {
    const iid = await iteration(),
      rid = await requirement(iid, 'done');
    expect(
      (
        await f.request(f.member, 'POST', '/tasks', {
          title: 'Needs confirmation',
          requirementId: rid,
        })
      ).statusCode,
    ).toBe(409);
    await create({ requirementId: rid, confirmCompletedRequirement: true });
    await f.db.iterations.update({ where: { id: iid }, data: { status: 'published' } });
    expect(
      (
        await f.request(f.member, 'POST', '/tasks', {
          title: 'Closed',
          requirementId: rid,
          confirmCompletedRequirement: true,
        })
      ).statusCode,
    ).toBe(409);
    const cancelled = await requirement(null, 'cancelled');
    expect(
      (
        await f.request(f.member, 'POST', '/tasks', {
          title: 'Cancelled',
          requirementId: cancelled,
        })
      ).statusCode,
    ).toBe(409);
  });
  it('protects task relationship edits, allows standalone scheduling and facts on terminal tasks', async () => {
    const iid = await iteration(),
      rid = await requirement(iid),
      row = await create();
    expect(
      (await f.request(f.member, 'PATCH', '/tasks/' + row.id, { version: 0, requirementId: rid }))
        .statusCode,
    ).toBe(400);
    const scheduled = await f.request(f.member, 'PATCH', '/tasks/' + row.id, {
      version: 0,
      iterationId: iid,
    });
    expect(scheduled.statusCode, scheduled.body).toBe(200);
    expect(
      (await f.request(f.member, 'PATCH', '/tasks/' + row.id, { version: 1, requirementId: rid }))
        .statusCode,
    ).toBe(200);
    expect(
      (await f.request(f.member, 'PATCH', '/tasks/' + row.id, { version: 2, iterationId: null }))
        .statusCode,
    ).toBe(400);
    await f.db.tasks.update({ where: { id: row.id }, data: { status: 'done' } });
    expect(
      (await f.request(f.member, 'PATCH', '/tasks/' + row.id, { version: 2, requirementId: null }))
        .statusCode,
    ).toBe(409);
    const facts = await f.request(f.member, 'PATCH', '/tasks/' + row.id, {
      version: 2,
      estimateHours: null,
      descriptionMd: '',
      dueDate: null,
    });
    expect(facts.statusCode, facts.body).toBe(200);
    expect(dto.taskWriteResult.parse(facts.json<unknown>()).estimateHours).toBeNull();
    expect((await f.db.tasks.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('done');
  });
  it('wraps success and error bodies in the transport envelope', async () => {
    const success = await f.request(f.member, 'GET', '/tasks');
    expect(rawJson<Record<string, unknown>>(success)).toMatchObject({
      code: 0,
      message: 'OK',
      success: true,
    });
    expect(rawJson<{ requestId: string }>(success).requestId).not.toBe('');
    const missing = await f.request(f.member, 'GET', '/tasks/' + newId());
    expect(missing.statusCode).toBe(404);
    expect(rawJson<Record<string, unknown>>(missing)).toMatchObject({
      code: errorCodeNumbers.NOT_FOUND,
      data: null,
      success: false,
    });
  });
  it('provides separate status pagination, exact total, minimal summary and stable bound cursors', async () => {
    await create();
    await create();
    const response = await f.request(f.member, 'GET', '/tasks?status=todo&limit=1');
    expect(response.statusCode, response.body).toBe(200);
    const page = dto.taskList.parse(response.json<unknown>());
    expect(page.total).toBeGreaterThan(1);
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).not.toHaveProperty('descriptionMd');
    expect(page.items[0]).not.toHaveProperty('blockedReason');
    const next = await f.request(
      f.member,
      'GET',
      '/tasks?status=todo&limit=1&cursor=' + page.pageInfo.nextCursor,
    );
    const data = dto.taskList.parse(next.json<unknown>());
    expect(data.total).toBe(page.total);
    expect(data.items[0]?.id).not.toBe(page.items[0]?.id);
    expect(
      (await f.request(f.member, 'GET', '/tasks?status=done&cursor=' + page.pageInfo.nextCursor))
        .statusCode,
    ).toBe(400);
  });
  it('includes the requirement title and code in task list summaries', async () => {
    const requirementId = await requirement();
    const linked = await create({ requirementId });
    const unlinked = await create();
    const expected = await f.db.requirements.findUniqueOrThrow({
      where: { id: requirementId },
      select: { code: true, title: true },
    });
    const response = await f.request(f.member, 'GET', '/tasks?limit=2');
    expect(response.statusCode, response.body).toBe(200);
    const page = dto.taskList.parse(response.json<unknown>());
    expect(page.items.find((item) => item.id === linked.id)?.requirement).toEqual(expected);
    expect(page.items.find((item) => item.id === unlinked.id)?.requirement).toBeNull();
  });
  it('matches task code and title fragments within the project and binds search cursors', async () => {
    const first = await create({ title: '验收录入弹框' });
    const second = await create({ title: '验收工时汇总' });
    await create({ title: '其他工作' });
    const q = encodeURIComponent('验收');
    const response = await f.request(f.member, 'GET', `/tasks?q=${q}&limit=1`);
    expect(response.statusCode, response.body).toBe(200);
    const page = dto.taskList.parse(response.json<unknown>());
    expect(page.total).toBe(2);
    expect(page.items).toHaveLength(1);
    expect(page.pageInfo.nextCursor).not.toBeNull();
    const cursor = encodeURIComponent(page.pageInfo.nextCursor ?? '');
    const next = await f.request(f.member, 'GET', `/tasks?q=${q}&limit=1&cursor=${cursor}`);
    expect(next.statusCode, next.body).toBe(200);
    const nextPage = dto.taskList.parse(next.json<unknown>());
    expect(nextPage.total).toBe(2);
    expect([...page.items, ...nextPage.items].map(({ id }) => id).sort()).toEqual(
      [first.id, second.id].sort(),
    );
    const fragment = encodeURIComponent(first.code.slice(1));
    const byCode = await f.request(f.member, 'GET', `/tasks?q=${fragment}`);
    expect(byCode.statusCode, byCode.body).toBe(200);
    expect(dto.taskList.parse(byCode.json<unknown>()).items).toEqual([
      expect.objectContaining({ id: first.id }),
    ]);
    expect(
      (await f.request(f.member, 'GET', `/tasks?q=${fragment}&cursor=${cursor}`)).statusCode,
    ).toBe(400);
    expect((await f.request(f.outsider, 'GET', `/tasks?q=${q}`)).statusCode).toBe(404);
  });
  it('deduplicates creation, prevents same-version overwrites and refuses replay after deletion', async () => {
    const key = newId(),
      body = { title: 'Idempotent' };
    const responses = await Promise.all([
      f.request(f.member, 'POST', '/tasks', body, key),
      f.request(f.member, 'POST', '/tasks', body, key),
    ]);
    expect(responses.map((r) => r.statusCode)).toEqual([200, 200]);
    const row = dto.taskResponse.parse(responses[0]?.json<unknown>());
    expect(responses[0]?.json()).toEqual(responses[1]?.json());
    const updates = await Promise.all([
      f.request(f.member, 'PATCH', '/tasks/' + row.id, { version: 0, title: 'one' }),
      f.request(f.member, 'PATCH', '/tasks/' + row.id, { version: 0, title: 'two' }),
    ]);
    expect(updates.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    await f.db.tasks.delete({ where: { id: row.id } });
    expect((await f.request(f.member, 'POST', '/tasks', body, key)).statusCode).toBe(404);
  });
  it('rejects cross-scope, invalid assignee, protected fields and rolls back attachment errors', async () => {
    expect((await f.request(f.outsider, 'GET', '/tasks')).statusCode).toBe(404);
    expect(
      (await f.request(f.member, 'POST', '/tasks', { title: 'Bad', assigneeId: f.outsider.userId }))
        .statusCode,
    ).toBe(400);
    expect(
      (await f.request(f.member, 'POST', '/tasks', { title: 'Bad', status: 'done' })).statusCode,
    ).toBe(400);
    const count = await f.db.tasks.count({ where: { tenantId: f.tenantId } });
    expect(
      (
        await f.request(f.member, 'POST', '/tasks', {
          title: 'Bad',
          attachments: { mountIds: [newId()] },
        })
      ).statusCode,
    ).toBe(404);
    expect(await f.db.tasks.count({ where: { tenantId: f.tenantId } })).toBe(count);
    const row = await create();
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
    expect(
      (await f.request(f.member, 'PATCH', '/tasks/' + row.id, { version: 0, title: 'Blocked' }))
        .statusCode,
    ).toBe(409);
    expect((await f.request(f.member, 'GET', '/tasks/' + row.id)).statusCode).toBe(200);
  });
});
