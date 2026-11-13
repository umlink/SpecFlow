import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { newId } from '../src/common/utils/id.js';
import { AiProvider } from '../src/infrastructure/ai/ai-provider.js';
import { AiRuntime } from '../src/infrastructure/ai/ai-runtime.js';
import { requirementResponse } from '../src/modules/requirements/dto/requirements.dto.js';
import { testCaseResponse } from '../src/modules/testing/dto/testing.dto.js';
import * as gen from '../src/modules/testing/dto/testing-generation.dto.js';
import { scopedFixture, type ScopedFixture } from './support/scoped-fixture.js';

let f: ScopedFixture;
beforeAll(async () => {
  f = await scopedFixture();
  await f.db.tenantSettings.update({ where: { tenantId: f.tenantId }, data: { aiEnabled: true } });
  const providerId = newId();
  await f.db.aiProviders.create({
    data: {
      id: providerId,
      tenantId: f.tenantId,
      name: 'Testing AI fixture',
      baseUrl: 'https://model.example.test/v1',
      enabled: true,
      timeoutMs: 30000,
      ...f.app.get(AiRuntime).encrypt('test-only-key', f.tenantId, providerId),
    },
  });
  for (const feature of [
    'test_case_generation',
    'test_case_impact_analysis',
    'test_case_increment_generation',
  ]) {
    await f.db.aiFeatureConfigs.create({
      data: {
        id: newId(),
        tenantId: f.tenantId,
        feature,
        enabled: true,
        providerId,
        model: 'fixture',
        contextTokens: 100000,
      },
    });
  }
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await f?.cleanup();
});

async function requirement(withModule = true) {
  const response = await f.request(f.member, 'POST', '/requirements', {
    title: '自动测试 AI 场景',
    descriptionMd: '用户登录后查看个人主页。',
  });
  expect(response.statusCode, response.body).toBe(200);
  const row = requirementResponse.parse(response.json<unknown>());
  const moduleId = newId();
  if (withModule)
    await f.db.requirementBusinessModules.create({
      data: {
        id: moduleId,
        tenantId: f.tenantId,
        projectId: f.projectId,
        requirementId: row.id,
        name: '用户登录',
      },
    });
  return { id: row.id, moduleId };
}
function draft(moduleId: string, title = '登录成功后显示个人主页') {
  return {
    businessModuleId: moduleId,
    title,
    priority: 'P1',
    method: 'manual',
    preconditionMd: '用户账号有效',
    sourceRefs: [],
    steps: [{ action: '使用正确账号登录', expected: '个人主页显示当前用户姓名' }],
  };
}
function add(moduleId: string, proposalId = 'add-1') {
  return {
    proposalId,
    operation: 'add',
    businessModuleId: moduleId,
    reason: '覆盖正常登录流程',
    sourceRefs: [],
    caseDraft: draft(moduleId, proposalId),
  };
}
function model(output: unknown) {
  return vi.spyOn(f.app.get(AiProvider), 'complete').mockResolvedValue({
    content: JSON.stringify(output),
    httpStatus: 200,
    usage: { promptTokens: 100, completionTokens: 100, totalTokens: 200 },
  });
}
const analysis = {
  summary: '审查当前用例并补充正常场景。',
  changedSources: [],
  moduleImpacts: [],
  caseIssues: [],
  questions: [],
};
async function initial(id: string, key = newId()) {
  const response = await f.request(
    f.member,
    'POST',
    `/requirements/${id}/test-case-generations`,
    { mode: 'initial' },
    key,
  );
  expect(response.statusCode, response.body).toBe(200);
  return gen.generationStartResponse.parse(response.json<unknown>());
}
async function impact(id: string) {
  const response = await f.request(
    f.member,
    'POST',
    `/requirements/${id}/test-case-impact-analyses`,
  );
  expect(response.statusCode, response.body).toBe(200);
  return gen.impactAnalysisResponse.parse(response.json<unknown>());
}
async function createCase(id: string, moduleId: string) {
  const value = draft(moduleId);
  const response = await f.request(f.member, 'POST', `/requirements/${id}/test-cases`, {
    businessModuleId: value.businessModuleId,
    title: value.title,
    priority: value.priority,
    method: value.method,
    preconditionMd: value.preconditionMd,
    steps: value.steps,
    assigneeId: f.leader.userId,
  });
  expect(response.statusCode, response.body).toBe(200);
  return testCaseResponse.parse(response.json<unknown>());
}

describe('three-stage testing AI workflow', () => {
  it('keeps safe JSON and field-level failure diagnostics without accepting invalid cases', async () => {
    const row = await requirement();
    const provider = model({});
    for (const stage of ['json', 'schema'] as const) {
      provider.mockResolvedValue({
        content:
          stage === 'json'
            ? '{"proposals":['
            : JSON.stringify({ proposals: [{ proposalId: 'missing-fields' }] }),
        httpStatus: 200,
        usage: null,
      });
      const response = await f.request(
        f.member,
        'POST',
        `/requirements/${row.id}/test-case-generations`,
        { mode: 'initial' },
      );
      expect(response.statusCode, response.body).toBe(502);
      const id = z.object({ aiRequestId: z.uuid() }).parse(response.json<unknown>()).aiRequestId;
      const request = await f.db.aiRequests.findUniqueOrThrow({
        where: { id },
        select: { responseJson: true },
      });
      expect(request.responseJson).toMatchObject({ validationFailure: { stage } });
      expect(JSON.stringify(request.responseJson)).not.toContain('missing-fields');
      if (stage === 'schema') {
        const diagnostic = z
          .object({
            validationFailure: z.object({ issues: z.array(z.object({ path: z.string() })) }),
          })
          .parse(request.responseJson);
        expect(diagnostic.validationFailure.issues.map((issue) => issue.path)).toContain(
          'proposals.0.operation',
        );
      }
    }
    expect(await f.db.testCases.count({ where: { requirementId: row.id } })).toBe(0);
  });
  it('instructs the model about complete nested output fields and allowed values in all three phases', async () => {
    const row = await requirement();
    const provider = model({ proposals: [] });
    await initial(row.id);
    const firstSystem = provider.mock.calls.at(-1)?.[0].system ?? '';
    expect(provider.mock.calls.at(-1)?.[0].outputMode).toBe('json');
    for (const field of [
      '"proposalId"',
      '"caseDraft"',
      '"businessModuleId"',
      '"expected"',
      '"manual"',
      '"browser"',
    ])
      expect(firstSystem).toContain(field);
    provider.mockResolvedValue({ content: JSON.stringify(analysis), httpStatus: 200, usage: null });
    const inspected = await impact(row.id);
    const impactSystem = provider.mock.calls.at(-1)?.[0].system ?? '';
    for (const field of ['"moduleImpacts"', '"suggestedOperation"', '"sourceRefs"', '"prototype"'])
      expect(impactSystem).toContain(field);
    provider.mockResolvedValue({
      content: JSON.stringify({ proposals: [] }),
      httpStatus: 200,
      usage: null,
    });
    const generated = await f.request(
      f.member,
      'POST',
      `/requirements/${row.id}/test-case-generations`,
      {
        mode: 'incremental',
        analysisRequestId: inspected.requestId,
      },
    );
    expect(generated.statusCode, generated.body).toBe(200);
    const incrementalSystem = provider.mock.calls.at(-1)?.[0].system ?? '';
    for (const field of ['"targetCaseId"', '"caseDraft"', '"retire"', '"expected"'])
      expect(incrementalSystem).toContain(field);
  });
  it('requires modules, confirms only selected proposals and replays without duplicate calls or cases', async () => {
    const missing = await requirement(false);
    const provider = model({ proposals: [] });
    expect(
      (
        await f.request(f.member, 'POST', `/requirements/${missing.id}/test-case-generations`, {
          mode: 'initial',
        })
      ).statusCode,
    ).toBe(400);
    expect(provider).not.toHaveBeenCalled();
    const row = await requirement();
    provider.mockResolvedValue({
      content: JSON.stringify({ proposals: [add(row.moduleId), add(row.moduleId, 'add-2')] }),
      httpStatus: 200,
      usage: { promptTokens: 100, completionTokens: 100, totalTokens: 200 },
    });
    const key = newId();
    const generated = await initial(row.id, key);
    expect((await initial(row.id, key)).requestId).toBe(generated.requestId);
    expect(provider).toHaveBeenCalledTimes(1);
    expect(await f.db.testCases.count({ where: { requirementId: row.id } })).toBe(0);
    const path = `/requirements/${row.id}/test-case-generations/${generated.requestId}/confirm`;
    const body = { selections: [{ proposalId: 'add-1' }] },
      confirmKey = newId();
    const saved = await f.request(f.member, 'POST', path, body, confirmKey);
    expect(saved.statusCode, saved.body).toBe(200);
    const ids = gen.generationConfirmResponse.parse(saved.json<unknown>()).addedCaseIds;
    expect(ids).toHaveLength(1);
    expect((await f.request(f.member, 'POST', path, body, confirmKey)).json()).toEqual(
      saved.json(),
    );
    expect(await f.db.testCases.count({ where: { requirementId: row.id } })).toBe(1);
    expect((await f.db.testCases.findUniqueOrThrow({ where: { id: ids[0] } })).assigneeId).toBe(
      f.member.userId,
    );
    expect((await f.request(f.member, 'POST', path, body)).statusCode).toBe(409);
    await f.db.projectMembers.update({
      where: { projectId_userId: { projectId: f.projectId, userId: f.member.userId } },
      data: { status: 'removed' },
    });
    try {
      expect((await f.request(f.member, 'POST', path, body, confirmKey)).statusCode).toBe(404);
    } finally {
      await f.db.projectMembers.update({
        where: { projectId_userId: { projectId: f.projectId, userId: f.member.userId } },
        data: { status: 'active' },
      });
    }
  });

  it('analyzes unchanged sources and permits stale AI edits while preserving the current owner', async () => {
    const row = await requirement();
    let current = await createCase(row.id, row.moduleId);
    const executed = await f.request(
      f.member,
      'POST',
      `/test-cases/${current.id}/execution-status`,
      {
        version: current.version,
        status: 'passed',
      },
    );
    expect(executed.statusCode, executed.body).toBe(200);
    current = testCaseResponse.parse(executed.json<unknown>());
    const provider = model(analysis);
    const reviewed = await impact(row.id);
    expect(provider).toHaveBeenCalledTimes(1);
    provider.mockResolvedValue({
      content: JSON.stringify({
        proposals: [
          {
            proposalId: 'update-1',
            operation: 'update',
            businessModuleId: row.moduleId,
            targetCaseId: current.id,
            reason: '预期结果更明确',
            sourceRefs: [],
            beforeCase: draft(row.moduleId, '模型伪造的旧名称'),
            caseDraft: {
              ...draft(row.moduleId, 'AI 更新用例'),
              preconditionMd: '账号有效且已开启登录权限',
            },
          },
        ],
      }),
      httpStatus: 200,
      usage: { promptTokens: 100, completionTokens: 100, totalTokens: 200 },
    });
    const increment = await f.request(
      f.member,
      'POST',
      `/requirements/${row.id}/test-case-generations`,
      {
        mode: 'incremental',
        analysisRequestId: reviewed.requestId,
      },
    );
    expect(increment.statusCode, increment.body).toBe(200);
    const generated = gen.generationStartResponse.parse(increment.json<unknown>());
    expect(generated.output?.proposals[0]?.beforeCase?.title).toBe(current.title);
    expect(
      (
        await f.request(f.member, 'PATCH', `/test-cases/${current.id}`, {
          version: current.version,
          title: '生成后的人工改名',
        })
      ).statusCode,
    ).toBe(200);
    const queried = await f.request(
      f.member,
      'GET',
      `/requirements/${row.id}/test-case-ai-requests/${generated.requestId}`,
    );
    expect(queried.statusCode, queried.body).toBe(200);
    expect(
      gen.generationRequestResponse.parse(queried.json<unknown>()).output?.proposals[0]?.beforeCase
        ?.title,
    ).toBe(current.title);
    expect(
      (
        await f.request(f.member, 'PATCH', `/requirements/${row.id}`, {
          version: 0,
          descriptionMd: '生成后又更新了描述。',
        })
      ).statusCode,
    ).toBe(200);
    const saved = await f.request(
      f.member,
      'POST',
      `/requirements/${row.id}/test-case-generations/${generated.requestId}/confirm`,
      {
        selections: [{ proposalId: 'update-1' }],
      },
    );
    expect(saved.statusCode, saved.body).toBe(200);
    const updated = await f.db.testCases.findUniqueOrThrow({ where: { id: current.id } });
    expect(updated.title).toBe('AI 更新用例');
    expect(updated.assigneeId).toBe(f.leader.userId);
    expect(updated.executionStatus).toBe('pending');
  });

  it('rejects foreign module IDs and duplicate proposal or target IDs before persistence', async () => {
    const row = await requirement();
    const foreign = await requirement();
    const provider = model({ proposals: [add(foreign.moduleId)] });
    const path = `/requirements/${row.id}/test-case-generations`;
    const foreignResponse = await f.request(f.member, 'POST', path, { mode: 'initial' });
    expect(foreignResponse.statusCode).toBe(502);
    const foreignRequestId = z
      .object({ aiRequestId: z.uuid() })
      .parse(foreignResponse.json<unknown>()).aiRequestId;
    expect(
      (
        await f.db.aiRequests.findUniqueOrThrow({
          where: { id: foreignRequestId },
          select: { responseJson: true },
        })
      ).responseJson,
    ).toMatchObject({ validationFailure: { stage: 'source', reason: 'Unknown business module.' } });
    provider.mockResolvedValue({
      content: JSON.stringify({ proposals: [add(row.moduleId), add(row.moduleId)] }),
      httpStatus: 200,
      usage: { promptTokens: 100, completionTokens: 100, totalTokens: 200 },
    });
    expect((await f.request(f.member, 'POST', path, { mode: 'initial' })).statusCode).toBe(502);
    expect(await f.db.testCases.count({ where: { requirementId: row.id } })).toBe(0);
    const current = await createCase(row.id, row.moduleId);
    provider.mockResolvedValue({
      content: JSON.stringify(analysis),
      httpStatus: 200,
      usage: { promptTokens: 100, completionTokens: 100, totalTokens: 200 },
    });
    const reviewed = await impact(row.id);
    provider.mockResolvedValue({
      content: JSON.stringify({
        proposals: ['update', 'retire'].map((operation) => ({
          proposalId: operation,
          operation,
          businessModuleId: row.moduleId,
          targetCaseId: current.id,
          reason: '重复目标',
          sourceRefs: [],
          ...(operation === 'update' ? { caseDraft: draft(row.moduleId) } : {}),
        })),
      }),
      httpStatus: 200,
      usage: { promptTokens: 100, completionTokens: 100, totalTokens: 200 },
    });
    expect(
      (
        await f.request(f.member, 'POST', path, {
          mode: 'incremental',
          analysisRequestId: reviewed.requestId,
        })
      ).statusCode,
    ).toBe(502);
    expect((await f.db.testCases.findUniqueOrThrow({ where: { id: current.id } })).state).toBe(
      'active',
    );
  });

  it('isolates requests by user and requirement and rejects duplicate selections atomically', async () => {
    const row = await requirement(),
      other = await requirement();
    model({ proposals: [add(row.moduleId)] });
    const generated = await initial(row.id);
    const path = `/requirements/${row.id}/test-case-ai-requests/${generated.requestId}`;
    expect((await f.request(f.leader, 'GET', path)).statusCode).toBe(404);
    expect((await f.request(f.outsider, 'GET', path)).statusCode).toBe(404);
    expect(
      (
        await f.request(
          f.member,
          'GET',
          `/requirements/${other.id}/test-case-ai-requests/${generated.requestId}`,
        )
      ).statusCode,
    ).toBe(404);
    const confirmed = await f.request(
      f.member,
      'POST',
      `/requirements/${row.id}/test-case-generations/${generated.requestId}/confirm`,
      {
        selections: [{ proposalId: 'add-1' }, { proposalId: 'add-1' }],
      },
    );
    expect(confirmed.statusCode, confirmed.body).toBe(400);
    expect(await f.db.testCases.count({ where: { requirementId: row.id } })).toBe(0);
  });

  it('counts retired cases independently and analyzes more than thirty existing cases', async () => {
    const row = await requirement();
    await f.db.testCases.createMany({
      data: Array.from({ length: 31 }, (_, index) => ({
        id: newId(),
        tenantId: f.tenantId,
        projectId: f.projectId,
        requirementId: row.id,
        businessModuleId: row.moduleId,
        code: `AI-${row.id.slice(-8)}-${index}`,
        title: `已有用例 ${index}`,
        priority: 'P2',
        method: 'manual',
        state: 'retired',
        sourceRefsJson: [],
        stepsJson: [{ stepId: 's1', action: '打开页面', expected: '页面显示正确内容' }],
        createdBy: f.member.userId,
        updatedBy: f.member.userId,
      })),
    });
    const response = await f.request(
      f.member,
      'GET',
      `/requirements/${row.id}/test-case-ai-context`,
    );
    expect(response.statusCode, response.body).toBe(200);
    expect(gen.aiContextResponse.parse(response.json<unknown>()).hasCases).toBe(true);
    const provider = model(analysis);
    await impact(row.id);
    expect(provider).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(provider.mock.calls)).toContain('已有用例 30');
  });

  it('can retire an unclassified case without modules and preserves its result and owner', async () => {
    const row = await requirement(false);
    const id = newId();
    await f.db.testCases.create({
      data: {
        id,
        tenantId: f.tenantId,
        projectId: f.projectId,
        requirementId: row.id,
        code: 'RETIRE-' + id.slice(-8),
        title: '已删除业务模块的用例',
        priority: 'P2',
        method: 'manual',
        executionStatus: 'failed',
        assigneeId: f.leader.userId,
        stepsJson: [{ stepId: 's1', action: '执行旧操作', expected: '旧功能显示正确内容' }],
        sourceRefsJson: [],
        createdBy: f.member.userId,
        updatedBy: f.member.userId,
      },
    });
    const provider = model(analysis);
    const reviewed = await impact(row.id);
    provider.mockResolvedValue({
      content: JSON.stringify({
        proposals: [
          {
            proposalId: 'retire-1',
            operation: 'retire',
            businessModuleId: null,
            targetCaseId: id,
            reason: '旧功能已移除',
            sourceRefs: [],
          },
        ],
      }),
      httpStatus: 200,
      usage: { promptTokens: 100, completionTokens: 100, totalTokens: 200 },
    });
    const response = await f.request(
      f.member,
      'POST',
      `/requirements/${row.id}/test-case-generations`,
      {
        mode: 'incremental',
        analysisRequestId: reviewed.requestId,
      },
    );
    expect(response.statusCode, response.body).toBe(200);
    const generated = gen.generationStartResponse.parse(response.json<unknown>());
    const confirmed = await f.request(
      f.member,
      'POST',
      `/requirements/${row.id}/test-case-generations/${generated.requestId}/confirm`,
      {
        selections: [{ proposalId: 'retire-1' }],
      },
    );
    expect(confirmed.statusCode, confirmed.body).toBe(200);
    const retired = await f.db.testCases.findUniqueOrThrow({ where: { id } });
    expect(retired.state).toBe('retired');
    expect(retired.executionStatus).toBe('failed');
    expect(retired.assigneeId).toBe(f.leader.userId);
  });
});
