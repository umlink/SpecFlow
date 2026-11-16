import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { newId } from '../src/common/utils/id.js';
import { labelResponse, labelsResponse } from '../src/modules/labels/labels.dto.js';
import { taskResponse, taskWriteResult, taskList } from '../src/modules/tasks/dto/tasks.dto.js';
import {
  requirementResponse,
  requirementList,
} from '../src/modules/requirements/dto/requirements.dto.js';
import { velocityResponse } from '../src/modules/iterations/dto/iterations.dto.js';
import { fixtureCode } from './support/business-code.js';
let f: ScopedFixture;
beforeAll(async () => {
  f = await scopedFixture();
});
afterAll(async () => {
  if (f) await f.cleanup();
});
async function label(name = newId().slice(-20)) {
  const response = await f.request(f.leader, 'POST', '/labels', { name, color: 'blue' });
  expect(response.statusCode, response.body).toBe(200);
  return labelResponse.parse(response.json<unknown>());
}
describe('project labels and velocity, real HTTP and dedicated MySQL', () => {
  it('isolates catalog membership, manager writes, idempotency and versions', async () => {
    expect((await f.request(f.outsider, 'GET', '/labels')).statusCode).toBe(404);
    expect((await f.request(f.member, 'POST', '/labels', { name: 'forbidden' })).statusCode).toBe(
      403,
    );
    const key = newId(),
      body = { name: newId().slice(-20), color: 'green' };
    const first = await f.request(f.leader, 'POST', '/labels', body, key);
    const replay = await f.request(f.leader, 'POST', '/labels', body, key);
    expect(replay.json<unknown>()).toEqual(first.json<unknown>());
    const current = labelResponse.parse(first.json<unknown>());
    const updated = await f.request(f.leader, 'PATCH', `/labels/${current.id}`, {
      version: 0,
      name: current.name,
      color: 'red',
    });
    expect(updated.statusCode).toBe(200);
    expect(
      (
        await f.request(f.leader, 'PATCH', `/labels/${current.id}`, {
          version: 0,
          name: current.name,
          color: 'blue',
        })
      ).statusCode,
    ).toBe(409);
    const catalog = labelsResponse.parse(
      (await f.request(f.member, 'GET', '/labels')).json<unknown>(),
    );
    expect(catalog.canManage).toBe(false);
    expect(catalog.items.some((item) => item.id === current.id && item.version === 1)).toBe(true);
  });
  it('assigns and filters tasks and requirements; rejects foreign labels and stale edits atomically', async () => {
    const current = await label();
    const created = await f.request(f.member, 'POST', '/tasks', {
      title: 'Tagged task',
      labelIds: [current.id],
    });
    expect(created.statusCode, created.body).toBe(200);
    const task = taskResponse.parse(created.json<unknown>());
    expect(task.labels).toEqual([{ id: current.id, name: current.name, color: current.color }]);
    const req = await f.request(f.member, 'POST', '/requirements', {
      title: 'Tagged requirement',
      labelIds: [current.id],
    });
    expect(req.statusCode, req.body).toBe(200);
    const requirement = requirementResponse.parse(req.json<unknown>());
    expect(
      taskList
        .parse((await f.request(f.member, 'GET', `/tasks?labelId=${current.id}`)).json<unknown>())
        .items.map((row) => row.id),
    ).toEqual([task.id]);
    expect(
      requirementList
        .parse(
          (await f.request(f.member, 'GET', `/requirements?labelId=${current.id}`)).json<unknown>(),
        )
        .items.map((row) => row.id),
    ).toEqual([requirement.id]);
    const foreignProject = newId(),
      foreignLabel = newId();
    await f.db.projects.create({
      data: {
        id: foreignProject,
        tenantId: f.tenantId,
        key: 'OTHER',
        name: 'Other project',
        leaderId: f.leader.userId,
        createdBy: f.leader.userId,
      },
    });
    await f.db.projectLabels.create({
      data: {
        id: foreignLabel,
        tenantId: f.tenantId,
        projectId: foreignProject,
        name: 'Private',
        color: 'blue',
      },
    });
    const rejected = await f.request(f.member, 'PATCH', `/tasks/${task.id}`, {
      version: 0,
      title: 'MUST_ROLL_BACK',
      labelIds: [foreignLabel],
    });
    expect(rejected.statusCode).toBe(400);
    expect(await f.db.tasks.findUniqueOrThrow({ where: { id: task.id } })).toMatchObject({
      title: 'Tagged task',
      version: 0,
    });
    const patch = await f.request(f.member, 'PATCH', `/tasks/${task.id}`, {
      version: 0,
      labelIds: [],
    });
    expect(patch.statusCode, patch.body).toBe(200);
    expect(taskWriteResult.parse(patch.json<unknown>()).labels).toEqual([]);
    expect(
      (
        await f.request(f.member, 'PATCH', `/tasks/${task.id}`, {
          version: 0,
          labelIds: [current.id],
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (await f.request(f.leader, 'DELETE', `/labels/${current.id}?version=0`)).statusCode,
    ).toBe(204);
    expect(await f.db.requirementLabels.count({ where: { itemId: requirement.id } })).toBe(0);
    expect(await f.db.requirements.count({ where: { id: requirement.id } })).toBe(1);
  });
  it('reads only latest close snapshot once per iteration; has no live task or effort totals', async () => {
    const id = newId();
    await f.db.iterations.create({
      data: {
        id,
        tenantId: f.tenantId,
        projectId: f.projectId,
        code: fixtureCode('I'),
        name: 'Current renamed iteration',
        plannedStartDate: new Date('2026-10-01'),
        plannedEndDate: new Date('2026-10-10'),
        createdBy: f.leader.userId,
      },
    });
    for (const [closeSeq, completedCount] of [
      [1, 2],
      [2, 5],
    ] as const)
      await f.db.iterationCloseSnapshots.create({
        data: {
          id: newId(),
          tenantId: f.tenantId,
          iterationId: id,
          closeSeq,
          executionStartedAt: new Date('2026-10-01'),
          executionEndedAt: new Date('2026-10-10'),
          completedCount,
          cancelledCount: 1,
          remainingCount: 2,
          requirementCount: 0,
          completedRequirementCount: 0,
          cancelledRequirementCount: 0,
          remainingRequirementCount: 0,
          estimateHours: '10',
          actualHours: '12',
          snapshotJson: { iteration: { name: 'Snapshot name' } },
          closedBy: f.leader.userId,
          closedAt: new Date(`2026-10-${10 + closeSeq}T00:00:00Z`),
        },
      });
    const response = await f.request(f.member, 'GET', '/iterations/velocity');
    expect(response.statusCode, response.body).toBe(200);
    const data = velocityResponse.parse(response.json<unknown>());
    expect(data.items).toHaveLength(1);
    expect(data.items[0]).toMatchObject({
      iterationId: id,
      name: 'Snapshot name',
      closeSeq: 2,
      completedCount: 5,
    });
    expect((await f.request(f.outsider, 'GET', '/iterations/velocity')).statusCode).toBe(404);
  });
  it('keeps reads available but blocks catalog and assignment writes after archive', async () => {
    const current = await label();
    const response = await f.request(f.member, 'POST', '/tasks', { title: 'Archive task' });
    const task = taskResponse.parse(response.json<unknown>());
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
    try {
      expect((await f.request(f.member, 'GET', '/labels')).statusCode).toBe(200);
      expect((await f.request(f.leader, 'POST', '/labels', { name: 'blocked' })).statusCode).toBe(
        409,
      );
      expect(
        (
          await f.request(f.member, 'PATCH', `/tasks/${task.id}`, {
            version: 0,
            labelIds: [current.id],
          })
        ).statusCode,
      ).toBe(409);
    } finally {
      await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'active' } });
    }
  });
});

describe('one-level child tasks, independent state and exact effort', () => {
  it('distinguishes inherited ownership from explicit null in child idempotency', async () => {
    const req = requirementResponse.parse(
      (
        await f.request(f.member, 'POST', '/requirements', { title: 'Parent ownership' })
      ).json<unknown>(),
    );
    const parent = taskResponse.parse(
      (
        await f.request(f.member, 'POST', '/tasks', {
          title: 'Owned parent',
          requirementId: req.id,
        })
      ).json<unknown>(),
    );
    const key = newId();
    const body = { title: 'Inherited child', parentTaskId: parent.id };
    const inherited = await f.request(f.member, 'POST', '/tasks', body, key);
    expect(inherited.statusCode, inherited.body).toBe(200);
    expect(taskResponse.parse(inherited.json<unknown>()).requirementId).toBe(req.id);
    expect(
      (await f.request(f.member, 'POST', '/tasks', { ...body, requirementId: null }, key))
        .statusCode,
    ).toBe(409);
    const detached = await f.request(f.member, 'POST', '/tasks', {
      ...body,
      title: 'Explicit standalone',
      requirementId: null,
      iterationId: null,
    });
    expect(detached.statusCode, detached.body).toBe(200);
    expect(taskResponse.parse(detached.json<unknown>()).requirementId).toBeNull();
  });
  it('serializes parent deletion against child creation without orphaned or nested records', async () => {
    const parent = taskResponse.parse(
      (await f.request(f.member, 'POST', '/tasks', { title: 'Concurrent parent' })).json<unknown>(),
    );
    const [creation, removal] = await Promise.all([
      f.request(f.member, 'POST', '/tasks', { title: 'Concurrent child', parentTaskId: parent.id }),
      f.request(f.member, 'DELETE', `/tasks/${parent.id}?version=0`),
    ]);
    expect([creation.statusCode, removal.statusCode]).toSatisfy(
      (statuses: number[]) =>
        (statuses[0] === 200 && statuses[1] === 409) ||
        (statuses[0] === 404 && statuses[1] === 204),
    );
    const exists = await f.db.tasks.count({ where: { id: parent.id } });
    const children = await f.db.tasks.count({ where: { parentTaskId: parent.id } });
    expect(children).toBe(exists);
  });
  it('creates children through the normal task policy, rejects nesting and protects parent deletion', async () => {
    const parent = taskResponse.parse(
      (
        await f.request(f.member, 'POST', '/tasks', { title: 'Parent', estimateHours: '10.00' })
      ).json<unknown>(),
    );
    const key = newId(),
      body = { title: 'Child', parentTaskId: parent.id };
    const response = await f.request(f.member, 'POST', '/tasks', body, key);
    expect(response.statusCode, response.body).toBe(200);
    const child = taskResponse.parse(response.json<unknown>());
    expect(child.parentTaskId).toBe(parent.id);
    expect(
      taskResponse.parse((await f.request(f.member, 'POST', '/tasks', body, key)).json<unknown>())
        .id,
    ).toBe(child.id);
    expect(
      (await f.request(f.member, 'POST', '/tasks', { title: 'Nested', parentTaskId: child.id }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await f.request(f.member, 'POST', `/tasks/${child.id}/transition`, {
          version: 0,
          to: 'in_progress',
        })
      ).statusCode,
    ).toBe(200);
    expect((await f.db.tasks.findUniqueOrThrow({ where: { id: parent.id } })).status).toBe('todo');
    expect((await f.request(f.member, 'DELETE', `/tasks/${parent.id}?version=0`)).statusCode).toBe(
      409,
    );
    expect(
      (
        await f.request(f.member, 'PATCH', `/tasks/${child.id}`, {
          version: 1,
          parentTaskId: parent.id,
        })
      ).statusCode,
    ).toBe(400);
    expect((await f.request(f.outsider, 'GET', `/tasks/${parent.id}/children`)).statusCode).toBe(
      404,
    );
  });
  it('aggregates child progress and precise effort without copying it into the parent', async () => {
    const parent = taskResponse.parse(
      (
        await f.request(f.leader, 'POST', '/tasks', {
          title: 'Rollup parent',
          estimateHours: '10.00',
        })
      ).json<unknown>(),
    );
    const first = taskResponse.parse(
      (
        await f.request(f.leader, 'POST', '/tasks', {
          title: 'Done child',
          parentTaskId: parent.id,
          estimateHours: '2.00',
        })
      ).json<unknown>(),
    );
    const second = taskResponse.parse(
      (
        await f.request(f.leader, 'POST', '/tasks', {
          title: 'Cancelled child',
          parentTaskId: parent.id,
          estimateHours: '3.00',
        })
      ).json<unknown>(),
    );
    await f.db.tasks.update({ where: { id: first.id }, data: { status: 'done' } });
    await f.db.tasks.update({ where: { id: second.id }, data: { status: 'cancelled' } });
    for (const [taskId, hours] of [
      [parent.id, '0.50'],
      [first.id, '2.50'],
      [second.id, '1.25'],
    ] as const)
      await f.db.timeEntries.create({
        data: {
          id: newId(),
          tenantId: f.tenantId,
          projectId: f.projectId,
          taskId,
          userId: f.leader.userId,
          workDate: new Date('2026-10-31'),
          hours,
          createdBy: f.leader.userId,
          updatedBy: f.leader.userId,
        },
      });
    const response = await f.request(f.member, 'GET', `/tasks/${parent.id}/children`);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<unknown>()).toMatchObject({
      total: 2,
      completed: 1,
      cancelled: 1,
      estimateHours: '2.00',
      actualHours: '3.75',
      cancelledActualHours: '1.25',
      parentActualHours: '0.50',
    });
    expect(
      (await f.db.tasks.findUniqueOrThrow({ where: { id: parent.id } })).estimateHours?.toFixed(2),
    ).toBe('10.00');
    const aggregate = await f.db.timeEntries.aggregate({
      where: { taskId: { in: [parent.id, first.id, second.id] } },
      _sum: { hours: true },
    });
    expect(aggregate._sum.hours?.toFixed(2)).toBe('4.25');
  });
  it('rejects cross-project parents at the API and foreign-key boundaries, and terminal parents at creation', async () => {
    const projectId = newId(),
      id = newId();
    await f.db.projects.create({
      data: {
        id: projectId,
        tenantId: f.tenantId,
        key: 'SUBOTHER',
        name: 'Foreign parent project',
        leaderId: f.leader.userId,
        createdBy: f.leader.userId,
      },
    });
    await f.db.tasks.create({
      data: {
        id,
        tenantId: f.tenantId,
        projectId,
        code: fixtureCode('T'),
        title: 'Foreign parent',
        priority: 'P2',
        createdBy: f.leader.userId,
      },
    });
    expect(
      (
        await f.request(f.member, 'POST', '/tasks', {
          title: 'Cross-scope child',
          parentTaskId: id,
        })
      ).statusCode,
    ).toBe(404);
    await expect(
      f.db.tasks.create({
        data: {
          id: newId(),
          tenantId: f.tenantId,
          projectId: f.projectId,
          parentTaskId: id,
          code: fixtureCode('T'),
          title: 'Must fail',
          priority: 'P2',
          createdBy: f.leader.userId,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
    const parent = taskResponse.parse(
      (await f.request(f.member, 'POST', '/tasks', { title: 'Terminal parent' })).json<unknown>(),
    );
    await f.db.tasks.update({ where: { id: parent.id }, data: { status: 'done' } });
    expect(
      (
        await f.request(f.member, 'POST', '/tasks', {
          title: 'Blocked child',
          parentTaskId: parent.id,
        })
      ).statusCode,
    ).toBe(409);
  });
});
