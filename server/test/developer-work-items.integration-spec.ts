import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scopedFixture, type ScopedFixture } from './support/scoped-fixture.js';
import { newId } from '../src/common/utils/id.js';
import { DeveloperTokensService } from '../src/modules/developer-access/developer-tokens.service.js';
import { sessionResponse } from '../src/modules/developer-access/developer-rest.dto.js';
import * as cases from '../src/modules/testing/dto/testing.dto.js';
import { taskResponse } from '../src/modules/tasks/dto/tasks.dto.js';
import { defectResponse } from '../src/modules/defects/dto/defects.dto.js';

let f: ScopedFixture;
let member: string, manager: string, outsider: string;
const requirementId = newId(),
  moduleId = newId(),
  snapshotId = newId();
const sources = { requirementVersion: 0, prdVersion: 0, modulesVersion: 0 };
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
    data: {
      businessModuleId: moduleId,
      title: '权限与执行验证',
      method: 'api',
      steps: [{ action: '以当前身份查询指定对象', expected: '返回当前项目的指定对象及正确版本' }],
    },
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
      code: 'SCOPED-R-1',
      title: '独立进入测试',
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
    const execution = target(next, {
      data: {
        version: next.version,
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
    expect(audit).toHaveLength(1);
    expect(audit[0]?.metadata).toMatchObject({
      status: 'passed',
      summaryMd: 'API 查询返回目标对象，身份与版本符合预期。',
    });
    const read = await post('test-cases/context', { projectId: f.projectId, caseId: row.id });
    expect(cases.testCaseResponse.parse(read.json<unknown>()).executionStatus).toBe('passed');
  });
  it('rejects changed sources, cross-project modules and nonmember access', async () => {
    const body = {
      projectId: f.projectId,
      requirementId,
      sources: { ...sources, prdVersion: 999 },
      data: {
        businessModuleId: moduleId,
        title: '来源过期',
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
