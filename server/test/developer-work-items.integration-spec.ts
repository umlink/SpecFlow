import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scopedFixture, type ScopedFixture } from './support/scoped-fixture.js';
import { fixtureCode } from './support/business-code.js';
import { newId } from '../src/common/utils/id.js';
import { requestHash } from '../src/common/utils/idempotency.js';
import { DeveloperTokensService } from '../src/modules/developer-access/developer-tokens.service.js';
import { sessionResponse } from '../src/modules/developer-access/developer-rest.dto.js';
import * as cases from '../src/modules/testing/dto/testing.dto.js';
import { taskResponse } from '../src/modules/tasks/dto/tasks.dto.js';
import { defectResponse } from '../src/modules/defects/dto/defects.dto.js';
import { developerDefectContextResponse } from '../src/modules/developer-access/developer-defects.dto.js';
import { requirementResponse } from '../src/modules/requirements/dto/requirements.dto.js';
import { sourceSnapshotResponse } from '../src/modules/requirements/dto/requirement-changes.dto.js';
import { businessModuleList } from '../src/modules/requirements/dto/business-modules.dto.js';

let f: ScopedFixture;
let member: string, manager: string, outsider: string;
const requirementId = newId(),
  moduleId = newId(),
  snapshotId = newId();
const sourceVersions = { requirementVersion: 0, prdVersion: 0, modulesVersion: 0 };
const sources = { ...sourceVersions, snapshotId };
const basisText = '需求验收 §1：当前项目成员可读取目标对象及版本。';
const caseInput = {
  businessModuleId: moduleId,
  title: '权限与执行验证',
  method: 'api',
  steps: [{ action: '以当前身份查询指定对象', expected: '返回当前项目的指定对象及正确版本' }],
};
async function post(path: string, payload: object, token = member) {
  return f.app.inject({
    method: 'POST',
    url: '/api/developer/' + path,
    headers: { authorization: 'Bearer ' + token },
    payload,
  });
}
async function createCase(extra: object = {}) {
  const response = await post('test-cases', {
    projectId: f.projectId,
    requirementId,
    sources,
    data: { ...caseInput, basisText },
    idempotencyKey: newId(),
    ...extra,
  });
  expect(response.statusCode, response.body).toBe(200);
  return cases.testCaseResponse.parse(response.json<unknown>());
}
function target(row: { id: string; version: number }, extra: object = {}) {
  return {
    projectId: f.projectId,
    caseId: row.id,
    data: { version: row.version },
    idempotencyKey: newId(),
    ...extra,
  };
}
beforeAll(async () => {
  f = await scopedFixture();
  await f.db.tenantSettings.update({
    where: { tenantId: f.tenantId },
    data: { developerAccessEnabled: true },
  });
  const tokens = f.app.get(DeveloperTokensService);
  async function login(actor: typeof f.member) {
    const pat = await tokens.create(actor, f.tenantId, { name: 'work-items' });
    const response = await post('token', {}, pat.token);
    expect(response.statusCode, response.body).toBe(200);
    return sessionResponse.parse(response.json<unknown>()).accessToken;
  }
  member = await login(f.member);
  manager = await login(f.leader);
  outsider = await login(f.outsider);
  await f.db.requirements.create({
    data: {
      id: requirementId,
      tenantId: f.tenantId,
      projectId: f.projectId,
      code: fixtureCode('R'),
      title: '独立进入测试',
      acceptanceCriteriaMd: basisText,
      priority: 'P2',
      status: 'confirmed',
      createdBy: f.member.userId,
    },
  });
  await f.db.requirementBusinessModules.create({
    data: {
      id: moduleId,
      tenantId: f.tenantId,
      projectId: f.projectId,
      requirementId,
      name: '权限验证',
    },
  });
  await f.db.requirementSourceSnapshots.create({
    data: {
      id: snapshotId,
      tenantId: f.tenantId,
      projectId: f.projectId,
      requirementId,
      seq: 1,
      contentHash: 'a'.repeat(64),
      snapshotJson: { title: '独立进入测试' },
      origin: 'manual',
      actorId: f.member.userId,
    },
  });
  await f.db.requirements.update({
    where: { id: requirementId },
    data: { currentSourceSnapshotId: snapshotId },
  });
});
afterAll(async () => {
  if (!f) return;
  await f.db.personalAccessTokens.deleteMany({ where: { tenantId: f.tenantId } });
  await f.cleanup();
});

describe('developer work item maintenance', () => {
  it('creates the first business module and case using the same developer session as the source reads', async () => {
    const created = await f.request(f.member, 'POST', '/requirements', {
      title: '首次生成测试用例',
      acceptanceCriteriaMd: basisText,
    });
    expect(created.statusCode, created.body).toBe(200);
    const requirement = requirementResponse.parse(created.json<unknown>());
    const locator = { projectId: f.projectId, requirementId: requirement.id };
    const context = await post('requirements/context', { ...locator, includeRelatedTasks: false });
    expect(context.statusCode, context.body).toBe(200);
    const snapshot = await post('requirements/sources/query', locator);
    expect(snapshot.statusCode, snapshot.body).toBe(200);
    const baseline = sourceSnapshotResponse.parse(snapshot.json<unknown>());
    expect(baseline.requirement?.acceptanceCriteriaMd).toBe(basisText);
    const casesBefore = await post('test-cases/query', {
      projectId: f.projectId,
      query: { requirementId: requirement.id },
    });
    expect(casesBefore.statusCode, casesBefore.body).toBe(200);
    expect(cases.testCaseList.parse(casesBefore.json<unknown>()).items).toEqual([]);

    const getModules = async () => {
      const response = await post('requirements/business-modules/query', locator);
      expect(response.statusCode, response.body).toBe(200);
      return businessModuleList.parse(response.json<unknown>());
    };
    const empty = await getModules();
    expect(empty.items).toEqual([]);
    const added = await post('requirements/business-modules', {
      ...locator,
      version: empty.version,
      sourceVersion: empty.sourceVersion,
      prdVersion: empty.prdVersion,
      names: ['权限验证'],
      idempotencyKey: newId(),
    });
    expect(added.statusCode, added.body).toBe(200);
    const modules = await getModules();
    const module = modules.items[0];
    if (!module) throw new Error('Missing confirmed module');
    const saved = await createCase({
      ...locator,
      data: { ...caseInput, businessModuleId: module.id, basisText },
      sources: {
        requirementVersion: modules.sourceVersion,
        prdVersion: modules.prdVersion,
        modulesVersion: modules.version,
        snapshotId: baseline.snapshotId,
      },
    });
    const read = await post('test-cases/context', { projectId: f.projectId, caseId: saved.id });
    expect(read.statusCode, read.body).toBe(200);
    expect(cases.testCaseResponse.parse(read.json<unknown>())).toMatchObject({
      id: saved.id,
      requirementId: requirement.id,
      sourceSnapshotId: baseline.snapshotId,
      basisText,
      businessModule: { id: module.id },
    });
  });
  it('records confirmed clarifications with requirement changes and rejects stale confirmation', async () => {
    const id = newId();
    await f.db.requirements.create({
      data: {
        id,
        tenantId: f.tenantId,
        projectId: f.projectId,
        code: fixtureCode('R'),
        title: 'Clarification',
        priority: 'P2',
        status: 'confirmed',
        createdBy: f.member.userId,
      },
    });
    const update = (expectedVersion: number, data: object, bearer = member) =>
      post(
        'requirements/update',
        {
          projectId: f.projectId,
          requirementId: id,
          expectedVersion,
          idempotencyKey: newId(),
          ...data,
        },
        bearer,
      );
    const raised = {
      clarification: { action: 'raise', question: '取消项是否计入分母？', source: 'testing' },
    };
    expect((await update(0, raised, outsider)).statusCode).toBeGreaterThanOrEqual(400);
    expect((await update(0, raised)).statusCode).toBe(200);
    const get = () =>
      post('requirements/context', {
        projectId: f.projectId,
        requirementId: id,
        includeRelatedTasks: false,
      });
    const first = (await get()).json<{ requirement: { clarifications: { id: string }[] } }>()
      .requirement.clarifications[0];
    if (!first) throw new Error('Missing clarification');
    const answer = {
      acceptanceCriteriaMd: '排除取消项',
      clarification: {
        action: 'confirm',
        id: first.id,
        decision: '取消项不进入分母',
        prdVersion: 0,
      },
    };
    expect((await update(0, answer)).statusCode).toBe(409);
    const stalePrd = await update(1, {
      ...answer,
      clarification: { ...answer.clarification, prdVersion: 1 },
    });
    expect(stalePrd.statusCode, stalePrd.body).toBe(409);
    expect((await get()).json<unknown>()).toMatchObject({
      requirement: {
        version: 1,
        acceptanceCriteriaMd: null,
        clarifications: [{ decision: null }],
        recentChanges: [{ revision: 1 }],
      },
    });
    expect((await update(1, answer)).statusCode).toBe(200);
    expect((await get()).json<unknown>()).toMatchObject({
      requirement: {
        acceptanceCriteriaMd: '排除取消项',
        clarifications: [{ decision: '取消项不进入分母' }],
        recentChanges: [
          { revision: 2, fields: ['acceptanceCriteriaMd', '确认待明确项：取消项是否计入分母？'] },
          { revision: 1, fields: ['提出待明确项：取消项是否计入分母？'] },
        ],
      },
    });
  });
  it('writes smoke results from the developer REST endpoint and reads the current result', async () => {
    const row = await createCase();
    const note = '缺少测试账号权限。';
    const input = target(row, {
      data: { version: row.version, status: 'blocked', note },
    });
    const result = await post('test-cases/smoke-status', input);
    expect(result.statusCode, result.body).toBe(200);
    const read = await post('test-cases/context', { projectId: f.projectId, caseId: row.id });
    expect(read.statusCode, read.body).toBe(200);
    expect(cases.testCaseResponse.parse(read.json<unknown>())).toMatchObject({
      smokeStatus: 'blocked',
      smokeNote: note,
      executionStatus: 'pending',
    });
  });

  it('creates, paginates and updates cases; writes actual execution evidence once', async () => {
    const row = await createCase();
    const list = await post('test-cases/query', {
      projectId: f.projectId,
      query: { requirementId, limit: 1 },
    });
    expect(list.statusCode, list.body).toBe(200);
    expect(cases.testCaseList.parse(list.json<unknown>()).items.map((x) => x.id)).toContain(row.id);
    const updated = await post(
      'test-cases/update',
      target(row, { data: { version: row.version, title: '确认后的名称' } }),
    );
    expect(updated.statusCode, updated.body).toBe(200);
    const next = cases.testCaseResponse.parse(updated.json<unknown>());
    expect(next.steps).toEqual(row.steps);
    const started = await post(
      'test-cases/execution-status',
      target(next, {
        data: { version: next.version, status: 'pending', summaryMd: '开始验证 API 查询。' },
      }),
    );
    expect(started.statusCode, started.body).toBe(200);
    const start = cases.testCaseResponse.parse(started.json<unknown>());
    expect(start.executionStatus).toBe('pending');
    const execution = target(start, {
      data: {
        version: start.version,
        status: 'passed',
        summaryMd: 'API 查询返回目标对象，身份与版本符合预期。',
      },
    });
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await post('test-cases/execution-status', execution);
      expect(result.statusCode, result.body).toBe(200);
    }
    const audit = await f.db.auditLogs.findMany({
      where: { objectId: row.id, action: 'test_case.execution' },
    });
    expect(audit).toHaveLength(2);
    expect(audit.map((entry) => entry.metadata)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ status: 'pending', summaryMd: '开始验证 API 查询。' }),
        expect.objectContaining({
          status: 'passed',
          summaryMd: 'API 查询返回目标对象，身份与版本符合预期。',
        }),
      ]),
    );
    const read = await post('test-cases/context', { projectId: f.projectId, caseId: row.id });
    const current = cases.testCaseResponse.parse(read.json<unknown>());
    expect(current).toMatchObject({
      basisText,
      executionStatus: 'passed',
      sourceSnapshotId: snapshotId,
    });
    const note = '审批配置尚未准备完成。';
    const smoke = await post(
      'test-cases/smoke-status',
      target(current, { data: { version: current.version, status: 'blocked', note } }),
    );
    expect(smoke.statusCode, smoke.body).toBe(200);
    const checked = cases.testCaseResponse.parse(smoke.json<unknown>());
    const cleared = await f.request(f.member, 'PATCH', `/test-cases/${row.id}`, {
      version: checked.version,
      basisText: null,
    });
    expect(cleared.statusCode, cleared.body).toBe(200);
    expect(cases.testCaseResponse.parse(cleared.json<unknown>())).toMatchObject({
      basisText: null,
      sourceSnapshotId: snapshotId,
      executionStatus: 'passed',
      smokeStatus: 'blocked',
      smokeNote: note,
      steps: row.steps,
    });
    expect(await f.db.testCases.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({
      basisText: null,
      sourceSnapshotId: snapshotId,
      version: checked.version + 1,
    });
  });
  it('rejects changed sources, cross-project modules and nonmember access', async () => {
    const body = {
      projectId: f.projectId,
      requirementId,
      sources: { ...sources, prdVersion: 999 },
      data: {
        businessModuleId: moduleId,
        title: '来源过期',
        basisText,
        method: 'api',
        steps: [{ action: '查询对象', expected: '仅返回指定对象' }],
      },
      idempotencyKey: newId(),
    };
    expect((await post('test-cases', body)).statusCode).toBe(409);
    expect(
      (
        await post('test-cases', {
          ...body,
          sources,
          data: { ...body.data, businessModuleId: newId() },
          idempotencyKey: newId(),
        })
      ).statusCode,
    ).toBe(400);
    expect([403, 404]).toContain(
      (await post('test-cases/query', { projectId: f.projectId, query: {} }, outsider)).statusCode,
    );
  });

  it('requires a valid basis and snapshot for new requests but still replays old successful requests', async () => {
    const key = newId();
    const legacy = {
      projectId: f.projectId,
      requirementId,
      data: caseInput,
      sources: sourceVersions,
      idempotencyKey: key,
    };
    const row = await createCase();
    const { basisText: storedBasis, ...receipt } = row;
    expect(storedBasis).toBe(basisText);
    await f.db.idempotencyKeys.create({
      data: {
        id: newId(),
        tenantId: f.tenantId,
        userId: f.member.userId,
        scope: 'testing.cases.create',
        key,
        requestHash: requestHash({
          method: 'POST',
          path: `/tenants/${f.tenantId}/projects/${f.projectId}/requirements/${requirementId}/test-cases`,
          body: { ...cases.testCaseCreate.parse(caseInput), sources: sourceVersions },
        }),
        status: 'success',
        responseJson: receipt,
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    const before = await f.db.testCases.count({ where: { requirementId } });
    const replay = await post('test-cases', legacy);
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json<unknown>()).toEqual({ ...receipt, basisText: null });

    const fresh = { ...legacy, idempotencyKey: newId() };
    for (const input of [
      { ...fresh, sources },
      { ...fresh, data: { ...caseInput, basisText } },
      { ...fresh, sources, data: { ...caseInput, basisText: '   ' } },
      { ...fresh, sources, data: { ...caseInput, basisText: '字'.repeat(301) } },
    ]) {
      const rejected = await post('test-cases', input);
      expect(rejected.statusCode, rejected.body).toBe(400);
    }
    expect(await f.db.testCases.count({ where: { requirementId } })).toBe(before);
  });

  it('rejects an outdated snapshot even when all three source versions match', async () => {
    const latestId = newId();
    await f.db.requirementSourceSnapshots.create({
      data: {
        id: latestId,
        parentSourceSnapshotId: snapshotId,
        tenantId: f.tenantId,
        projectId: f.projectId,
        requirementId,
        seq: 2,
        contentHash: 'b'.repeat(64),
        snapshotJson: { title: '独立进入测试', sources: [{ kind: 'prototype' }] },
        origin: 'manual',
        actorId: f.member.userId,
      },
    });
    await f.db.requirements.update({
      where: { id: requirementId },
      data: { currentSourceSnapshotId: latestId },
    });
    const input = {
      projectId: f.projectId,
      requirementId,
      sources,
      data: { ...caseInput, basisText: `  ${basisText}  ` },
      idempotencyKey: newId(),
    };
    try {
      const before = await f.db.testCases.count({ where: { requirementId } });
      const rejected = await post('test-cases', input);
      expect(rejected.statusCode, rejected.body).toBe(409);
      expect(await f.db.testCases.count({ where: { requirementId } })).toBe(before);
      const saved = await post('test-cases', {
        ...input,
        sources: { ...sources, snapshotId: latestId },
      });
      expect(saved.statusCode, saved.body).toBe(200);
      expect(cases.testCaseResponse.parse(saved.json<unknown>())).toMatchObject({
        basisText,
        sourceSnapshotId: latestId,
      });
    } finally {
      await f.db.requirements.update({
        where: { id: requirementId },
        data: { currentSourceSnapshotId: snapshotId },
      });
    }
  });
  it('creates and updates only personally assigned tasks and defects, without executing them', async () => {
    const task = await post('tasks', {
      projectId: f.projectId,
      data: { title: '独立任务' },
      idempotencyKey: newId(),
    });
    expect(task.statusCode, task.body).toBe(200);
    const created = taskResponse.parse(task.json<unknown>());
    expect(created.assignee?.id).toBe(f.member.userId);
    expect(created.status).toBe('todo');
    const patch = {
      projectId: f.projectId,
      taskId: created.id,
      data: { version: created.version, title: '更新任务' },
    };
    expect((await post('tasks/update', patch, manager)).statusCode).toBe(403);
    expect((await post('tasks/update', patch)).statusCode).toBe(200);
    expect((await post('tasks/update', patch)).statusCode).toBe(409);
    const defect = await post('defects', {
      projectId: f.projectId,
      data: { title: '独立缺陷', requirementId, category: 'EXPERIENCE' },
      idempotencyKey: newId(),
    });
    expect(defect.statusCode, defect.body).toBe(200);
    const issue = defectResponse.parse(defect.json<unknown>());
    expect(issue.assignee?.id).toBe(f.member.userId);
    expect(issue.category).toBe('EXPERIENCE');
    const change = {
      projectId: f.projectId,
      defectId: issue.id,
      data: {
        version: issue.version,
        descriptionMd: '### 2. 实际结果\n\n操作后未显示预期内容',
        category: 'FUNCTIONAL',
      },
    };
    expect((await post('defects/update', change, manager)).statusCode).toBe(403);
    const updated = await post('defects/update', change);
    expect(updated.statusCode, updated.body).toBe(200);
    expect(defectResponse.parse(updated.json<unknown>())).toMatchObject({
      descriptionMd: change.data.descriptionMd,
      category: change.data.category,
    });
  });
  it('reads, resumes and reports a copied defect while leaving closure to manual retest', async () => {
    const sourceCase = await createCase();
    const created = await post('defects', {
      projectId: f.projectId,
      data: {
        title: '复制缺陷处理',
        requirementId,
        category: 'FUNCTIONAL',
        sourceTestCaseId: sourceCase.id,
      },
      idempotencyKey: newId(),
    });
    expect(created.statusCode, created.body).toBe(200);
    const issue = defectResponse.parse(created.json<unknown>());
    const locator = { projectId: f.projectId, defectId: issue.id };
    const read = async (token = member) => {
      const response = await post('defects/context', locator, token);
      expect(response.statusCode, response.body).toBe(200);
      return developerDefectContextResponse.parse(response.json<unknown>());
    };
    const transition = async (version: number, to: string, extra = {}) => {
      const response = await post('defects/state', {
        ...locator,
        version,
        to,
        idempotencyKey: newId(),
        ...extra,
      });
      expect(response.statusCode, response.body).toBe(200);
      return defectResponse.parse(response.json<unknown>());
    };
    const detail = await read();
    expect(detail).toMatchObject({ readOnly: false, source: { testCaseId: sourceCase.id } });
    expect((await read(manager)).readOnly).toBe(true);
    const started = await transition(detail.version, 'in_progress');
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
    try {
      expect(await read()).toMatchObject({ status: 'in_progress', readOnly: true });
    } finally {
      await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'active' } });
    }
    const waiting = await transition(started.version, 'waiting_design', {
      resolution: 'design_change_required',
    });
    const resumed = await transition(waiting.version, 'in_progress');
    const report = {
      ...locator,
      version: resumed.version,
      result: 'fix_available',
      summaryMd: '使用测试库记录同场景的修复证据。',
      checks: [{ name: '修复后验证', status: 'passed' }],
      idempotencyKey: newId(),
    };
    expect((await post('defects/fix', { ...report, checks: [] })).statusCode).toBe(400);
    const fixed = await post('defects/fix', report);
    expect(fixed.statusCode, fixed.body).toBe(200);
    const retest = await read();
    expect(retest).toMatchObject({
      status: 'ready_for_retest',
      resolution: 'fixed',
      readOnly: true,
    });
    const close = { version: retest.version, to: 'closed' };
    expect(
      (await post('defects/state', { ...locator, ...close, idempotencyKey: newId() })).statusCode,
    ).toBe(400);
    const closed = await f.request(f.member, 'POST', `/defects/${issue.id}/transition`, close);
    expect(closed.statusCode, closed.body).toBe(200);
    expect((await read()).status).toBe('closed');
    const caseAfter = await post('test-cases/context', {
      projectId: f.projectId,
      caseId: sourceCase.id,
    });
    expect(caseAfter.statusCode, caseAfter.body).toBe(200);
    expect(cases.testCaseResponse.parse(caseAfter.json<unknown>()).executionStatus).toBe(
      sourceCase.executionStatus,
    );
  });

  it('renames a module without changing its identity or linked cases', async () => {
    const row = await createCase();
    const result = await post('requirements/business-modules/update', {
      projectId: f.projectId,
      requirementId,
      moduleId,
      data: { version: 0, name: '权限验证（修订）' },
    });
    expect(result.statusCode, result.body).toBe(200);
    expect(
      (await f.db.testCases.findUniqueOrThrow({ where: { id: row.id } })).businessModuleId,
    ).toBe(moduleId);
    await f.db.requirementBusinessModules.update({
      where: { id: moduleId },
      data: { version: 0, name: '权限验证' },
    });
    await f.db.requirements.update({
      where: { id: requirementId },
      data: { businessModulesVersion: 0 },
    });
  });
});

describe('permanent test case deletion', () => {
  it.each(['active', 'retired'] as const)(
    'allows the creator to delete a %s case and replay once, retaining audit and source snapshot',
    async (state) => {
      const row = await createCase();
      await f.db.testCases.update({ where: { id: row.id }, data: { state } });
      const payload = target(row);
      for (let attempt = 0; attempt < 2; attempt++) {
        const result = await post('test-cases/delete', payload);
        expect(result.statusCode, result.body).toBe(200);
        expect(result.json()).toEqual({ deleted: true });
      }
      expect(await f.db.testCases.findUnique({ where: { id: row.id } })).toBeNull();
      expect(
        await f.db.requirementSourceSnapshots.findUnique({ where: { id: snapshotId } }),
      ).not.toBeNull();
      const audit = await f.db.auditLogs.findMany({
        where: { objectId: row.id, action: 'test_case.delete' },
      });
      expect(audit).toHaveLength(1);
      expect(audit[0]?.metadata).toMatchObject({
        sourceSnapshotId: snapshotId,
        code: row.code,
        state,
      });
      expect(
        (await post('test-cases/context', { projectId: f.projectId, caseId: row.id })).statusCode,
      ).toBe(404);
    },
  );
  it('allows project managers but rejects an unrelated project member and stale versions', async () => {
    const row = await createCase();
    await f.db.testCases.update({ where: { id: row.id }, data: { createdBy: f.leader.userId } });
    expect((await post('test-cases/delete', target(row))).statusCode).toBe(403);
    expect(
      (await post('test-cases/delete', target(row, { data: { version: 99 } }), manager)).statusCode,
    ).toBe(409);
    expect((await post('test-cases/delete', target(row), manager)).statusCode).toBe(200);
  });
  it('keeps a case with any linked defect, including a closed defect', async () => {
    const row = await createCase();
    const response = await post('defects', {
      projectId: f.projectId,
      data: { title: '有关联的缺陷', sourceTestCaseId: row.id },
      idempotencyKey: newId(),
    });
    expect(response.statusCode, response.body).toBe(200);
    const defect = defectResponse.parse(response.json<unknown>());
    await f.db.defects.update({ where: { id: defect.id }, data: { status: 'closed' } });
    expect((await post('test-cases/delete', target(row))).statusCode).toBe(409);
    expect(await f.db.testCases.findUnique({ where: { id: row.id } })).not.toBeNull();
    expect(await f.db.defects.findUnique({ where: { id: defect.id } })).not.toBeNull();
  });
  it('serializes deletion against new defect links without creating an orphan', async () => {
    const row = await createCase();
    const [deleted, linked] = await Promise.all([
      post('test-cases/delete', target(row)),
      post('defects', {
        projectId: f.projectId,
        data: { title: '并发来源', sourceTestCaseId: row.id },
        idempotencyKey: newId(),
      }),
    ]);
    expect([deleted.statusCode, linked.statusCode].sort()).toEqual(expect.arrayContaining([200]));
    const count = await f.db.defects.count({
      where: { tenantId: f.tenantId, sourceTestCaseId: row.id },
    });
    const exists = await f.db.testCases.findUnique({ where: { id: row.id } });
    expect(count === 0 || exists !== null).toBe(true);
    expect(deleted.statusCode === 200 && linked.statusCode === 200).toBe(false);
  });
  it('rejects archived, revoked and cancelled writes, including deletion replay after archival', async () => {
    const row = await createCase();
    const payload = target(row);
    expect((await post('test-cases/delete', payload)).statusCode).toBe(200);
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
    expect((await post('test-cases/delete', payload)).statusCode).toBe(409);
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'active' } });
    const next = await createCase();
    await f.db.projectMembers.updateMany({
      where: { projectId: f.projectId, userId: f.member.userId },
      data: { status: 'removed' },
    });
    expect([403, 404]).toContain((await post('test-cases/delete', target(next))).statusCode);
    await f.db.projectMembers.updateMany({
      where: { projectId: f.projectId, userId: f.member.userId },
      data: { status: 'active' },
    });
    await f.db.requirements.update({ where: { id: requirementId }, data: { status: 'cancelled' } });
    expect((await post('test-cases/delete', target(next))).statusCode).toBe(409);
    await f.db.requirements.update({ where: { id: requirementId }, data: { status: 'confirmed' } });
  });
});
