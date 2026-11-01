import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { fixtureCode } from './support/business-code.js';
import { newId } from '../src/common/utils/id.js';
import type { Prisma } from '@prisma/client';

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
  method: 'manual',
  priority: 'P1',
  steps,
  sourceRefs: [],
};

let requirementId: string;

beforeAll(async () => {
  f = await scopedFixture();
  requirementId = (await requirement()).id;
});

afterAll(async () => {
  await f.cleanup();
});

describe('test cases lifecycle', () => {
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
