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
describe('direct case execution', () => {
  it('stores three states, rejects stale versions and replays without reversing a later result', async () => {
    const row = await createCase();
    expect(row.executionStatus).toBe('pending');
    const key = newId();
    const body = { version: row.version, status: 'failed' };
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
