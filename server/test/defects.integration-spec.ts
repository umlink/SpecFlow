import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { newId } from '../src/common/utils/id.js';
import * as dto from '../src/modules/defects/dto/defects.dto.js';

let f: ScopedFixture;

beforeAll(async () => {
  f = await scopedFixture();
});
afterAll(async () => {
  await f?.cleanup();
});

async function create(extra: Record<string, unknown> = {}) {
  const response = await f.request(f.member, 'POST', '/defects', {
    title: '登录按钮失败',
    actualMd: '点击后没有反应',
    assigneeId: f.member.userId,
    ...extra,
  });
  expect(response.statusCode, response.body).toBe(200);
  return dto.defectResponse.parse(response.json<unknown>());
}

async function failedTestItem() {
  const requirementId = newId();
  await f.db.requirements.create({
    data: {
      id: requirementId,
      tenantId: f.tenantId,
      projectId: f.projectId,
      code: 'FIXTURE-R-9001',
      title: '测试来源需求',
      priority: 'P2',
      status: 'confirmed',
      createdBy: f.member.userId,
    },
  });
  const basisId = newId();
  await f.db.testBasisSnapshots.create({
    data: {
      id: basisId,
      tenantId: f.tenantId,
      projectId: f.projectId,
      requirementId,
      seq: 1,
      basisHash: 'a'.repeat(64),
      snapshotJson: { testingSourceRevision: 0, sources: [] },
      coverageIssuesJson: [],
      origin: 'human',
      actorId: f.member.userId,
    },
  });
  const caseId = newId();
  await f.db.testCases.create({
    data: {
      id: caseId,
      tenantId: f.tenantId,
      projectId: f.projectId,
      requirementId,
      code: 'FIXTURE-C-9001',
      title: '失败用例',
      priority: 'P2',
      method: 'manual',
      stepsJson: [{ stepId: 's1', action: '点击', expected: '成功' }],
      sourceRefsJson: [],
      state: 'active',
      originBasisId: basisId,
      reviewedBasisId: basisId,
      createdBy: f.member.userId,
      updatedBy: f.member.userId,
    },
  });
  const runId = newId();
  await f.db.testRuns.create({
    data: {
      id: runId,
      tenantId: f.tenantId,
      projectId: f.projectId,
      requirementId,
      basisId,
      channel: 'human',
      origin: 'web',
      ownerId: f.member.userId,
      contextJson: { environmentId: 'staging' },
      contextHash: 'b'.repeat(64),
      status: 'finished',
      version: 1,
      createdBy: f.member.userId,
    },
  });
  const itemId = newId();
  await f.db.testRunItems.create({
    data: {
      id: itemId,
      tenantId: f.tenantId,
      projectId: f.projectId,
      runId,
      caseId,
      caseVersion: 0,
      clarityRevision: 0,
      caseSnapshotJson: { code: 'FIXTURE-C-9001', title: '失败用例', steps: [] },
      status: 'failed',
      version: 1,
      observedMd: '点击后无响应',
      failedStepId: 's1',
      evidenceJson: { refs: [], notesMd: '测试观察' },
    },
  });
  return itemId;
}

describe('defects lifecycle', () => {
  it('creates immediately, defaults to assignee, and exposes reported-by-me filter', async () => {
    const mine = await create();
    await create({ assigneeId: f.leader.userId, title: '另一个缺陷' });
    const assigned = dto.defectList.parse(
      (await f.request(f.member, 'GET', '/defects')).json<unknown>(),
    );
    expect(assigned.items.map((item) => item.id)).toContain(mine.id);
    expect(assigned.items.every((item) => item.assignee?.id === f.member.userId)).toBe(true);
    const reported = dto.defectList.parse(
      (await f.request(f.member, 'GET', '/defects?personScope=reported_by_me')).json<unknown>(),
    );
    expect(reported.total).toBe(2);
    const selected = dto.defectList.parse(
      (
        await f.request(
          f.member,
          'GET',
          `/defects?personScope=selected&personField=assignee&personIds=${f.leader.userId}`,
        )
      ).json<unknown>(),
    );
    expect(selected.items.every((item) => item.assignee?.id === f.leader.userId)).toBe(true);
  });

  it('creates from a failed test item and preserves its source snapshot', async () => {
    const itemId = await failedTestItem();
    const response = await f.request(f.member, 'POST', '/defects', {
      title: '测试发现的缺陷',
      sourceTestRunItemId: itemId,
    });
    expect(response.statusCode, response.body).toBe(200);
    const defect = dto.defectResponse.parse(response.json<unknown>());
    expect(defect.status).toBe('reported');
    expect(defect.source?.testRunItemId).toBe(itemId);
    expect(defect.source?.caseCode).toContain('FIXTURE-C-');
    expect(defect.actualMd).toBe('点击后无响应');
  });

  it('enforces fixed transitions, reasons, version and idempotent replay', async () => {
    const row = await create();
    const key = newId();
    const started = await f.request(
      f.member,
      'POST',
      `/defects/${row.id}/transition`,
      { version: row.version, to: 'in_progress' },
      key,
    );
    expect(started.statusCode, started.body).toBe(200);
    const replay = await f.request(
      f.member,
      'POST',
      `/defects/${row.id}/transition`,
      { version: row.version, to: 'in_progress' },
      key,
    );
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json()).toEqual(started.json());
    const fixed = await f.request(f.member, 'POST', `/defects/${row.id}/transition`, {
      version: 1,
      to: 'ready_for_retest',
      resolution: 'fixed',
      reasonMd: '已修复并提交检查。',
    });
    expect(fixed.statusCode, fixed.body).toBe(200);
    const closed = await f.request(f.member, 'POST', `/defects/${row.id}/transition`, {
      version: 2,
      to: 'closed',
      resolution: 'fixed',
      reasonMd: '回归通过。',
    });
    expect(closed.statusCode, closed.body).toBe(200);
    expect(dto.defectResponse.parse(closed.json<unknown>()).status).toBe('closed');
    expect(
      (
        await f.request(f.member, 'POST', `/defects/${row.id}/transition`, {
          version: 3,
          to: 'in_progress',
        })
      ).statusCode,
    ).toBe(409);
  });

  it('exports the same project-scoped defect view as xlsx', async () => {
    await create({ title: '导出缺陷' });
    const response = await f.request(
      f.member,
      'GET',
      '/exports/defects.xlsx?personScope=reported_by_me',
    );
    expect(response.statusCode, response.body).toBe(200);
    expect(response.headers['content-type']).toContain(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  });

  it('accepts an idempotent CI fix callback and moves the defect to retest', async () => {
    const row = await create({ title: 'CI 回调缺陷' });
    const started = await f.request(f.member, 'POST', `/defects/${row.id}/transition`, {
      version: row.version,
      to: 'in_progress',
    });
    expect(started.statusCode, started.body).toBe(200);
    const key = newId();
    const payload = {
      version: 1,
      result: 'fix_available',
      summaryMd: '自动化检查通过。',
      commitSha: 'abc123',
      branch: 'fix/login',
      pullRequestUrl: 'https://example.test/pr/1',
      ciRunUrl: 'https://example.test/run/1',
      clientName: 'Codecode CI',
      checks: [{ name: 'unit', status: 'passed' }],
    };
    const fixed = await f.request(f.member, 'POST', `/defects/${row.id}/ci-callback`, payload, key);
    expect(fixed.statusCode, fixed.body).toBe(200);
    const result = dto.defectResponse.parse(fixed.json<unknown>());
    expect(result.status).toBe('ready_for_retest');
    expect(result.latestFix?.commitSha).toBe('abc123');
    const replay = await f.request(
      f.member,
      'POST',
      `/defects/${row.id}/ci-callback`,
      payload,
      key,
    );
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json()).toEqual(fixed.json());
  });

  it('reuses the project comment surface for defect discussions', async () => {
    const row = await create({ title: '评论关联缺陷' });
    const created = await f.request(f.member, 'POST', '/comments', {
      documentType: 'defect',
      documentId: row.id,
      bodyMd: '补充复现环境。',
      mentions: [],
      attachments: { mountIds: [] },
    });
    expect(created.statusCode, created.body).toBe(200);
    const list = await f.request(
      f.member,
      'GET',
      `/comments?documentType=defect&documentId=${row.id}`,
    );
    expect(list.statusCode, list.body).toBe(200);
    expect(list.json<{ total: number }>().total).toBe(1);
  });
  it('replays a create with its original key without persisting a duplicate', async () => {
    const key = newId();
    const body = { title: '创建结果丢失后重试', attachments: { mountIds: [] } };
    const first = await f.request(f.member, 'POST', '/defects', body, key);
    expect(first.statusCode, first.body).toBe(200);
    const replay = await f.request(f.member, 'POST', '/defects', body, key);
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json()).toEqual(first.json());
    const conflict = await f.request(
      f.member,
      'POST',
      '/defects',
      { ...body, title: '变更原提交' },
      key,
    );
    expect(conflict.statusCode, conflict.body).toBe(409);
    expect(
      await f.db.defects.count({
        where: { tenantId: f.tenantId, projectId: f.projectId, title: body.title },
      }),
    ).toBe(1);
  });
});
