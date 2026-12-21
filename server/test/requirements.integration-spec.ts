import { fixtureCode } from './support/business-code.js';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { newId } from '../src/common/utils/id.js';
import * as dto from '../src/modules/requirements/dto/requirements.dto.js';
import { historyResponse } from '../src/modules/work-items/work-item.dto.js';
let f: ScopedFixture;
beforeAll(async () => {
  f = await scopedFixture();
});
afterAll(async () => {
  await f?.cleanup();
});
async function create(extra: object = {}) {
  const r = await f.request(f.member, 'POST', '/requirements', {
    title: 'Requirement',
    descriptionMd: 'Private long Markdown',
    priority: 'P1',
    ...extra,
  });
  expect(r.statusCode, r.body).toBe(200);
  return dto.requirementResponse.parse(r.json<unknown>());
}
describe('requirements basic content APIs', () => {
  it('creates draft unplanned, with real history, assignment notification and safe response', async () => {
    const row = await create({ assigneeId: f.leader.userId });
    expect(row.status).toBe('draft');
    expect(row.iterationId).toBeNull();
    expect(
      await f.db.notifications.count({
        where: { tenantId: f.tenantId, userId: f.leader.userId, documentId: row.id },
      }),
    ).toBe(1);
    const h = await f.request(f.member, 'GET', `/requirements/${row.id}/history`);
    expect(h.statusCode, h.body).toBe(200);
    expect(historyResponse.parse(h.json<unknown>()).items[0]?.toStatus).toBe('draft');
    expect(JSON.stringify(row)).not.toMatch(/password|tokenHash/);
  });
  it('binds cursor to the same filter and returns summaries with exact totals', async () => {
    const before = await f.db.requirements.count({
      where: { tenantId: f.tenantId, projectId: f.projectId, priority: 'P1' },
    });
    await create();
    await create();
    await create();
    const r = await f.request(f.member, 'GET', '/requirements?limit=1&priority=P1');
    expect(r.statusCode, r.body).toBe(200);
    const page = dto.requirementList.parse(r.json<unknown>());
    expect(page.items).toHaveLength(1);
    expect(page.total).toBe(before + 3);
    expect(page.items[0]).not.toHaveProperty('descriptionMd');
    expect(page.pageInfo.nextCursor).not.toBeNull();
    const next = await f.request(
      f.member,
      'GET',
      '/requirements?limit=1&priority=P1&cursor=' + page.pageInfo.nextCursor,
    );
    const data = dto.requirementList.parse(next.json<unknown>());
    expect(data.total).toBe(page.total);
    expect(data.items[0]?.id).not.toBe(page.items[0]?.id);
    expect(
      (
        await f.request(
          f.member,
          'GET',
          '/requirements?priority=P0&cursor=' + page.pageInfo.nextCursor,
        )
      ).statusCode,
    ).toBe(400);
  });
  it('replays same-key creation once and rejects different payloads and protected fields', async () => {
    const key = newId(),
      body = { title: 'Idempotent' };
    const responses = await Promise.all([
      f.request(f.member, 'POST', '/requirements', body, key),
      f.request(f.member, 'POST', '/requirements', body, key),
    ]);
    expect(responses.map((r) => r.statusCode)).toEqual([200, 200]);
    expect(responses[0]?.json()).toEqual(responses[1]?.json());
    expect(
      (await f.request(f.member, 'POST', '/requirements', { title: 'Other' }, key)).statusCode,
    ).toBe(409);
    expect(
      (await f.request(f.member, 'POST', '/requirements', { title: 'Bad', hasCloseSnapshot: true }))
        .statusCode,
    ).toBe(400);
  });
  it('checks assignee, project, tenant and open iteration before persisting', async () => {
    expect(
      (
        await f.request(f.member, 'POST', '/requirements', {
          title: 'Bad',
          assigneeId: f.outsider.userId,
        })
      ).statusCode,
    ).toBe(400);
    expect((await f.request(f.outsider, 'GET', '/requirements')).statusCode).toBe(404);
    expect(
      (await f.request({ ...f.member, tenantId: newId() }, 'GET', '/requirements')).statusCode,
    ).toBe(403);
    const id = newId();
    await f.db.iterations.create({
      data: {
        code: fixtureCode('I'),
        id,
        tenantId: f.tenantId,
        projectId: f.projectId,
        name: 'Closed',
        status: 'published',
        plannedStartDate: new Date('2026-10-01'),
        plannedEndDate: new Date('2026-10-28'),
        createdBy: f.leader.userId,
      },
    });
    expect(
      (await f.request(f.member, 'POST', '/requirements', { title: 'Bad', iterationId: id }))
        .statusCode,
    ).toBe(409);
  });
  it('protects content version atomically and does not create fake status history', async () => {
    const row = await create({ assigneeId: f.leader.userId });
    const rs = await Promise.all([
      f.request(f.member, 'PATCH', '/requirements/' + row.id, { version: 0, title: 'One' }),
      f.request(f.member, 'PATCH', '/requirements/' + row.id, { version: 0, title: 'Two' }),
    ]);
    expect(rs.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const clear = await f.request(f.member, 'PATCH', '/requirements/' + row.id, {
      version: 1,
      descriptionMd: '',
      assigneeId: null,
    });
    expect(clear.statusCode, clear.body).toBe(200);
    expect(dto.requirementUpdateResult.parse(clear.json<unknown>()).descriptionMd).toBe('');
    expect(await f.db.requirementStatusHistory.count({ where: { requirementId: row.id } })).toBe(1);
    expect(
      (
        await f.request(f.member, 'PATCH', '/requirements/' + row.id, {
          version: 2,
          iterationId: null,
        })
      ).statusCode,
    ).toBe(400);
  });
  it('rolls back invalid attachments and rejects archived writes while retaining reads', async () => {
    const before = await f.db.requirements.count({ where: { tenantId: f.tenantId } });
    expect(
      (
        await f.request(f.member, 'POST', '/requirements', {
          title: 'No partial row',
          attachments: { mountIds: [newId()] },
        })
      ).statusCode,
    ).toBe(404);
    expect(await f.db.requirements.count({ where: { tenantId: f.tenantId } })).toBe(before);
    const row = await create();
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
    expect(
      (
        await f.request(f.member, 'PATCH', '/requirements/' + row.id, {
          version: 0,
          title: 'Blocked',
        })
      ).statusCode,
    ).toBe(409);
    expect((await f.request(f.member, 'GET', '/requirements/' + row.id)).statusCode).toBe(200);
  });
});
