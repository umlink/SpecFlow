import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { newId } from '../src/common/utils/id.js';
import { taskResponse } from '../src/modules/tasks/dto/tasks.dto.js';
import { requirementResponse } from '../src/modules/requirements/dto/requirements.dto.js';
import { fixtureCode } from './support/business-code.js';
let f: ScopedFixture;
beforeAll(async () => {
  f = await scopedFixture();
});
afterAll(async () => {
  if (f) await f.cleanup();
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
