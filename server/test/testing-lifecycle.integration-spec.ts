import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scopedFixture, type ScopedFixture } from './support/scoped-fixture.js';
import { newId } from '../src/common/utils/id.js';
import * as dto from '../src/modules/testing/dto/testing.dto.js';
let f: ScopedFixture;
beforeAll(async () => {
  f = await scopedFixture();
});
afterAll(async () => {
  await f?.cleanup();
});
async function createCase() {
  const requirementId = newId();
  await f.db.requirements.create({
    data: {
      id: requirementId,
      tenantId: f.tenantId,
      projectId: f.projectId,
      code: `FIXTURE-R-${Date.now() % 1000000000}`,
      title: '用例来源',
      priority: 'P2',
      status: 'confirmed',
      createdBy: f.member.userId,
    },
  });
  const businessModuleId = newId();
  await f.db.requirementBusinessModules.create({
    data: {
      id: businessModuleId,
      tenantId: f.tenantId,
      projectId: f.projectId,
      requirementId,
      name: '功能验证',
    },
  });
  const response = await f.request(f.member, 'POST', `/requirements/${requirementId}/test-cases`, {
    businessModuleId,
    title: '直接执行用例',
    method: 'manual',
    steps: [{ action: '打开页面', expected: '显示目标页面内容' }],
  });
  expect(response.statusCode, response.body).toBe(200);
  return dto.testCaseResponse.parse(response.json<unknown>());
}
describe('case smoke results', () => {
  it('stores smoke notes independently of execution and keeps the latest write on replay', async () => {
    const row = await createCase();
    const path = `/test-cases/${row.id}/smoke-status`;
    expect(row).toMatchObject({ smokeStatus: 'pending', smokeNote: null });
    const request = {
      version: row.version,
      status: 'mock_passed',
      note: '  Mock 支付回调，已验证订单状态。  ',
    };
    for (const status of ['mock_passed', 'failed', 'blocked']) {
      expect(
        (await f.request(f.member, 'POST', path, { version: row.version, status, note: '  ' }))
          .statusCode,
      ).toBe(400);
    }
    expect((await f.request(f.outsider, 'POST', path, request)).statusCode).not.toBe(200);
    const key = newId();
    const saved = await f.request(f.member, 'POST', path, request, key);
    expect(saved.statusCode, saved.body).toBe(200);
    const first = dto.testCaseResponse.parse(saved.json<unknown>());
    expect(first).toMatchObject({
      smokeStatus: 'mock_passed',
      smokeNote: request.note.trim(),
      executionStatus: 'pending',
    });

    const supplemental = { ...request, note: '补充证据：已核对订单及支付状态。' };
    expect((await f.request(f.member, 'POST', path, supplemental)).statusCode).toBe(409);
    const updated = await f.request(f.member, 'POST', path, {
      ...supplemental,
      version: first.version,
    });
    expect(updated.statusCode, updated.body).toBe(200);
    const latest = dto.testCaseResponse.parse(updated.json<unknown>());
    expect(latest.smokeNote).toBe(supplemental.note);
    expect((await f.request(f.member, 'POST', path, request, key)).json<unknown>()).toEqual(
      saved.json<unknown>(),
    );
    expect(await f.db.testCases.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({
      version: latest.version,
      smokeNote: supplemental.note,
    });
    expect(
      await f.db.auditLogs.count({ where: { objectId: row.id, action: 'test_case.smoke' } }),
    ).toBe(2);

    const passed = await f.request(f.member, 'POST', path, {
      version: latest.version,
      status: 'passed',
    });
    expect(passed.statusCode, passed.body).toBe(200);
    expect(passed.json<unknown>()).toMatchObject({ smokeStatus: 'passed', smokeNote: null });
    const list = await f.request(
      f.member,
      'GET',
      `/test-cases?requirementId=${row.requirementId}&smokeStatus=passed`,
    );
    expect(list.statusCode, list.body).toBe(200);
    expect(dto.testCaseList.parse(list.json<unknown>()).items).toMatchObject([
      { id: row.id, smokeStatus: 'passed' },
    ]);
  });

  it('keeps formal and smoke results on unchanged input, resets changed steps, and upgrades old receipts', async () => {
    const row = await createCase();
    const base = `/test-cases/${row.id}`;
    const body = { version: row.version, status: 'passed' };
    const key = newId();
    const execution = await f.request(f.member, 'POST', `${base}/execution-status`, body, key);
    expect(execution.statusCode, execution.body).toBe(200);
    const formal = dto.testCaseResponse.parse(execution.json<unknown>());
    const { smokeStatus, smokeNote, ...oldReceipt } = formal;
    expect([smokeStatus, smokeNote]).toEqual(['pending', null]);
    await f.db.idempotencyKeys.updateMany({
      where: { tenantId: f.tenantId, scope: 'testing.cases.execution', key },
      data: { responseJson: { ...oldReceipt, applicabilityMd: '旧用例说明' } },
    });
    const saved = await f.request(f.member, 'POST', `${base}/smoke-status`, {
      version: formal.version,
      status: 'blocked',
      note: '测试账号暂无法完成支付。',
    });
    expect(saved.statusCode, saved.body).toBe(200);
    const current = dto.testCaseResponse.parse(saved.json<unknown>());
    const obsolete = await f.request(f.member, 'PATCH', base, {
      version: current.version,
      applicabilityMd: '旧格式提交',
    });
    expect(obsolete.statusCode, obsolete.body).toBe(400);
    const replay = await f.request(f.member, 'POST', `${base}/execution-status`, body, key);
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json<unknown>()).toEqual(formal);

    const unchanged = await f.request(f.member, 'PATCH', base, {
      version: current.version,
      title: '更新名称',
      method: current.method,
      preconditionMd: current.preconditionMd,
      steps: current.steps,
    });
    expect(unchanged.statusCode, unchanged.body).toBe(200);
    const edited = dto.testCaseResponse.parse(unchanged.json<unknown>());
    expect(edited).toMatchObject({
      executionStatus: 'passed',
      smokeStatus: 'blocked',
      smokeNote: current.smokeNote,
    });
    const changed = await f.request(f.member, 'PATCH', base, {
      version: edited.version,
      steps: [{ ...edited.steps[0], action: '使用支付账号打开页面' }],
    });
    expect(changed.statusCode, changed.body).toBe(200);
    const reset = dto.testCaseResponse.parse(changed.json<unknown>());
    expect(reset).toMatchObject({
      executionStatus: 'pending',
      smokeStatus: 'pending',
      smokeNote: null,
    });
    const retired = await f.request(f.member, 'POST', `${base}/retire`, { version: reset.version });
    expect(retired.statusCode, retired.body).toBe(200);
    expect(
      (
        await f.request(f.member, 'POST', `${base}/smoke-status`, {
          version: reset.version + 1,
          status: 'passed',
        })
      ).statusCode,
    ).toBe(409);
  });
});

describe('direct case execution', () => {
  it('stores three states, rejects stale versions and replays without reversing a later result', async () => {
    const row = await createCase();
    expect(row.executionStatus).toBe('pending');
    const key = newId();
    const body = {
      version: row.version,
      status: 'failed',
      summaryMd: '仅供审计角色复核的执行证据',
    };
    const failed = await f.request(
      f.member,
      'POST',
      `/test-cases/${row.id}/execution-status`,
      body,
      key,
    );
    expect(failed.statusCode, failed.body).toBe(200);
    const next = dto.testCaseResponse.parse(failed.json<unknown>());
    expect(next.executionStatus).toBe('failed');
    const detailPath = `/test-cases/${row.id}`;
    expect((await f.request(f.member, 'GET', detailPath)).json()).not.toHaveProperty(
      'latestExecution',
    );
    expect((await f.request(f.leader, 'GET', detailPath)).json()).toMatchObject({
      latestExecution: { summaryMd: body.summaryMd },
    });
    const stale = await f.request(f.member, 'POST', `/test-cases/${row.id}/execution-status`, {
      version: 0,
      status: 'passed',
    });
    expect(stale.statusCode).toBe(409);
    const pass = await f.request(f.member, 'POST', `/test-cases/${row.id}/execution-status`, {
      version: next.version,
      status: 'passed',
    });
    expect(pass.statusCode, pass.body).toBe(200);
    expect(
      (await f.request(f.member, 'POST', `/test-cases/${row.id}/execution-status`, body, key))
        .statusCode,
    ).toBe(200);
    expect(
      (await f.db.testCases.findUniqueOrThrow({ where: { id: row.id } })).executionStatus,
    ).toBe('passed');
  });
  it('rejects invalid states, nonmembers and cancelled requirements, and has no batch routes or tables', async () => {
    const row = await createCase();
    expect(
      (
        await f.request(f.member, 'POST', `/test-cases/${row.id}/execution-status`, {
          version: row.version,
          status: 'blocked',
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await f.request(f.outsider, 'POST', `/test-cases/${row.id}/execution-status`, {
          version: row.version,
          status: 'failed',
        })
      ).statusCode,
    ).not.toBe(200);
    await f.db.requirements.update({
      where: { id: row.requirementId },
      data: { status: 'cancelled' },
    });
    expect(
      (
        await f.request(f.member, 'POST', `/test-cases/${row.id}/execution-status`, {
          version: row.version,
          status: 'failed',
        })
      ).statusCode,
    ).toBe(409);
    expect((await f.request(f.member, 'GET', '/test-runs')).statusCode).toBe(404);
    expect(
      (await f.request(f.member, 'GET', `/requirements/${row.requirementId}/test-case-map`))
        .statusCode,
    ).toBe(404);
    const tables = await f.db.$queryRaw<
      { TABLE_NAME: string }[]
    >`SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('test_runs','test_run_items','test_case_clarifications')`;
    expect(tables).toHaveLength(0);
  });
  it('allows multiple defects per case, keeps the assignee empty and rejects a different project source', async () => {
    const row = await createCase();
    const key = newId();
    const body = {
      title: '按钮无响应',
      descriptionMd: '### 实际结果\n点击后无响应',
      sourceTestCaseId: row.id,
      assigneeId: null,
    };
    const first = await f.request(f.member, 'POST', '/defects', body, key);
    expect(first.statusCode, first.body).toBe(200);
    const replay = await f.request(f.member, 'POST', '/defects', body, key);
    expect(replay.json()).toEqual(first.json());
    const second = await f.request(f.member, 'POST', '/defects', { ...body, title: '另一处错误' });
    expect(second.statusCode, second.body).toBe(200);
    const defects = await f.db.defects.findMany({ where: { sourceTestCaseId: row.id } });
    expect(defects).toHaveLength(2);
    expect(defects.every((item) => item.assigneeId === null)).toBe(true);
    const other = await scopedFixture();
    try {
      const foreign = await other.db.testCases.create({
        data: {
          id: newId(),
          tenantId: other.tenantId,
          projectId: other.projectId,
          requirementId: (
            await other.db.requirements.create({
              data: {
                id: newId(),
                tenantId: other.tenantId,
                projectId: other.projectId,
                code: 'FIXTURE-R-999',
                title: 'other',
                priority: 'P2',
                createdBy: other.member.userId,
              },
            })
          ).id,
          code: 'FIXTURE-C-999',
          title: 'other',
          priority: 'P2',
          method: 'manual',
          stepsJson: [],
          sourceRefsJson: [],
          createdBy: other.member.userId,
          updatedBy: other.member.userId,
        },
      });
      expect(
        (await f.request(f.member, 'POST', '/defects', { ...body, sourceTestCaseId: foreign.id }))
          .statusCode,
      ).toBe(404);
    } finally {
      await other.cleanup();
    }
  });
  it('resets changed test content, preserves result when renaming, and refuses retired and archived writes', async () => {
    let row = await createCase();
    row = dto.testCaseResponse.parse(
      (
        await f.request(f.member, 'POST', `/test-cases/${row.id}/execution-status`, {
          version: row.version,
          status: 'passed',
        })
      ).json<unknown>(),
    );
    row = dto.testCaseResponse.parse(
      (
        await f.request(f.member, 'PATCH', `/test-cases/${row.id}`, {
          version: row.version,
          title: '新名称',
        })
      ).json<unknown>(),
    );
    expect(row.executionStatus).toBe('passed');
    row = dto.testCaseResponse.parse(
      (
        await f.request(f.member, 'PATCH', `/test-cases/${row.id}`, {
          version: row.version,
          preconditionMd: '已完成必要的账号准备',
        })
      ).json<unknown>(),
    );
    expect(row.executionStatus).toBe('pending');
    await f.db.testCases.update({ where: { id: row.id }, data: { state: 'retired' } });
    expect(
      (
        await f.request(f.member, 'POST', `/test-cases/${row.id}/execution-status`, {
          version: row.version,
          status: 'failed',
        })
      ).statusCode,
    ).toBe(409);
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
    try {
      expect(
        (
          await f.request(f.member, 'POST', `/test-cases/${row.id}/execution-status`, {
            version: row.version,
            status: 'failed',
          })
        ).statusCode,
      ).not.toBe(200);
    } finally {
      await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'active' } });
    }
  });
});
