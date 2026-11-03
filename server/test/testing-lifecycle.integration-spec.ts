import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { fixtureCode } from './support/business-code.js';
import { newId } from '../src/common/utils/id.js';
import type { Prisma } from '@prisma/client';
import { generationOutput } from '../src/modules/testing/dto/testing-generation.dto.js';
import { basisHash } from '../src/modules/testing/testing-source-revision.js';
import { runDetail } from '../src/modules/testing/dto/testing-runs.dto.js';

let f: ScopedFixture;

const envelope = <T extends z.ZodTypeAny>(schema: T) =>
  z.object({ code: z.number(), data: schema });

async function req(
  who: Parameters<typeof f.request>[0],
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  payload?: object,
  key = newId(),
) {
  return f.request(who, method, path, payload, key);
}

function ok(response: { statusCode: number; body: string }): unknown {
  expect(response.statusCode, response.body).toBeLessThan(500);
  const parsed = JSON.parse(response.body) as { code?: number; data?: unknown };
  if (parsed.code) console.log('NONZERO', response.statusCode, response.body.slice(0, 220));
  return parsed;
}

async function requirement(extra: Partial<Prisma.RequirementsUncheckedCreateInput> = {}) {
  return f.db.requirements.create({
    data: {
      id: newId(),
      tenantId: f.tenantId,
      projectId: f.projectId,
      code: fixtureCode('R'),
      title: '测试闭环需求',
      descriptionMd: '原始描述',
      priority: 'P2',
      status: 'confirmed',
      createdBy: f.leader.userId,
      ...extra,
    },
  });
}

const steps = [{ action: '打开页面', expected: '页面加载且显示列表' }];
const caseBody = {
  title: '列表加载',
  method: 'manual' as const,
  priority: 'P1' as const,
  steps,
  sourceRefs: [],
};

async function storedGeneration(
  source: Awaited<ReturnType<typeof requirement>>,
  output: z.input<typeof generationOutput>,
) {
  await f.db.tenantSettings.update({
    where: { tenantId: f.tenantId },
    data: { aiEnabled: true },
  });
  return f.db.aiRequests.create({
    data: {
      id: newId(),
      tenantId: f.tenantId,
      projectId: f.projectId,
      userId: f.leader.userId,
      sourceRequirementId: source.id,
      sourceVersion: source.version,
      feature: 'test_case_generation',
      requestKey: newId(),
      requestParamsJson: {
        sourceRequirementId: source.id,
        sourceVersion: source.version,
        baselineId: source.currentTestBasisId,
        testingRevision: source.testingRevision,
        basisHash: basisHash(source, [
          { kind: 'requirement', contentRevision: source.testingSourceRevision },
        ]),
      },
      responseJson: generationOutput.parse(output),
      requestMonth: new Date().toISOString().slice(0, 7),
      status: 'success',
      inputHash: 'a'.repeat(64),
      deadlineAt: new Date(Date.now() + 60_000),
    },
  });
}

let requirementId: string;

beforeAll(async () => {
  f = await scopedFixture();
  requirementId = (await requirement()).id;
});

afterAll(async () => {
  await f.cleanup();
});

describe('test cases lifecycle', () => {
  it('rejects stored proposals when source or collection changed, even with a refreshed client revision', async () => {
    for (const change of ['source', 'collection'] as const) {
      const source = await requirement();
      const request = await storedGeneration(source, {
        analysisComplete: true,
        coverage: [],
        questions: [],
        proposals: [],
      });
      await f.db.requirements.update({
        where: { id: source.id },
        data:
          change === 'source'
            ? {
                title: '已经改写的需求',
                version: { increment: 1 },
                testingSourceRevision: { increment: 1 },
              }
            : { testingRevision: { increment: 1 } },
      });
      const response = await req(
        f.leader,
        'POST',
        `/requirements/${source.id}/test-case-generations/${request.id}/confirm`,
        {
          requestId: request.id,
          selections: [],
          expectedBasisId: null,
          testingRevision: change === 'collection' ? 1 : 0,
        },
      );
      expect(response.statusCode, response.body).toBe(409);
      expect(await f.db.testBasisSnapshots.count({ where: { requirementId: source.id } })).toBe(0);
    }
  });

  it('applies full edited proposals to the new basis and preserves unresolved coverage with review reasons', async () => {
    const source = await requirement();
    const point = {
      pointId: 'P-1',
      kind: 'acceptance',
      source: 'requirement',
      quote: '验证登录成功',
    } as const;
    const extraPoint = { ...point, pointId: 'P-2', quote: '验证错误密码' };
    const confirmation = await req(
      f.leader,
      'POST',
      `/requirements/${source.id}/test-basis-confirmations`,
      {
        points: [point],
        sources: [{ kind: 'requirement' }],
        testingRevision: 0,
        expectedBasisId: null,
        coverageIssues: [{ pointId: 'P-1', kind: 'uncovered_point', reason: '尚未复核' }],
      },
    );
    const oldBasis = envelope(z.object({ basisId: z.string() })).parse(ok(confirmation)).data
      .basisId;
    const created = envelope(z.object({ id: z.string(), version: z.number() })).parse(
      ok(
        await req(f.leader, 'POST', `/requirements/${source.id}/test-cases`, {
          ...caseBody,
          reviewedBasisId: oldBasis,
        }),
      ),
    ).data;
    const current = await f.db.requirements.findUniqueOrThrow({ where: { id: source.id } });
    const draft = {
      ...caseBody,
      title: '登录异常',
      sourceRefs: [{ kind: 'basis_point' as const, id: 'P-1' }],
    };
    const request = await storedGeneration(current, {
      analysisComplete: false,
      basisPoints: [point, extraPoint],
      questions: [],
      coverage: [{ pointId: 'P-2', caseIds: [], status: 'uncovered', reason: '需补充边界用例' }],
      proposals: [
        {
          proposalId: 'update',
          operation: 'update',
          targetCaseId: created.id,
          expectedCaseVersion: created.version,
          sourceRefs: draft.sourceRefs,
          reason: '补全异常路径',
          caseDraft: draft,
        },
        {
          proposalId: 'add',
          operation: 'add',
          sourceRefs: [{ kind: 'basis_point', id: 'P-2' }],
          reason: '新增异常回归',
          caseDraft: { ...draft, title: '新增异常回归' },
        },
        {
          proposalId: 'unselected',
          operation: 'add',
          sourceRefs: [{ kind: 'basis_point', id: 'P-2' }],
          reason: '尚未采纳',
          caseDraft: draft,
        },
      ],
    });
    const response = await req(
      f.leader,
      'POST',
      `/requirements/${source.id}/test-case-generations/${request.id}/confirm`,
      {
        requestId: request.id,
        expectedBasisId: oldBasis,
        testingRevision: current.testingRevision,
        selections: [
          { proposalId: 'add' },
          {
            proposalId: 'update',
            caseDraft: {
              ...draft,
              steps: [{ action: '提交错误密码', expected: '提示认证失败并保留用户名' }],
              sourceRefs: [{ kind: 'basis_point', id: 'P-2' }],
            },
          },
        ],
        points: [point, extraPoint],
        resolvedCoverageIssues: [
          { pointId: 'P-1', kind: 'uncovered_point', reason: '已由人工登录回归覆盖' },
        ],
      },
    );
    expect(response.statusCode, response.body).toBe(200);
    const result = envelope(z.object({ basisId: z.string(), testingRevision: z.number() })).parse(
      ok(response),
    ).data;
    const row = await f.db.testCases.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.stepsJson).toMatchObject([
      { action: '提交错误密码', expected: '提示认证失败并保留用户名' },
    ]);
    expect(row.sourceRefsJson).toEqual([{ kind: 'basis_point', id: 'P-2' }]);
    expect(row.reviewedBasisId).toBe(result.basisId);
    const generatedCase = await f.db.testCases.findFirstOrThrow({
      where: { requirementId: source.id, title: '新增异常回归' },
    });
    expect(generatedCase.reviewedBasisId).toBe(result.basisId);
    const snapshot = await f.db.testBasisSnapshots.findUniqueOrThrow({
      where: { id: result.basisId },
    });
    expect(snapshot.snapshotJson).toMatchObject({
      testingRevision: result.testingRevision,
      resolvedCoverageIssues: [{ pointId: 'P-1', reason: '已由人工登录回归覆盖' }],
    });
    expect(snapshot.coverageIssuesJson).toMatchObject([
      { pointId: null, kind: 'unassessed_source' },
      { pointId: 'P-2', kind: 'uncovered_point' },
      { pointId: 'P-2', kind: 'unconfirmed_point' },
    ]);
    const run = await req(f.leader, 'POST', `/requirements/${source.id}/test-runs`, {
      requirementId: source.id,
      basisId: result.basisId,
      channel: 'human',
      caseIds: [row.id],
      caseVersions: { [row.id]: row.version },
      context: { environmentId: 'staging' },
    });
    expect(run.statusCode, run.body).toBe(200);
  });

  it('reuses an unchanged case without a replacement draft and skips a redundant model call', async () => {
    const source = await requirement();
    const point = {
      pointId: 'P-1',
      kind: 'acceptance',
      source: 'requirement',
      quote: '列表正确显示',
    } as const;
    const basis = envelope(z.object({ basisId: z.string() })).parse(
      ok(
        await req(f.leader, 'POST', `/requirements/${source.id}/test-basis-confirmations`, {
          points: [point],
          sources: [{ kind: 'requirement' }],
        }),
      ),
    ).data;
    const testCase = envelope(z.object({ id: z.string(), version: z.number() })).parse(
      ok(
        await req(f.leader, 'POST', `/requirements/${source.id}/test-cases`, {
          ...caseBody,
          reviewedBasisId: basis.basisId,
        }),
      ),
    ).data;
    const current = await f.db.requirements.findUniqueOrThrow({ where: { id: source.id } });
    const request = await storedGeneration(current, {
      analysisComplete: true,
      basisPoints: [point],
      questions: [],
      coverage: [{ pointId: 'P-1', caseIds: [testCase.id], status: 'covered', reason: '已覆盖' }],
      proposals: [
        {
          proposalId: 'reuse',
          operation: 'reuse',
          targetCaseId: testCase.id,
          expectedCaseVersion: testCase.version,
          reason: '无需修改',
          caseDraft: null,
        },
      ],
    });
    const confirmation = await req(
      f.leader,
      'POST',
      `/requirements/${source.id}/test-case-generations/${request.id}/confirm`,
      {
        requestId: request.id,
        selections: [{ proposalId: 'reuse' }],
        expectedBasisId: basis.basisId,
        testingRevision: current.testingRevision,
      },
    );
    expect(confirmation.statusCode, confirmation.body).toBe(200);
    const result = envelope(z.object({ basisId: z.string(), testingRevision: z.number() })).parse(
      ok(confirmation),
    ).data;
    const next = await req(f.leader, 'POST', `/requirements/${source.id}/test-case-generations`, {
      sourceVersion: source.version,
      testingRevision: result.testingRevision,
      expectedBasisId: result.basisId,
    });
    expect(next.statusCode, next.body).toBe(200);
    expect(
      envelope(z.object({ status: z.literal('up_to_date') })).parse(ok(next)).data.status,
    ).toBe('up_to_date');
    expect(await f.db.aiRequests.count({ where: { sourceRequirementId: source.id } })).toBe(1);
  });

  it('exposes the collection revision and filters dual-channel results before pagination', async () => {
    const item = await requirement({ title: '结果筛选需求' });
    const confirmation = await req(
      f.leader,
      'POST',
      `/requirements/${item.id}/test-basis-confirmations`,
      {
        points: [
          {
            pointId: 'result-point',
            kind: 'acceptance',
            source: 'requirement',
            quote: '页面应当显示筛选后的真实结果',
          },
        ],
        sources: [{ kind: 'requirement' }],
        testingRevision: 0,
        expectedBasisId: null,
      },
    );
    expect(confirmation.statusCode, confirmation.body).toBe(200);
    const basisId = envelope(z.object({ basisId: z.string() })).parse(ok(confirmation)).data
      .basisId;
    const cases = [];
    for (let index = 0; index < 3; index++) {
      const response = await req(f.leader, 'POST', `/requirements/${item.id}/test-cases`, {
        ...caseBody,
        title: `结果用例${index}`,
        reviewedBasisId: basisId,
      });
      expect(response.statusCode, response.body).toBe(200);
      cases.push(
        envelope(
          z.object({
            id: z.string(),
            version: z.number(),
            clarityRevision: z.number(),
            testingRevision: z.number(),
          }),
        ).parse(ok(response)).data,
      );
    }
    const [first, second] = cases;
    if (!first || !second) throw new Error('Missing cases');
    expect(cases.at(-1)?.testingRevision).toBe(4);
    const basis = envelope(
      z.object({
        testingRevision: z.number(),
        sourceRevisions: z.object({ testingSourceRevision: z.number() }),
      }),
    ).parse(ok(await req(f.leader, 'GET', `/requirements/${item.id}/test-basis`))).data;
    expect(basis.testingRevision).toBe(4);
    expect(basis.sourceRevisions.testingSourceRevision).toBe(0);
    for (const channel of ['human', 'ai'] as const) {
      const runId = newId();
      await f.db.testRuns.create({
        data: {
          id: runId,
          tenantId: f.tenantId,
          projectId: f.projectId,
          requirementId: item.id,
          basisId,
          channel,
          origin: channel === 'human' ? 'web' : 'mcp',
          ownerId: f.leader.userId,
          createdBy: f.leader.userId,
          contextJson: { environmentId: '预发布' },
          contextHash: 'a'.repeat(64),
          status: 'finished',
        },
      });
      await f.db.testRunItems.createMany({
        data: (channel === 'human' ? [first, second] : [first]).map((testCase) => ({
          id: newId(),
          tenantId: f.tenantId,
          projectId: f.projectId,
          runId,
          caseId: testCase.id,
          caseVersion: 0,
          clarityRevision: 0,
          caseSnapshotJson: {},
          status: channel === 'human' ? 'passed' : 'failed',
        })),
      });
    }
    const listSchema = envelope(
      z.object({
        items: z.array(
          z.object({
            id: z.string(),
            humanResult: z.object({ status: z.string(), current: z.boolean() }).nullable(),
            aiResult: z.object({ status: z.string(), current: z.boolean() }).nullable(),
            resultDisagreement: z.boolean(),
          }),
        ),
        total: z.number(),
        pageInfo: z.object({ hasMore: z.boolean(), nextCursor: z.string().nullable() }),
      }),
    );
    const filtered = await req(
      f.leader,
      'GET',
      `/test-cases?requirementId=${item.id}&humanStatus=passed&aiStatus=failed&resultDisagreement=true&limit=1`,
    );
    expect(filtered.statusCode, filtered.body).toBe(200);
    const data = listSchema.parse(ok(filtered)).data;
    expect(data.total).toBe(1);
    expect(data.items[0]?.id).toBe(first.id);
    expect(data.items[0]?.resultDisagreement).toBe(true);
    const paginated = await req(
      f.leader,
      'GET',
      `/test-cases?requirementId=${item.id}&humanStatus=passed&limit=1`,
    );
    const page = listSchema.parse(ok(paginated)).data;
    expect(page.total).toBe(2);
    expect(page.pageInfo.hasMore).toBe(true);
    const next = listSchema.parse(
      ok(
        await req(
          f.leader,
          'GET',
          `/test-cases?requirementId=${item.id}&humanStatus=passed&limit=1&cursor=${encodeURIComponent(page.pageInfo.nextCursor ?? '')}`,
        ),
      ),
    ).data;
    expect(next.total).toBe(2);
    expect(next.items[0]?.id).not.toBe(page.items[0]?.id);
    const edited = await req(f.leader, 'PATCH', `/test-cases/${first.id}`, {
      version: 0,
      testingRevision: basis.testingRevision,
      title: '修改后应使整批旧结果过期',
    });
    expect(edited.statusCode, edited.body).toBe(200);
    const after = listSchema.parse(
      ok(await req(f.leader, 'GET', `/test-cases?requirementId=${item.id}&humanStatus=passed`)),
    ).data;
    expect(after.total).toBe(0);
    const historical = listSchema.parse(
      ok(await req(f.leader, 'GET', `/test-cases?requirementId=${item.id}`)),
    ).data;
    expect(historical.items.find((row) => row.id === second.id)?.humanResult).toMatchObject({
      status: 'passed',
      current: false,
    });
    const stale = await req(f.leader, 'POST', `/requirements/${item.id}/test-basis-confirmations`, {
      points: [],
      sources: [{ kind: 'requirement' }],
      testingRevision: 4,
      expectedBasisId: basisId,
    });
    expect(stale.statusCode).toBe(409);
    const outsider = await req(
      f.outsider,
      'GET',
      `/test-cases?requirementId=${item.id}&humanStatus=passed`,
    );
    expect([403, 404]).toContain(outsider.statusCode);
  });

  it('creates, edits, retires and restores a case with version discipline', async () => {
    const created = envelope(
      z.object({
        id: z.string(),
        code: z.string(),
        version: z.number(),
        clarityRevision: z.number(),
      }),
    ).parse(
      ok(await req(f.leader, 'POST', `/requirements/${requirementId}/test-cases`, caseBody)),
    ).data;
    expect(created.code).toMatch(/SCOPED-C-\d+/);
    expect(created.version).toBe(0);

    // Vague expectation rejected
    const bad = ok(
      await req(f.leader, 'POST', `/requirements/${requirementId}/test-cases`, {
        ...caseBody,
        steps: [{ action: '操作', expected: '正常' }],
      }),
    ) as { code: number };
    expect(bad.code).toBe(1005);

    const reqRow = await f.db.requirements.findUniqueOrThrow({
      where: { id: requirementId },
      select: { testingRevision: true },
    });
    expect(reqRow.testingRevision).toBe(1);

    // Patch with wrong testingRevision → TEST_BASIS_MISMATCH
    const conflict = ok(
      await req(f.leader, 'PATCH', `/test-cases/${created.id}`, {
        version: 0,
        testingRevision: 99,
        title: '新标题',
      }),
    ) as { code: number };
    expect(conflict.code).not.toBe(0);

    const patchKey = newId();
    const patchBody = { version: 0, testingRevision: 1, title: '列表加载（修订）' };
    const patched = envelope(z.object({ version: z.number(), title: z.string() })).parse(
      ok(await req(f.leader, 'PATCH', `/test-cases/${created.id}`, patchBody, patchKey)),
    ).data;
    expect(patched.version).toBe(1);
    const replayedPatch = envelope(z.object({ version: z.number(), title: z.string() })).parse(
      ok(await req(f.leader, 'PATCH', `/test-cases/${created.id}`, patchBody, patchKey)),
    ).data;
    expect(replayedPatch.version).toBe(1);

    const retireKey = newId();
    const retired = envelope(z.object({ state: z.string() })).parse(
      ok(
        await req(
          f.leader,
          'POST',
          `/test-cases/${created.id}/retire`,
          {
            version: 1,
            testingRevision: 2,
          },
          retireKey,
        ),
      ),
    ).data;
    expect(retired.state).toBe('retired');
    const restored = envelope(z.object({ state: z.string() })).parse(
      ok(
        await req(f.leader, 'POST', `/test-cases/${created.id}/restore`, {
          version: 2,
          testingRevision: 3,
        }),
      ),
    ).data;
    expect(restored.state).toBe('active');
  });

  it('allows only one mutation for the same case and requirement versions', async () => {
    const isolatedRequirement = await requirement({ title: '并发修改用例需求' });
    const createResponse = await req(
      f.leader,
      'POST',
      `/requirements/${isolatedRequirement.id}/test-cases`,
      caseBody,
    );
    expect(createResponse.statusCode, createResponse.body).toBe(200);
    const created = envelope(z.object({ id: z.string() })).parse(ok(createResponse)).data;

    const patches = await Promise.all([
      req(
        f.leader,
        'PATCH',
        `/test-cases/${created.id}`,
        { version: 0, testingRevision: 1, title: '并发标题 A' },
        newId(),
      ),
      req(
        f.leader,
        'PATCH',
        `/test-cases/${created.id}`,
        { version: 0, testingRevision: 1, title: '并发标题 B' },
        newId(),
      ),
    ]);
    expect(patches.map((response) => response.statusCode).sort()).toEqual([200, 409]);
    const afterPatch = await f.db.testCases.findUniqueOrThrow({
      where: { id: created.id },
      select: { title: true, version: true },
    });
    expect(['并发标题 A', '并发标题 B']).toContain(afterPatch.title);
    expect(afterPatch.version).toBe(1);
    expect(
      (
        await f.db.requirements.findUniqueOrThrow({
          where: { id: isolatedRequirement.id },
          select: { testingRevision: true },
        })
      ).testingRevision,
    ).toBe(2);

    const retires = await Promise.all([
      req(
        f.leader,
        'POST',
        `/test-cases/${created.id}/retire`,
        { version: 1, testingRevision: 2 },
        newId(),
      ),
      req(
        f.leader,
        'POST',
        `/test-cases/${created.id}/retire`,
        { version: 1, testingRevision: 2 },
        newId(),
      ),
    ]);
    expect(retires.map((response) => response.statusCode).sort()).toEqual([200, 409]);
    const afterRetire = await f.db.testCases.findUniqueOrThrow({
      where: { id: created.id },
      select: { state: true, version: true },
    });
    expect(afterRetire).toEqual({ state: 'retired', version: 2 });
    expect(
      (
        await f.db.requirements.findUniqueOrThrow({
          where: { id: isolatedRequirement.id },
          select: { testingRevision: true },
        })
      ).testingRevision,
    ).toBe(3);
  });
});

describe('basis confirmation and source revision', () => {
  it('confirms a human baseline and reports content stability', async () => {
    const before = await f.db.requirements.findUniqueOrThrow({
      where: { id: requirementId },
      select: { testingRevision: true },
    });
    const confirmed = envelope(
      z.object({ basisId: z.string(), seq: z.number(), basisHash: z.string() }),
    ).parse(
      ok(
        await req(f.leader, 'POST', `/requirements/${requirementId}/test-basis-confirmations`, {
          points: [
            {
              pointId: 'p1',
              kind: 'acceptance',
              source: 'requirement',
              quote: '列表按周聚合显示',
            },
          ],
          sources: [{ kind: 'requirement' }],
          coverageIssues: [],
        }),
      ),
    ).data;
    expect(confirmed.seq).toBe(1);
    const after = await f.db.requirements.findUniqueOrThrow({
      where: { id: requirementId },
      select: { testingRevision: true, currentTestBasisId: true },
    });
    expect(after.currentTestBasisId).toBe(confirmed.basisId);
    expect(after.testingRevision).toBe(before.testingRevision + 1);

    const basis = envelope(
      z.object({ contentChanged: z.boolean(), currentBasisHash: z.string() }),
    ).parse(ok(await req(f.leader, 'GET', `/requirements/${requirementId}/test-basis`))).data;
    expect(basis.contentChanged).toBe(false);

    // Content edit through the REST patch bumps testingSourceRevision and flips contentChanged.
    ok(
      await req(f.leader, 'PATCH', `/requirements/${requirementId}`, {
        version: 0,
        descriptionMd: '修改后的描述',
      }),
    );
    const bumped = await f.db.requirements.findUniqueOrThrow({
      where: { id: requirementId },
      select: { testingSourceRevision: true },
    });
    expect(bumped.testingSourceRevision).toBe(1);
    const changed = envelope(z.object({ contentChanged: z.boolean() })).parse(
      ok(await req(f.leader, 'GET', `/requirements/${requirementId}/test-basis`)),
    ).data;
    expect(changed.contentChanged).toBe(true);
  });
});

describe('human run lifecycle', () => {
  it('reports failures using frozen steps and preserves their evidence after case edits', async () => {
    const source = await requirement();
    const basisResponse = await f.request(
      f.leader,
      'POST',
      `/requirements/${source.id}/test-basis-confirmations`,
      {
        points: [
          { pointId: 'p1', kind: 'acceptance', source: 'requirement', quote: '保存后提示成功' },
        ],
        sources: [{ kind: 'requirement' }],
        coverageIssues: [],
      },
    );
    expect(basisResponse.statusCode, basisResponse.body).toBe(200);
    const { basisId } = z.object({ basisId: z.string() }).parse(basisResponse.json<unknown>());
    const createdResponse = await f.request(
      f.leader,
      'POST',
      `/requirements/${source.id}/test-cases`,
      {
        ...caseBody,
        reviewedBasisId: basisId,
        steps: [
          { action: '打开表单', expected: '表单显示输入字段' },
          { action: '保存表单', expected: '保存后显示成功提示' },
        ],
      },
    );
    expect(createdResponse.statusCode, createdResponse.body).toBe(200);
    const created = z
      .object({ id: z.string(), version: z.number(), testingRevision: z.number() })
      .parse(createdResponse.json<unknown>());
    const runResponse = await f.request(f.leader, 'POST', `/requirements/${source.id}/test-runs`, {
      requirementId: source.id,
      basisId,
      channel: 'human',
      caseIds: [created.id],
      caseVersions: { [created.id]: created.version },
      context: { environmentId: 'regression-staging' },
    });
    expect(runResponse.statusCode, runResponse.body).toBe(200);
    const { runId } = z.object({ runId: z.string() }).parse(runResponse.json<unknown>());
    const startedResponse = await f.request(f.leader, 'POST', `/test-runs/${runId}/start`, {
      version: 0,
    });
    expect(startedResponse.statusCode, startedResponse.body).toBe(200);
    const started = z.object({ version: z.number() }).parse(startedResponse.json<unknown>());
    const before = runDetail.parse(
      (await f.request(f.leader, 'GET', `/test-runs/${runId}`)).json<unknown>(),
    );
    const item = before.items[0];
    if (!item || !item.steps[1]) throw new Error('Missing frozen run steps');
    expect(item.steps).toHaveLength(2);
    expect(item.steps[1]).toMatchObject({ action: '保存表单', expected: '保存后显示成功提示' });
    const path = `/test-runs/${runId}/items/${item.id}/human-result`;
    const body = {
      status: 'failed',
      version: item.version,
      observedMd: '保存后没有成功提示',
      failedStepId: item.steps[1].stepId,
      evidence: { refs: ['logs/save.txt'], notesMd: '浏览器控制台日志' },
    };
    const invalid = await f.request(f.leader, 'POST', path, { ...body, failedStepId: '1' });
    expect(invalid.statusCode, invalid.body).toBe(400);
    expect(
      await f.db.testRunItems.findUnique({
        where: { id: item.id },
        select: { status: true, version: true },
      }),
    ).toEqual({ status: 'not_run', version: item.version });
    const denied = await f.request(f.outsider, 'GET', `/test-runs/${runId}`);
    expect([403, 404]).toContain(denied.statusCode);
    const key = newId();
    const failed = await f.request(f.leader, 'POST', path, body, key);
    expect(failed.statusCode, failed.body).toBe(200);
    const replay = await f.request(f.leader, 'POST', path, body, key);
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json()).toEqual(failed.json());
    const finished = await f.request(f.leader, 'POST', `/test-runs/${runId}/finish`, {
      version: started.version,
    });
    expect(finished.statusCode, finished.body).toBe(200);
    const edit = await f.request(f.leader, 'PATCH', `/test-cases/${created.id}`, {
      version: created.version,
      testingRevision: created.testingRevision,
      steps: [{ action: '新的执行步骤', expected: '新的预期结果明确' }],
    });
    expect(edit.statusCode, edit.body).toBe(200);
    const history = runDetail.parse(
      (await f.request(f.leader, 'GET', `/test-runs/${runId}`)).json<unknown>(),
    );
    expect(history.items[0]).toMatchObject({
      steps: item.steps,
      status: 'failed',
      outdated: true,
      observedMd: body.observedMd,
      failedStepId: body.failedStepId,
      evidence: body.evidence,
    });
    expect(history.status).toBe('finished');
  });

  it('runs start → report → finish with CAS discipline', async () => {
    // Fresh requirement + case + basis for a clean validity chain.
    const req2 = await requirement();
    const basis = envelope(z.object({ basisId: z.string() })).parse(
      ok(
        await req(f.leader, 'POST', `/requirements/${req2.id}/test-basis-confirmations`, {
          points: [{ pointId: 'p1', kind: 'acceptance', source: 'requirement', quote: '加载成功' }],
          sources: [{ kind: 'requirement' }],
          coverageIssues: [],
        }),
      ),
    ).data;
    const created = envelope(z.object({ id: z.string(), version: z.number() })).parse(
      ok(
        await req(f.leader, 'POST', `/requirements/${req2.id}/test-cases`, {
          ...caseBody,
          reviewedBasisId: basis.basisId,
        }),
      ),
    ).data;
    const run = envelope(z.object({ runId: z.string() })).parse(
      ok(
        await req(f.leader, 'POST', `/requirements/${req2.id}/test-runs`, {
          requirementId: req2.id,
          basisId: basis.basisId,
          channel: 'human',
          caseIds: [created.id],
          caseVersions: { [created.id]: created.version },
          context: { environmentId: 'staging-1', repoRef: 'krflow/server' },
        }),
      ),
    ).data;
    expect(run.runId).toBeTruthy();

    // Start requires owner; member is rejected.
    const forbidden = ok(
      await req(f.member, 'POST', `/test-runs/${run.runId}/start`, { version: 0 }),
    ) as {
      code: number;
    };
    expect(forbidden.code).toBe(1003);

    const started = envelope(z.object({ status: z.string(), version: z.number() })).parse(
      ok(await req(f.leader, 'POST', `/test-runs/${run.runId}/start`, { version: 0 })),
    ).data;
    expect(started.status).toBe('running');

    const items = envelope(
      z.object({
        items: z.array(z.object({ id: z.string(), status: z.string(), version: z.number() })),
        validity: z.string(),
      }),
    ).parse(ok(await req(f.leader, 'GET', `/test-runs/${run.runId}`))).data;
    expect(items.validity).toBe('current');
    const item = items.items[0]!;
    expect(item.status).toBe('not_run');

    // Terminal override protection and failedStep validation.
    const passed = envelope(z.object({ status: z.string() })).parse(
      ok(
        await req(f.leader, 'POST', `/test-runs/${run.runId}/items/${item.id}/human-result`, {
          status: 'passed',
          version: item.version,
          observedMd: '实际观察：列表两秒内加载完成。',
          evidence: { refs: ['https://example.com/log'], notesMd: null },
        }),
      ),
    ).data;
    expect(passed.status).toBe('passed');
    const override = ok(
      await req(f.leader, 'POST', `/test-runs/${run.runId}/items/${item.id}/human-result`, {
        status: 'failed',
        version: item.version,
        observedMd: '试图覆盖终态。',
        failedStepId: 'whatever',
      }),
    ) as { code: number };
    expect(override.code).toBe(1008);

    const finished = envelope(z.object({ status: z.string() })).parse(
      ok(
        await req(f.leader, 'POST', `/test-runs/${run.runId}/finish`, { version: started.version }),
      ),
    ).data;
    expect(finished.status).toBe('finished');
  });

  it('rejects finish with open items and invalidates runs after content change', async () => {
    const req3 = await requirement();
    const basis = envelope(z.object({ basisId: z.string() })).parse(
      ok(
        await req(f.leader, 'POST', `/requirements/${req3.id}/test-basis-confirmations`, {
          points: [{ pointId: 'p1', kind: 'acceptance', source: 'requirement', quote: 'x' }],
          sources: [{ kind: 'requirement' }],
          coverageIssues: [],
        }),
      ),
    ).data;
    const created = envelope(z.object({ id: z.string(), version: z.number() })).parse(
      ok(
        await req(f.leader, 'POST', `/requirements/${req3.id}/test-cases`, {
          ...caseBody,
          reviewedBasisId: basis.basisId,
        }),
      ),
    ).data;
    const run = envelope(z.object({ runId: z.string() })).parse(
      ok(
        await req(f.leader, 'POST', `/requirements/${req3.id}/test-runs`, {
          requirementId: req3.id,
          basisId: basis.basisId,
          channel: 'human',
          caseIds: [created.id],
          caseVersions: { [created.id]: created.version },
          context: { environmentId: 'staging-1' },
        }),
      ),
    ).data;
    await req(f.leader, 'POST', `/test-runs/${run.runId}/start`, { version: 0 });
    const runItems = envelope(
      z.object({ items: z.array(z.object({ id: z.string(), version: z.number() })) }),
    ).parse(ok(await req(f.leader, 'GET', `/test-runs/${run.runId}`))).data;

    const early = ok(
      await req(f.leader, 'POST', `/test-runs/${run.runId}/finish`, { version: 1 }),
    ) as {
      code: number;
    };
    expect(early.code).toBe(1008);

    // Requirement content change via REST patch invalidates the in-flight run.
    ok(
      await req(f.leader, 'PATCH', `/requirements/${req3.id}`, {
        version: 0,
        descriptionMd: '内容又变了',
      }),
    );
    const invalid = ok(
      await req(
        f.leader,
        'POST',
        `/test-runs/${run.runId}/items/${runItems.items[0]!.id}/human-result`,
        {
          status: 'passed',
          version: runItems.items[0]!.version,
          observedMd: '迟到回写',
        },
      ),
    ) as { code: number };
    expect(invalid.code).toBe(1012); // SOURCE_CHANGED

    const detail = envelope(z.object({ validity: z.string() })).parse(
      ok(await req(f.leader, 'GET', `/test-runs/${run.runId}`)),
    ).data;
    expect(detail.validity).toBe('outdated');

    const outdatedPage = envelope(
      z.object({
        items: z.array(z.object({ id: z.string() })),
        total: z.number(),
        pageInfo: z.object({ hasMore: z.boolean(), nextCursor: z.string().nullable() }),
      }),
    ).parse(
      ok(
        await req(f.leader, 'GET', `/test-runs?requirementId=${req3.id}&validity=outdated&limit=1`),
      ),
    ).data;
    expect(outdatedPage.total).toBeGreaterThanOrEqual(1);
    expect(outdatedPage.items).toHaveLength(1);

    const cancelled = envelope(z.object({ status: z.string() })).parse(
      ok(await req(f.leader, 'POST', `/test-runs/${run.runId}/cancel`, { version: 1 })),
    ).data;
    expect(cancelled.status).toBe('cancelled');
  });
});

describe('clarifications', () => {
  it('blocks run creation with open marks and advances clarityRevision on resolve', async () => {
    const req4 = await requirement();
    const basis = envelope(z.object({ basisId: z.string() })).parse(
      ok(
        await req(f.leader, 'POST', `/requirements/${req4.id}/test-basis-confirmations`, {
          points: [{ pointId: 'p1', kind: 'acceptance', source: 'requirement', quote: 'y' }],
          sources: [{ kind: 'requirement' }],
          coverageIssues: [],
        }),
      ),
    ).data;
    const created = envelope(z.object({ id: z.string(), version: z.number() })).parse(
      ok(
        await req(f.leader, 'POST', `/requirements/${req4.id}/test-cases`, {
          ...caseBody,
          reviewedBasisId: basis.basisId,
        }),
      ),
    ).data;
    const mark = envelope(z.object({ id: z.string(), state: z.string() })).parse(
      ok(
        await req(f.leader, 'POST', `/test-cases/${created.id}/clarifications`, {
          caseVersion: created.version,
          issueType: 'unclear_expectation',
          questionMd: '预期里的"显示列表"是否要求排序？',
        }),
      ),
    ).data;
    expect(mark.state).toBe('open');

    const blocked = ok(
      await req(f.leader, 'POST', `/requirements/${req4.id}/test-runs`, {
        requirementId: req4.id,
        basisId: basis.basisId,
        channel: 'human',
        caseIds: [created.id],
        caseVersions: { [created.id]: created.version },
        context: { environmentId: 'staging-1' },
      }),
    ) as { code: number };
    expect(blocked.code).toBe(1008);

    const resolved = envelope(z.object({ caseClarityRevision: z.number() })).parse(
      ok(
        await req(f.leader, 'POST', `/test-cases/${created.id}/clarifications/${mark.id}/resolve`, {
          caseVersion: created.version,
          issueVersion: 0,
          clarityRevision: 0,
          resolution: 'case_updated',
          resolutionReasonMd: '按创建时间排序，已同步修改用例预期。',
          requireRetest: true,
        }),
      ),
    ).data;
    expect(resolved.caseClarityRevision).toBe(1);

    const afterResolve = await f.db.testCases.findUniqueOrThrow({
      where: { id: created.id },
      select: { clarityRevision: true },
    });
    expect(afterResolve.clarityRevision).toBe(1);
  });
});

describe('requirement deletion protection', () => {
  it('rejects physical delete when testing history exists', async () => {
    const req5 = await requirement();
    await req(f.leader, 'POST', `/requirements/${req5.id}/test-cases`, caseBody);
    // the REST delete lives at /requirements/:id (work-items controller); version is a query param.
    const response = await f.request(f.leader, 'DELETE', `/requirements/${req5.id}?version=0`);
    expect(response.statusCode).toBe(409);
    const body = JSON.parse(response.body) as { code: number };
    expect(body.code).toBe(1312); // REQUIREMENT_HAS_TESTING
  });
});
