import { afterAll, beforeAll, expect, it } from 'vitest';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { taskList, taskResponse } from '../src/modules/tasks/dto/tasks.dto.js';
import { labelResponse } from '../src/modules/labels/labels.dto.js';
let f: ScopedFixture;
beforeAll(async () => {
  f = await scopedFixture();
});
afterAll(async () => {
  if (f) await f.cleanup();
});
it('paginates a board column with exact shared filters and binds the cursor to that state', async () => {
  const label = labelResponse.parse(
    (
      await f.request(f.leader, 'POST', '/labels', { name: 'Board', color: 'blue' })
    ).json<unknown>(),
  );
  for (let n = 0; n < 3; n++)
    expect(
      (
        await f.request(f.member, 'POST', '/tasks', {
          title: `Board ${n}`,
          priority: 'P1',
          labelIds: [label.id],
        })
      ).statusCode,
    ).toBe(201);
  await f.request(f.member, 'POST', '/tasks', {
    title: 'Outside priority',
    priority: 'P2',
    labelIds: [label.id],
  });
  await f.request(f.member, 'POST', '/tasks', { title: 'Outside label', priority: 'P1' });
  const filter = `priority=P1&labelId=${label.id}&unassigned=true&unplanned=true&limit=2`;
  const first = taskList.parse(
    (await f.request(f.member, 'GET', `/tasks?status=todo&${filter}`)).json<unknown>(),
  );
  expect(first.total).toBe(3);
  expect(first.items).toHaveLength(2);
  expect(first.pageInfo.hasMore).toBe(true);
  const cursor = first.pageInfo.nextCursor;
  if (!cursor) throw new Error('Missing next cursor');
  const second = taskList.parse(
    (
      await f.request(
        f.member,
        'GET',
        `/tasks?status=todo&${filter}&cursor=${encodeURIComponent(cursor)}`,
      )
    ).json<unknown>(),
  );
  expect(second.total).toBe(3);
  expect(second.items).toHaveLength(1);
  expect(new Set([...first.items, ...second.items].map((item) => item.id)).size).toBe(3);
  expect(
    (
      await f.request(
        f.member,
        'GET',
        `/tasks?status=in_progress&${filter}&cursor=${encodeURIComponent(cursor)}`,
      )
    ).statusCode,
  ).toBe(400);
  expect((await f.request(f.outsider, 'GET', `/tasks?status=todo&${filter}`)).statusCode).toBe(404);
});
it('keeps board state changes versioned and idempotent, with blocking reasons and explicit terminal reopening', async () => {
  const row = taskResponse.parse(
    (await f.request(f.member, 'POST', '/tasks', { title: 'Board actions' })).json<unknown>(),
  );
  expect(
    (
      await f.request(f.member, 'POST', `/tasks/${row.id}/transition`, {
        version: 0,
        to: 'blocked',
      })
    ).statusCode,
  ).toBe(400);
  expect(
    (
      await f.request(f.member, 'POST', `/tasks/${row.id}/transition`, {
        version: 0,
        to: 'blocked',
        blockedReason: 'Waiting on API',
      })
    ).statusCode,
  ).toBe(200);
  expect(
    (await f.request(f.member, 'POST', `/tasks/${row.id}/transition`, { version: 0, to: 'done' }))
      .statusCode,
  ).toBe(409);
  expect(
    (await f.request(f.member, 'POST', `/tasks/${row.id}/transition`, { version: 1, to: 'done' }))
      .statusCode,
  ).toBe(200);
  expect(
    (await f.request(f.member, 'POST', `/tasks/${row.id}/transition`, { version: 2, to: 'todo' }))
      .statusCode,
  ).toBe(409);
  expect(
    (await f.request(f.member, 'POST', `/tasks/${row.id}/reopen`, { version: 2, confirm: true }))
      .statusCode,
  ).toBe(200);
  expect(
    (await f.request(f.member, 'POST', `/tasks/${row.id}/cancel`, { version: 3, confirm: true }))
      .statusCode,
  ).toBe(200);
  const columns = await Promise.all(
    ['todo', 'in_progress', 'blocked', 'done'].map(async (status) =>
      taskList.parse((await f.request(f.member, 'GET', `/tasks?status=${status}`)).json<unknown>()),
    ),
  );
  expect(columns.flatMap((column) => column.items).some((item) => item.id === row.id)).toBe(false);
  const cancelled = taskList.parse(
    (await f.request(f.member, 'GET', '/tasks?status=cancelled')).json<unknown>(),
  );
  expect(cancelled.items.some((item) => item.id === row.id)).toBe(true);
  expect(await f.db.taskStatusHistory.count({ where: { taskId: row.id } })).toBe(5);
});
it('allows archive reads while rejecting state writes atomically', async () => {
  const row = taskResponse.parse(
    (await f.request(f.member, 'POST', '/tasks', { title: 'Read-only board' })).json<unknown>(),
  );
  await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
  try {
    expect((await f.request(f.member, 'GET', '/tasks?status=todo')).statusCode).toBe(200);
    expect(
      (
        await f.request(f.member, 'POST', `/tasks/${row.id}/transition`, {
          version: 0,
          to: 'in_progress',
        })
      ).statusCode,
    ).toBe(409);
    expect(await f.db.tasks.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({
      status: 'todo',
      version: 0,
    });
  } finally {
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'active' } });
  }
});
