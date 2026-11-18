import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Readable } from 'node:stream';
import ExcelJS from 'exceljs';
import { newId } from '../src/common/utils/id.js';
import { calendarDate } from '../src/common/utils/calendar.js';
import { AttachmentsService } from '../src/modules/attachments/attachments.service.js';
import { IdempotencyRetentionService } from '../src/modules/jobs/idempotency-retention.service.js';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { fixtureCode } from './support/business-code.js';

let f: ScopedFixture;
const iterationId = newId(),
  taskId = newId();
beforeAll(async () => {
  f = await scopedFixture();
  await f.db.iterations.create({
    data: {
      id: iterationId,
      tenantId: f.tenantId,
      projectId: f.projectId,
      code: fixtureCode('I'),
      name: 'Replay target',
      plannedStartDate: calendarDate('2026-10-01'),
      plannedEndDate: calendarDate('2026-11-01'),
      createdBy: f.leader.userId,
    },
  });
  await f.db.tasks.create({
    data: {
      id: taskId,
      tenantId: f.tenantId,
      projectId: f.projectId,
      code: fixtureCode('T'),
      title: 'Export task',
      priority: 'P2',
      createdBy: f.leader.userId,
    },
  });
});
afterAll(async () => {
  await f?.cleanup();
});

async function workbookIds(query: string) {
  const response = await f.request(f.leader, 'GET', `/exports/time-entries.xlsx?limit=1&${query}`);
  expect(response.statusCode, response.body).toBe(200);
  const book = new ExcelJS.Workbook();
  await book.xlsx.read(Readable.from([response.rawPayload]));
  const sheet = book.getWorksheet(1);
  if (!sheet) throw new Error('Missing worksheet');
  const ids: string[] = [];
  sheet.eachRow((row, index) => {
    if (index > 1) {
      const id = row.getCell(1).value;
      if (typeof id !== 'string') throw new Error('Invalid ID');
      ids.push(id);
    }
  });
  return ids.sort();
}
describe('verified review fixes with real auth, HTTP and MySQL', () => {
  it('exports non-task, task and user/date combinations with list parity across batches', async () => {
    const ids = [newId(), newId(), newId()];
    for (const [index, id] of ids.entries()) {
      const userId = index === 2 ? f.leader.userId : f.member.userId;
      await f.db.timeEntries.create({
        data: {
          id,
          tenantId: f.tenantId,
          projectId: f.projectId,
          taskId: index === 0 ? taskId : null,
          userId,
          workDate: calendarDate('2026-10-01'),
          hours: '1.00',
          createdBy: userId,
          updatedBy: userId,
        },
      });
    }
    for (const suffix of [
      '',
      'nonTask=true',
      'nonTask=false',
      `taskId=${taskId}`,
      `nonTask=true&userId=${f.member.userId}`,
      `nonTask=true&userId=${f.outsider.userId}`,
    ]) {
      const query = 'startDate=2026-10-01&endDate=2026-10-02&' + suffix;
      const list = await f.request(f.leader, 'GET', '/time-entries?limit=100&' + query);
      expect(list.statusCode, list.body).toBe(200);
      const data = list.json<{ items: { id: string }[]; total: number }>();
      expect(await workbookIds(query), suffix).toEqual(data.items.map((row) => row.id).sort());
    }
    const response = await f.request(
      f.member,
      'GET',
      '/exports/time-entries.xlsx?startDate=2026-10-01&endDate=2026-10-02&nonTask=true',
    );
    expect(response.statusCode).toBe(403);
  });

  it('replays an authorized successful requirement create after its target closes and assignee leaves', async () => {
    const key = newId();
    const body = { title: 'Stable requirement replay', iterationId, assigneeId: f.member.userId };
    const first = await f.request(f.leader, 'POST', '/requirements', body, key);
    expect(first.statusCode, first.body).toBe(200);
    const created = first.json<{ id: string }>();
    await f.db.iterations.update({ where: { id: iterationId }, data: { status: 'published' } });
    await f.db.projectMembers.updateMany({
      where: { tenantId: f.tenantId, projectId: f.projectId, userId: f.member.userId },
      data: { status: 'removed' },
    });
    const replay = await f.request(f.leader, 'POST', '/requirements', body, key);
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json<{ id: string }>().id).toBe(created.id);
    expect(
      await f.db.requirements.count({ where: { tenantId: f.tenantId, title: body.title } }),
    ).toBe(1);
    expect(
      (await f.request(f.leader, 'POST', '/requirements', { ...body, title: 'Changed input' }, key))
        .statusCode,
    ).toBe(409);
    expect((await f.request(f.leader, 'POST', '/requirements', body, newId())).statusCode).toBe(
      400,
    );
    expect((await f.request(f.outsider, 'POST', '/requirements', body, key)).statusCode).toBe(404);
    await f.db.projectMembers.updateMany({
      where: { tenantId: f.tenantId, projectId: f.projectId, userId: f.member.userId },
      data: { status: 'active' },
    });
  });

  it('rejects unlink and reference synchronization on a completed iteration without changing references or versions', async () => {
    const attachmentId = newId(),
      referenceId = newId();
    await f.db.attachments.create({
      data: {
        id: attachmentId,
        tenantId: f.tenantId,
        projectId: f.projectId,
        uploaderId: f.leader.userId,
        storageKey: 'test/' + attachmentId,
        originalName: 'readonly.txt',
        mimeType: 'text/plain',
        sizeBytes: 1n,
        status: 'active',
        uploadCompletedAt: new Date(),
      },
    });
    await f.db.attachmentReferences.create({
      data: {
        id: referenceId,
        tenantId: f.tenantId,
        projectId: f.projectId,
        attachmentId,
        documentType: 'iteration',
        documentId: iterationId,
        referenceType: 'mount',
        createdBy: f.leader.userId,
      },
    });
    const unlink = await f.request(
      f.leader,
      'DELETE',
      `/attachment-references/${referenceId}?version=0`,
    );
    expect(unlink.statusCode, unlink.body).toBe(409);
    await expect(
      f.db.$transaction((tx) =>
        f.app.get(AttachmentsService).syncReferences(
          tx,
          f.leader,
          {
            tenantId: f.tenantId,
            projectId: f.projectId,
            documentType: 'iteration',
            documentId: iterationId,
          },
          { mountIds: [], markdown: '' },
        ),
      ),
    ).rejects.toMatchObject({ response: { code: 'STATE_CONFLICT' } });
    expect(await f.db.attachmentReferences.count({ where: { id: referenceId } })).toBe(1);
    expect((await f.db.iterations.findUniqueOrThrow({ where: { id: iterationId } })).version).toBe(
      0,
    );
    expect(
      (await f.request(f.member, 'DELETE', `/attachment-references/${referenceId}?version=0`))
        .statusCode,
    ).toBe(403);
    await f.db.iterations.update({ where: { id: iterationId }, data: { status: 'active' } });
    expect(
      (await f.request(f.leader, 'DELETE', `/attachment-references/${referenceId}?version=0`))
        .statusCode,
    ).toBe(204);
  });

  it('replays a requirement iteration move even after the destination has published', async () => {
    await f.db.iterations.update({
      where: { id: iterationId },
      data: { status: 'in_development' },
    });
    const created = await f.request(f.leader, 'POST', '/requirements', {
      title: 'Replay moved requirement',
    });
    expect(created.statusCode, created.body).toBe(200);
    const id = created.json<{ id: string }>().id,
      key = newId();
    const body = { iterationId, version: 0 };
    const first = await f.request(
      f.leader,
      'POST',
      `/requirements/${id}/move-iteration`,
      body,
      key,
    );
    expect(first.statusCode, first.body).toBe(200);
    await f.db.iterations.update({ where: { id: iterationId }, data: { status: 'published' } });
    const replay = await f.request(
      f.leader,
      'POST',
      `/requirements/${id}/move-iteration`,
      body,
      key,
    );
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json<{ version: number }>().version).toBe(
      first.json<{ version: number }>().version,
    );
    expect(
      (
        await f.request(
          f.leader,
          'POST',
          `/requirements/${id}/move-iteration`,
          { iterationId, version: 1 },
          newId(),
        )
      ).statusCode,
    ).toBe(409);
  });

  it('cleans expired idempotency responses in bounded pages while retaining live keys', async () => {
    const before = new Date(),
      round = newId();
    const expired = Array.from({ length: 1001 }, () => newId()),
      live = newId();
    await f.db.idempotencyKeys.createMany({
      data: [...expired, live].map((id) => ({
        id,
        tenantId: f.tenantId,
        userId: f.leader.userId,
        scope: 'review.cleanup',
        key: id,
        requestHash: '0'.repeat(64),
        status: 'success',
        responseJson: { ok: true },
        expiresAt: new Date(before.getTime() + (id === live ? 86400000 : -1000)),
      })),
    });
    const handler = f.app.get(IdempotencyRetentionService).handler();
    const context = { id: newId(), runToken: newId(), signal: new AbortController().signal };
    const first = await handler.run({ before: before.toISOString(), round, page: 0 }, context);
    if (!first) throw new Error('Expected cleanup commit');
    await f.db.$transaction(first);
    expect(await f.db.idempotencyKeys.count({ where: { id: { in: expired } } })).toBe(1);
    const next = await f.db.jobs.findUniqueOrThrow({
      where: { dedupeKey: 'idempotency.retention.' + round + '.1' },
    });
    try {
      const second = await handler.run(next.payloadJson, context);
      if (!second) throw new Error('Expected second cleanup commit');
      await f.db.$transaction(second);
      expect(await f.db.idempotencyKeys.count({ where: { id: { in: expired } } })).toBe(0);
      expect(await f.db.idempotencyKeys.count({ where: { id: live } })).toBe(1);
    } finally {
      await f.db.jobs.delete({ where: { id: next.id } });
    }
  });
});
