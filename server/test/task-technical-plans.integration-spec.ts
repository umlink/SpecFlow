import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { rawJson } from './support/envelope.js';
import { fixtureCode } from './support/business-code.js';
import { newId } from '../src/common/utils/id.js';
import {
  technicalPlanResponse,
  requirementPlansResponse,
} from '../src/modules/tasks/dto/task-technical-plans.dto.js';
import { DeveloperTokensService } from '../src/modules/developer-access/developer-tokens.service.js';
import { sessionResponse } from '../src/modules/developer-access/developer-rest.dto.js';
import { requirementResponse } from '../src/modules/requirements/dto/requirements.dto.js';
import { sourceSnapshotResponse } from '../src/modules/requirements/dto/requirement-changes.dto.js';
let f: ScopedFixture, access: string;
beforeAll(async () => {
  f = await scopedFixture();
  await f.db.tenantSettings.update({
    where: { tenantId: f.tenantId },
    data: { developerAccessEnabled: true },
  });
  const pat = await f.app
    .get(DeveloperTokensService)
    .create(f.member, f.tenantId, { name: 'Task plans' });
  const res = await f.app.inject({
    method: 'POST',
    url: '/api/developer/token',
    headers: { authorization: `Bearer ${pat.token}` },
    payload: {},
  });
  access = z.object({ data: sessionResponse }).parse(rawJson<unknown>(res)).data.accessToken;
});
afterAll(async () => {
  if (f) {
    await f.db.personalAccessTokens.deleteMany({ where: { tenantId: f.tenantId } });
    await f.cleanup();
  }
});
async function task(linked = false) {
  const requirementId = linked ? newId() : null;
  if (requirementId)
    await f.db.requirements.create({
      data: {
        id: requirementId,
        tenantId: f.tenantId,
        projectId: f.projectId,
        code: fixtureCode('R'),
        title: 'Req',
        priority: 'P2',
        createdBy: f.member.userId,
      },
    });
  return f.db.tasks.create({
    data: {
      id: newId(),
      tenantId: f.tenantId,
      projectId: f.projectId,
      code: fixtureCode('T'),
      title: 'Task',
      descriptionMd: 'Do it',
      priority: 'P2',
      assigneeId: f.member.userId,
      createdBy: f.member.userId,
      requirementId,
    },
  });
}
async function read(id: string) {
  const r = await f.request(f.member, 'GET', `/tasks/${id}/technical-plan`);
  expect(r.statusCode, r.body).toBe(200);
  return technicalPlanResponse.parse(r.json<unknown>());
}
async function save(id: string, extra = {}) {
  const p = await read(id);
  return f.request(f.member, 'POST', `/tasks/${id}/technical-plan`, {
    version: p.taskVersion,
    contextHash: p.contextHash,
    bodyMd: '# Plan\n\nImplement and verify.',
    ...extra,
  });
}
async function post(path: string, payload: object) {
  return f.app.inject({
    method: 'POST',
    url: `/api/developer/${path}`,
    headers: { authorization: `Bearer ${access}` },
    payload,
  });
}
describe('independent task technical plans', () => {
  it('saves one Markdown per task, reads it through requirement aggregation and pages without duplication', async () => {
    const t = await task(true);
    const other = await task();
    await f.db.tasks.update({ where: { id: other.id }, data: { requirementId: t.requirementId } });
    expect((await read(t.id)).status).toBe('missing');
    const saved = await save(t.id);
    expect(saved.statusCode, saved.body).toBe(200);
    const current = await read(t.id);
    expect(current.bodyMd).toContain('Implement');
    expect(technicalPlanResponse.parse(saved.json<unknown>())).toEqual(current);
    expect((await read(other.id)).status).toBe('missing');
    const r = await f.request(
      f.member,
      'GET',
      `/requirements/${t.requirementId}/task-plans?limit=1`,
    );
    const page = requirementPlansResponse.parse(r.json<unknown>());
    expect(page.total).toBe(2);
    expect(page.missing).toBe(1);
    expect(page.pageInfo.hasMore).toBe(true);
    const next = await f.request(
      f.member,
      'GET',
      `/requirements/${t.requirementId}/task-plans?limit=1&cursor=${page.pageInfo.nextCursor}`,
    );
    const p2 = requirementPlansResponse.parse(next.json<unknown>());
    expect(p2.items[0]?.id).not.toBe(page.items[0]?.id);
    expect(p2.pageInfo.hasMore).toBe(false);
  });
  it('marks source content stale, but ignores assignment/status/priority versions', async () => {
    const t = await task(true);
    expect((await save(t.id)).statusCode).toBe(200);
    await f.db.tasks.update({
      where: { id: t.id },
      data: {
        status: 'in_progress',
        priority: 'P0',
        assigneeId: f.leader.userId,
        version: { increment: 1 },
      },
    });
    expect((await read(t.id)).status).toBe('ready');
    await f.db.requirements.update({
      where: { id: t.requirementId ?? '' },
      data: { acceptanceCriteriaMd: 'Changed' },
    });
    expect((await read(t.id)).status).toBe('stale');
    expect((await save(t.id)).statusCode).toBe(200);
    await f.db.requirements.update({
      where: { id: t.requirementId ?? '' },
      data: { prdVersion: { increment: 1 } },
    });
    expect((await read(t.id)).status).toBe('stale');
  });
  it('uses confirmed clarification decisions in new snapshots and invalidates existing plans', async () => {
    const t = await task(true);
    const requirementId = t.requirementId;
    if (!requirementId) throw new Error('Missing linked requirement');
    expect((await save(t.id)).statusCode).toBe(200);
    const path = `/requirements/${requirementId}`;
    const raised = await f.request(f.member, 'PATCH', path, {
      version: 0,
      clarification: { action: 'raise', source: 'testing', question: '是否接受空值？' },
    });
    expect(raised.statusCode, raised.body).toBe(200);
    expect((await read(t.id)).status).toBe('ready');

    const detail = await f.request(f.member, 'GET', path);
    const item = requirementResponse.parse(detail.json<unknown>()).clarifications?.[0];
    if (!item) throw new Error('Missing clarification');
    const snapshot = async (snapshotId?: string) => {
      const response = await post('requirements/sources/query', {
        projectId: f.projectId,
        requirementId,
        snapshotId,
      });
      expect(response.statusCode, response.body).toBe(200);
      return sourceSnapshotResponse.parse(response.json<unknown>());
    };
    const prior = await snapshot();
    const decision = '必填，拒绝空值。';
    const confirmed = await f.request(f.member, 'PATCH', path, {
      version: 1,
      clarification: { action: 'confirm', id: item.id, decision, prdVersion: 0 },
    });
    expect(confirmed.statusCode, confirmed.body).toBe(200);
    expect((await read(t.id)).status).toBe('stale');
    const current = await snapshot();
    expect(current.contentHash).not.toBe(prior.contentHash);
    expect(current.requirement?.confirmedClarifications).toEqual([
      { id: item.id, question: item.question, decision },
    ]);
    expect((await snapshot(prior.snapshotId)).requirement).toEqual(prior.requirement);
  });
  it('rejects stale versions/context, scopes, terminal writes and attachment references', async () => {
    const t = await task();
    const p = await read(t.id);
    await f.db.tasks.update({ where: { id: t.id }, data: { descriptionMd: 'Changed' } });
    expect(
      (
        await f.request(f.member, 'POST', `/tasks/${t.id}/technical-plan`, {
          version: 0,
          contextHash: p.contextHash,
          bodyMd: 'Old plan',
        })
      ).statusCode,
    ).toBe(409);
    expect((await save(t.id, { version: 9 })).statusCode).toBe(409);
    expect((await save(t.id, { bodyMd: `![x](aiflow-attachment:${newId()})` })).statusCode).toBe(
      400,
    );
    expect((await f.request(f.outsider, 'GET', `/tasks/${t.id}/technical-plan`)).statusCode).toBe(
      404,
    );
    expect((await f.request(f.member, 'GET', `/tasks/${newId()}/technical-plan`)).statusCode).toBe(
      404,
    );
    await f.db.tasks.update({ where: { id: t.id }, data: { status: 'done' } });
    expect((await save(t.id)).statusCode).toBe(409);
  });
  it('serializes competing same-version saves, replays one key and cascades on deletion', async () => {
    const t = await task(),
      p = await read(t.id),
      key = newId();
    const body = { version: 0, contextHash: p.contextHash, bodyMd: '# Original' };
    const writes = await Promise.all([
      f.request(f.member, 'POST', `/tasks/${t.id}/technical-plan`, body, key),
      f.request(f.member, 'POST', `/tasks/${t.id}/technical-plan`, {
        ...body,
        bodyMd: 'Competing',
      }),
    ]);
    expect(writes.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const current = await read(t.id);
    expect(current.revision).toBe(1);
    if (writes[0]?.statusCode === 200) {
      const replay = await f.request(f.member, 'POST', `/tasks/${t.id}/technical-plan`, body, key);
      expect(replay.statusCode).toBe(200);
      expect((await read(t.id)).revision).toBe(1);
    }
    await f.db.tasks.delete({ where: { id: t.id } });
    expect(await f.db.taskTechnicalPlans.count({ where: { taskId: t.id } })).toBe(0);
  });
  it('requires a ready plan for REST start, permits only current assignee and blocks archived writes', async () => {
    const t = await task();
    const state = {
      projectId: f.projectId,
      taskId: t.id,
      expectedVersion: 0,
      requirementVersion: null,
      sources: [],
      to: 'in_progress',
      idempotencyKey: newId(),
    };
    expect((await post('tasks/state', state)).statusCode).toBe(409);
    const p = await read(t.id);
    const payload = {
      projectId: f.projectId,
      taskId: t.id,
      version: p.taskVersion,
      contextHash: p.contextHash,
      bodyMd: '# REST plan',
      idempotencyKey: newId(),
    };
    expect((await post('tasks/technical-plan', payload)).statusCode).toBe(200);
    expect((await post('tasks/technical-plan', payload)).statusCode).toBe(200);
    const start = await post('tasks/state', {
      ...state,
      expectedVersion: 1,
      idempotencyKey: newId(),
    });
    expect(start.statusCode, start.body).toBe(200);
    await f.db.tasks.update({ where: { id: t.id }, data: { descriptionMd: 'Changed after plan' } });
    expect(
      (await post('tasks/state', { ...state, expectedVersion: 2, idempotencyKey: newId() }))
        .statusCode,
    ).toBe(409);
    await f.db.tasks.update({ where: { id: t.id }, data: { assigneeId: f.leader.userId } });
    expect(
      (await post('tasks/technical-plan', { ...payload, version: 2, idempotencyKey: newId() }))
        .statusCode,
    ).toBe(403);
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
    expect((await save(t.id)).statusCode).toBe(409);
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'active' } });
  });
});
