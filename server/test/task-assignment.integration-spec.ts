import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { newId } from '../src/common/utils/id.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import { NotificationsService } from '../src/modules/notifications/notifications.service.js';
import { taskResponse, taskWriteResult } from '../src/modules/tasks/dto/tasks.dto.js';
import { scopedFixture, type ScopedFixture } from './support/scoped-fixture.js';

let f: ScopedFixture;
let authorization: string;
beforeAll(async () => {
  f = await scopedFixture();
  const token = await f.app.get(AuthService).issueAccess(f.member, f.tenantId);
  authorization = `Bearer ${token.accessToken}`;
});
afterAll(async () => {
  await f?.cleanup();
});

async function createTask() {
  const response = await f.request(f.member, 'POST', '/tasks', {
    title: 'Assignment regression',
    assigneeId: f.leader.userId,
    descriptionMd: 'Existing content remains unchanged. '.repeat(1000),
  });
  expect(response.statusCode, response.body).toBe(200);
  return taskResponse.parse(response.json<unknown>());
}
function assign(id: string, version: number, assigneeId: string | null) {
  return f.app.inject({
    method: 'PATCH',
    url: `/api/tenants/${f.tenantId}/projects/${f.projectId}/tasks/${id}`,
    headers: { authorization },
    payload: { version, assigneeId },
  });
}

describe('task assignment transaction', () => {
  it('preserves assignment events and measures the same API scenario', async () => {
    const task = await createTask();
    let version = 0;
    const warmup = await assign(task.id, version++, f.member.userId);
    expect(warmup.statusCode, warmup.body).toBe(200);
    const samples: number[] = [];
    const detailSamples: number[] = [];
    const totalSamples: number[] = [];
    const count = process.env.TASK_ASSIGNMENT_BENCHMARK ? 6 : 2;
    for (let index = 0; index < count; index++) {
      const assigneeId = index % 2 === 0 ? f.leader.userId : f.member.userId;
      const start = performance.now();
      const response = await assign(task.id, version++, assigneeId);
      samples.push(performance.now() - start);
      expect(response.statusCode, response.body).toBe(200);
      expect(taskWriteResult.parse(response.json<unknown>())).toMatchObject({
        id: task.id,
        version,
      });
      expect(response.json()).not.toHaveProperty('descriptionMd');
      if (process.env.TASK_ASSIGNMENT_BENCHMARK === 'optimized') {
        const detailStart = performance.now();
        const detail = await f.app.inject({
          method: 'GET',
          url: `/api/tenants/${f.tenantId}/projects/${f.projectId}/tasks/${task.id}`,
          headers: { authorization },
        });
        detailSamples.push(performance.now() - detailStart);
        totalSamples.push(performance.now() - start);
        expect(detail.statusCode, detail.body).toBe(200);
        expect(taskResponse.parse(detail.json<unknown>()).assignee?.id).toBe(assigneeId);
      }
      expect((await f.db.tasks.findUniqueOrThrow({ where: { id: task.id } })).assigneeId).toBe(
        assigneeId,
      );
    }
    const notifications = await f.db.notifications.findMany({
      where: { tenantId: f.tenantId, documentId: task.id },
    });
    expect(notifications).toHaveLength(count + 2);
    expect(notifications.every((row) => row.userId === f.leader.userId)).toBe(true);
    expect(new Set(notifications.map((row) => row.dedupeKey)).size).toBe(count + 2);
    const stored = await f.db.tasks.findUniqueOrThrow({ where: { id: task.id } });
    expect(stored.descriptionMd).toBe(task.descriptionMd);
    expect(
      await f.db.auditLogs.count({
        where: { tenantId: f.tenantId, objectId: task.id, action: 'task.update' },
      }),
    ).toBe(count + 1);
    if (process.env.TASK_ASSIGNMENT_BENCHMARK) {
      samples.sort((a, b) => a - b);
      detailSamples.sort((a, b) => a - b);
      totalSamples.sort((a, b) => a - b);
      console.info('task-assignment-benchmark', {
        phase: process.env.TASK_ASSIGNMENT_BENCHMARK,
        samples: count,
        medianMs: samples[Math.floor(count / 2)],
        minMs: samples[0],
        maxMs: samples.at(-1),
        detailMedianMs: detailSamples[Math.floor(count / 2)],
        totalMedianMs: totalSamples[Math.floor(count / 2)],
      });
    }
  });

  it('keeps personal notification preferences above tenant defaults', async () => {
    const task = await createTask();
    await f.db.tenantSettings.update({
      where: { tenantId: f.tenantId },
      data: { notificationDefaults: { task_assigned: false } },
    });
    await f.db.notificationPreferences.create({
      data: {
        id: newId(),
        tenantId: f.tenantId,
        userId: f.leader.userId,
        type: 'task_assigned',
        enabled: true,
      },
    });
    try {
      expect((await assign(task.id, 0, f.member.userId)).statusCode).toBe(200);
      expect(await f.db.notifications.count({ where: { documentId: task.id } })).toBe(2);
      await f.db.tenantSettings.update({
        where: { tenantId: f.tenantId },
        data: { notificationDefaults: { task_assigned: true } },
      });
      await f.db.notificationPreferences.updateMany({
        where: { tenantId: f.tenantId, userId: f.leader.userId },
        data: { enabled: false },
      });
      expect((await assign(task.id, 1, f.leader.userId)).statusCode).toBe(200);
      expect(await f.db.notifications.count({ where: { documentId: task.id } })).toBe(2);
      await f.db.notificationPreferences.deleteMany({ where: { tenantId: f.tenantId } });
      const cleared = await assign(task.id, 2, null);
      expect(cleared.statusCode, cleared.body).toBe(200);
      expect(taskWriteResult.parse(cleared.json<unknown>()).assignee).toBeNull();
      expect(await f.db.notifications.count({ where: { documentId: task.id } })).toBe(3);
    } finally {
      await f.db.notificationPreferences.deleteMany({ where: { tenantId: f.tenantId } });
      await f.db.tenantSettings.update({
        where: { tenantId: f.tenantId },
        data: { notificationDefaults: {} },
      });
    }
  });

  it('rejects unavailable assignees and permits only one same-version update', async () => {
    const task = await createTask();
    expect((await assign(task.id, 0, f.outsider.userId)).statusCode).toBe(400);
    const responses = await Promise.all([
      assign(task.id, 0, f.member.userId),
      assign(task.id, 0, null),
    ]);
    expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 409]);
    expect(
      await f.db.auditLogs.count({
        where: { tenantId: f.tenantId, objectId: task.id, action: 'task.update' },
      }),
    ).toBe(1);
  });

  it('rejects archived writes and rolls back when notification persistence fails', async () => {
    const task = await createTask();
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
    try {
      expect((await assign(task.id, 0, f.member.userId)).statusCode).toBe(409);
    } finally {
      await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'active' } });
    }
    const notifications = f.app.get(NotificationsService);
    const emit = notifications.emitTaskAssignment.bind(notifications);
    const failure = vi
      .spyOn(notifications, 'emitTaskAssignment')
      .mockImplementationOnce(async (...args) => {
        await emit(...args);
        throw new Error('Failure after notification persistence');
      });
    try {
      expect((await assign(task.id, 0, f.member.userId)).statusCode).toBe(500);
    } finally {
      failure.mockRestore();
    }
    expect(await f.db.tasks.findUniqueOrThrow({ where: { id: task.id } })).toMatchObject({
      version: 0,
      assigneeId: f.leader.userId,
    });
    expect(
      await f.db.auditLogs.count({ where: { objectId: task.id, action: 'task.update' } }),
    ).toBe(0);
    expect(await f.db.notifications.count({ where: { documentId: task.id } })).toBe(1);
  });

  it('serializes reassignment with target-member removal without leaving an unavailable assignee', async () => {
    await f.db.projectMembers.create({
      data: {
        id: newId(),
        tenantId: f.tenantId,
        projectId: f.projectId,
        userId: f.outsider.userId,
        role: 'member',
        joinedAt: new Date(),
      },
    });
    const task = await createTask();
    const notifications = f.app.get(NotificationsService);
    const emit = notifications.emitTaskAssignment.bind(notifications);
    let entered = () => {};
    let resume = () => {};
    const atNotification = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const released = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const gate = vi
      .spyOn(notifications, 'emitTaskAssignment')
      .mockImplementationOnce(async (...args) => {
        entered();
        await released;
        return emit(...args);
      });
    const changing = assign(task.id, 0, f.outsider.userId);
    let removal: ReturnType<ScopedFixture['request']> | undefined;
    try {
      await Promise.race([
        atNotification,
        changing.then((response) => {
          throw new Error(`Assignment ended before notification: ${response.statusCode}`);
        }),
      ]);
      let removed = false;
      removal = f
        .request(f.leader, 'DELETE', `/members/${f.outsider.userId}?confirmUnassign=true`)
        .then((response) => {
          removed = true;
          return response;
        });
      await new Promise((resolve) => setTimeout(resolve, 75));
      expect(removed).toBe(false);
      resume();
      const changed = await changing;
      expect(changed.statusCode, changed.body).toBe(200);
      const removedResponse = await removal;
      expect(removedResponse.statusCode, removedResponse.body).toBe(204);
      expect(await f.db.tasks.findUniqueOrThrow({ where: { id: task.id } })).toMatchObject({
        assigneeId: null,
        version: 2,
      });
    } finally {
      resume();
      gate.mockRestore();
      await changing;
      await removal;
    }
  });
});
