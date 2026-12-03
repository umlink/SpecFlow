import { createHash, randomBytes } from 'node:crypto';
import { NotificationsService } from '../src/modules/notifications/notifications.service.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { fixtureCode } from './support/business-code.js';
import { newId } from '../src/common/utils/id.js';
import { DeveloperTokensService } from '../src/modules/developer-access/developer-tokens.service.js';
import { DefectsService } from '../src/modules/defects/defects.service.js';
import { defectResponse } from '../src/modules/defects/dto/defects.dto.js';
import {
  developerDefectContextResponse,
  myDefectsResponse,
} from '../src/modules/developer-access/developer-defects.dto.js';

let f: ScopedFixture,
  other: ScopedFixture,
  token: string,
  pat: string,
  second: string,
  project2: string;
async function post(path: string, body: object = {}, bearer = token) {
  return f.app.inject({
    method: 'POST',
    url: '/api/developer/defects/' + path,
    headers: { authorization: 'Bearer ' + bearer },
    payload: body,
  });
}
async function exchange(bearer: string) {
  const response = await f.app.inject({
    method: 'POST',
    url: '/api/developer/token',
    headers: { authorization: 'Bearer ' + bearer },
    payload: {},
  });
  expect(response.statusCode, response.body).toBe(200);
  return z.object({ accessToken: z.string() }).parse(response.json<unknown>()).accessToken;
}
async function create(projectId = f.projectId, assigneeId = f.member.userId, status = 'reported') {
  return f.db.defects.create({
    data: {
      id: newId(),
      code: fixtureCode('D'),
      tenantId: f.tenantId,
      projectId,
      title: 'Repairable defect',
      reporterId: f.member.userId,
      assigneeId,
      createdBy: f.member.userId,
      status,
      descriptionMd:
        '### 1. 复现步骤\n\n点击保存\n\n### 2. 实际结果\n\n请求失败\n\n### 3. 期望结果\n\n保存成功\n\n### 4. 环境信息\n\ntest',
    },
  });
}
function state(id: string, extra: object = {}) {
  return {
    projectId: f.projectId,
    defectId: id,
    version: 0,
    to: 'in_progress',
    idempotencyKey: newId(),
    ...extra,
  };
}
function fix(id: string, extra: object = {}) {
  return {
    projectId: f.projectId,
    defectId: id,
    version: 1,
    result: 'fix_available',
    summaryMd: '保存恢复并验证',
    checks: [{ name: 'Save regression', status: 'passed', details: '实际执行成功' }],
    idempotencyKey: newId(),
    ...extra,
  };
}
beforeAll(async () => {
  f = await scopedFixture(undefined);
  other = await scopedFixture(undefined);
  await f.db.tenantSettings.update({
    where: { tenantId: f.tenantId },
    data: { developerAccessEnabled: true },
  });
  const tokens = f.app.get(DeveloperTokensService);
  pat = (await tokens.create(f.member, f.tenantId, { name: 'SpecFlow bugs' })).token;
  token = await exchange(pat);
  // Historical installations can already have multiple PATs. Keep that fixture
  // to verify identity isolation without bypassing the new creation limit.
  const legacy = 'afp_' + randomBytes(32).toString('base64url');
  const original = await f.db.personalAccessTokens.findFirstOrThrow({
    where: { tenantId: f.tenantId, userId: f.member.userId },
  });
  await f.db.personalAccessTokens.create({
    data: {
      ...original,
      id: newId(),
      name: 'Legacy connection',
      tokenHash: createHash('sha256').update(legacy).digest('hex'),
      tokenValue: legacy,
      tokenPrefix: legacy.slice(0, 12),
    },
  });
  second = await exchange(legacy);
  project2 = newId();
  await f.db.projects.create({
    data: {
      id: project2,
      tenantId: f.tenantId,
      key: 'BUGSECOND',
      name: 'Second project',
      leaderId: f.leader.userId,
      createdBy: f.leader.userId,
    },
  });
  await f.db.projectMembers.create({
    data: {
      id: newId(),
      tenantId: f.tenantId,
      projectId: project2,
      userId: f.member.userId,
      role: 'member',
      joinedAt: new Date(),
    },
  });
});
afterAll(async () => {
  if (f) {
    await f.db.personalAccessTokens.deleteMany({ where: { tenantId: f.tenantId } });
    await f.cleanup();
  }
  await other?.cleanup();
});
describe('SpecFlow assigned defects and manual closure', () => {
  it('lists only assigned active work across accessible projects with stable pages', async () => {
    const a = await create(),
      b = await create(project2);
    await f.db.defects.update({ where: { id: a.id }, data: { category: 'PERFORMANCE' } });
    const assignedElsewhere = await create(f.projectId, f.leader.userId);
    const fixed = await create(f.projectId, f.member.userId, 'ready_for_retest');
    const first = await post('query', { limit: 1 });
    expect(first.statusCode, first.body).toBe(200);
    const page = myDefectsResponse.parse(first.json<unknown>());
    expect(page.total).toBe(2);
    expect(page.pageInfo.hasMore).toBe(true);
    const next = myDefectsResponse.parse(
      (await post('query', { limit: 1, cursor: page.pageInfo.nextCursor })).json<unknown>(),
    );
    expect(new Set([...page.items, ...next.items].map((item) => item.id))).toEqual(
      new Set([a.id, b.id]),
    );
    expect([...page.items, ...next.items]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: a.id, category: 'PERFORMANCE' }),
        expect.objectContaining({ id: b.id, category: null }),
      ]),
    );
    expect(page.items.map((item) => item.id)).not.toContain(assignedElsewhere.id);
    expect(page.items.map((item) => item.id)).not.toContain(fixed.id);
    expect((await post('query', { projectId: f.projectId })).statusCode).toBe(400);
    for (const [filter, expected] of [
      [{ code: fixed.code }, [fixed.id]],
      [{ code: fixed.code, status: ['reported'] }, []],
      [{ code: assignedElsewhere.code }, []],
    ] as const) {
      const response = await post('query', filter);
      expect(
        myDefectsResponse.parse(response.json<unknown>()).items.map((item) => item.id),
      ).toEqual(expected);
    }
    expect(
      (await post('query', { code: a.code, cursor: page.pageInfo.nextCursor })).statusCode,
    ).toBe(400);
    const selected = myDefectsResponse.parse(
      (await post('query', { status: ['ready_for_retest'] })).json<unknown>(),
    );
    expect(selected.items.map((item) => item.id)).toContain(fixed.id);
    const read = await post('context', { projectId: f.projectId, defectId: a.id });
    expect(read.statusCode, read.body).toBe(200);
    const context = developerDefectContextResponse.parse(read.json<unknown>());
    expect(context.descriptionMd).toContain('点击保存');
    expect(context.category).toBe('PERFORMANCE');
    expect(read.headers['cache-control']).toContain('no-store');
    expect((await post('context', { projectId: other.projectId, defectId: a.id })).statusCode).toBe(
      404,
    );
  });
  it('marks a verified fix as fixed without closing, renews/replays, and leaves human closure untouched', async () => {
    const row = await create();
    expect((await post('state', state(row.id))).statusCode).toBe(200);
    const args = fix(row.id);
    const fixed = await post('fix', args);
    expect(fixed.statusCode, fixed.body).toBe(200);
    const data = defectResponse.parse(fixed.json<unknown>());
    expect(data.status).toBe('ready_for_retest');
    expect(data.closedAt).toBeNull();
    expect(data.fixedAt).not.toBeNull();
    expect(data.latestFix?.summaryMd).toContain('已修复');
    expect(data.latestFix?.summaryMd).toContain('AI测试通过（客户端自报）');
    expect(data.latestFix?.summaryMd).toContain('Save regression: passed');
    const renewed = await exchange(pat);
    expect((await post('fix', args, renewed)).statusCode).toBe(200);
    expect(
      await f.db.defectStatusHistories.findMany({
        where: { defectId: row.id, toStatus: 'ready_for_retest' },
      }),
    ).toHaveLength(1);
    expect((await post('fix', args, second)).statusCode).toBe(409);
    const closing = {
      version: 2,
      to: 'closed',
      resolution: 'fixed',
      reasonMd: '测试人员人工复测通过',
    };
    const closed = await f.request(f.member, 'POST', `/defects/${row.id}/transition`, closing);
    expect(closed.statusCode, closed.body).toBe(200);
    // Replay returns the original fix snapshot and cannot undo a human decision.
    expect((await post('fix', args, renewed)).statusCode).toBe(200);
    expect((await f.db.defects.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('closed');
    const current = developerDefectContextResponse.parse(
      (await post('context', { projectId: f.projectId, defectId: row.id })).json<unknown>(),
    );
    expect(current.status).toBe('closed');
  });
  it('rejects closing/skip-to-fixed and fake success; failed checks only save a nonfixed report', async () => {
    const row = await create();
    for (const to of ['closed', 'ready_for_retest', 'reopened'])
      expect((await post('state', state(row.id, { to, resolution: 'fixed' }))).statusCode).toBe(
        400,
      );
    expect((await post('state', state(row.id))).statusCode).toBe(200);
    for (const checks of [
      [],
      [{ name: 'test', status: 'failed' }],
      [{ name: 'test', status: 'skipped' }],
      [{ name: 'test', status: 'unknown' }],
    ])
      expect((await post('fix', fix(row.id, { checks }))).statusCode).toBe(400);
    expect((await post('fix', { ...fix(row.id), to: 'closed' })).statusCode).toBe(400);
    const failed = await post(
      'fix',
      fix(row.id, { result: 'not_fixed', checks: [{ name: 'Regression', status: 'failed' }] }),
    );
    expect(failed.statusCode, failed.body).toBe(200);
    const data = defectResponse.parse(failed.json<unknown>());
    expect(data.status).toBe('in_progress');
    expect(data.version).toBe(2);
    const stale = await post('fix', fix(row.id, { result: 'not_fixed' }));
    expect(stale.statusCode).toBe(409);
    expect(data.fixedAt).toBeNull();
    expect(data.closedAt).toBeNull();
    expect(data.latestFix?.summaryMd).toContain('未全部通过');
  });
  it('blocks token closure in the underlying service, including replay of a human closing key', async () => {
    const row = await create();
    const closing = {
        version: 0,
        to: 'closed' as const,
        resolution: 'not_a_bug' as const,
        reasonMd: '人工确认',
      },
      key = newId();
    expect(
      (await f.request(f.member, 'POST', `/defects/${row.id}/transition`, closing, key)).statusCode,
    ).toBe(200);
    const actor = await f.app.get(DeveloperTokensService).authenticate('Bearer ' + pat);
    await expect(
      f.app.get(DefectsService).transition(actor, f.tenantId, f.projectId, row.id, closing, key),
    ).rejects.toMatchObject({ status: 403 });
  });
  it('rolls back a late fix failure and safely recovers with the original key', async () => {
    const row = await create();
    expect((await post('state', state(row.id))).statusCode).toBe(200);
    const args = fix(row.id);
    const spy = vi
      .spyOn(f.app.get(NotificationsService), 'emit')
      .mockRejectedValueOnce(new Error('Injected notification failure'));
    try {
      expect((await post('fix', args)).statusCode).toBe(500);
    } finally {
      spy.mockRestore();
    }
    const current = await f.db.defects.findUniqueOrThrow({ where: { id: row.id } });
    expect(current.status).toBe('in_progress');
    expect(current.version).toBe(1);
    expect(current.fixedAt).toBeNull();
    expect(
      await f.db.idempotencyKeys.count({
        where: { tenantId: f.tenantId, scope: 'defect.ci-callback', key: args.idempotencyKey },
      }),
    ).toBe(0);
    expect((await post('fix', args)).statusCode).toBe(200);
  });
  it('serializes concurrent fix writes and replays one committed result', async () => {
    const row = await create();
    expect((await post('state', state(row.id))).statusCode).toBe(200);
    const args = fix(row.id);
    const same = await Promise.all([post('fix', args), post('fix', args)]);
    expect(same.map((response) => response.statusCode)).toEqual([200, 200]);
    expect(same.map((response) => defectResponse.parse(response.json<unknown>()).status)).toEqual([
      'ready_for_retest',
      'ready_for_retest',
    ]);
    expect(
      await f.db.defectStatusHistories.count({
        where: { defectId: row.id, toStatus: 'ready_for_retest' },
      }),
    ).toBe(1);
    const another = await create();
    expect((await post('state', state(another.id))).statusCode).toBe(200);
    const first = fix(another.id),
      secondInput = fix(another.id);
    expect(first.idempotencyKey).not.toBe(secondInput.idempotencyKey);
    const competing = await Promise.all([post('fix', first), post('fix', secondInput)]);
    expect(
      competing.map((response) => response.statusCode).sort(),
      JSON.stringify({
        firstKey: first.idempotencyKey,
        secondKey: secondInput.idempotencyKey,
        responses: competing.map((response) => response.json<unknown>()),
        current: await f.db.defects.findUnique({
          where: { id: another.id },
          select: { status: true, version: true },
        }),
        history: await f.db.defectStatusHistories.count({
          where: { defectId: another.id, toStatus: 'ready_for_retest' },
        }),
      }),
    ).toEqual([200, 409]);
    expect(
      await f.db.defectStatusHistories.count({
        where: { defectId: another.id, toStatus: 'ready_for_retest' },
      }),
    ).toBe(1);
  });
  it('rechecks assignment on fresh writes and replay, plus versions/archive/project revocation', async () => {
    const row = await create();
    const args = state(row.id);
    expect((await post('state', args)).statusCode).toBe(200);
    expect((await post('state', state(row.id))).statusCode).toBe(409);
    await f.db.defects.update({
      where: { id: row.id },
      data: { assigneeId: f.leader.userId, version: { increment: 1 } },
    });
    // The user remains reporter, but developer REST must still reject the old assignment.
    expect((await post('state', args)).statusCode).toBe(403);
    expect((await post('fix', fix(row.id, { version: 2 }))).statusCode).toBe(403);
    const own = await create();
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
    expect((await post('state', state(own.id))).statusCode).toBe(409);
    expect((await post('context', { projectId: f.projectId, defectId: own.id })).statusCode).toBe(
      200,
    );
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'active' } });
    await f.db.projectMembers.updateMany({
      where: { projectId: f.projectId, userId: f.member.userId },
      data: { status: 'removed' },
    });
    expect((await post('context', { projectId: f.projectId, defectId: own.id })).statusCode).toBe(
      404,
    );
    expect((await post('state', state(own.id))).statusCode).toBe(404);
    await f.db.projectMembers.updateMany({
      where: { projectId: f.projectId, userId: f.member.userId },
      data: { status: 'active' },
    });
  });
});
