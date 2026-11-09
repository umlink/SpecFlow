import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { z } from 'zod';
import { mockApi, tenantA } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010';
const requirementId = '00000000-0000-4000-8000-000000000012';
const basisId = '00000000-0000-4000-8000-000000000080';
const requestId = '00000000-0000-4000-8000-000000000081';
const runId = '00000000-0000-4000-8000-000000000082';
const documentId = '00000000-0000-4000-8000-000000000083';
const removedDocumentId = '00000000-0000-4000-8000-000000000084';
const user = { id: '00000000-0000-4000-8000-000000000003', displayName: '林沐' };
const prefix = `/organizations/${tenantA}/projects/${projectId}/test-cases`;
const caseShape = (index: number) => ({
  id: `00000000-0000-4000-8000-${String(index + 90).padStart(12, '0')}`,
  code: `FLOW-C-${index + 1}`,
  title: `登录验证用例${index + 1}`,
  projectId,
  requirementId,
  priority: 'P1',
  method: 'manual',
  state: 'active',
  reviewedBasisId: basisId,
  version: 3,
  clarityRevision: 0,
  testingRevision: 7,
  humanResult: { runId, status: 'passed', contextHash: 'same-environment', current: true },
  aiResult: { runId: requestId, status: 'failed', contextHash: 'same-environment', current: true },
  openClarifications: 0,
  resultDisagreement: true,
  createdBy: user,
  updatedBy: user,
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
  objectiveMd: '验证登录边界',
  preconditionMd: '账号有效',
  testDataMd: '普通账号',
  applicabilityMd: null,
  sourceRefs: [{ kind: 'basis_point', id: 'P-1' }],
  steps: [{ stepId: 'step-1', action: '输入正确密码', expected: '显示当前账号的工作台' }],
});

async function fixture(page: Page, withDocuments = false, asyncGeneration = false) {
  await mockApi(page);
  const rows = [caseShape(0), caseShape(1)] as const;
  const state = {
    generated: [] as unknown[],
    confirmed: [] as unknown[],
    runs: [] as unknown[],
    patched: [] as unknown[],
    basisConfirmed: [] as unknown[],
    filters: [] as string[],
    runFilters: [] as string[],
    conflict: false,
    generationOutput: null as unknown,
  };
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const json = (data: unknown) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          data,
          success: true,
          message: 'OK',
          requestId: 'testing-fixture',
        }),
      });
    if (path.endsWith('/test-basis'))
      return json({
        testingRevision: 7,
        id: basisId,
        seq: 1,
        basisHash: 'a'.repeat(64),
        origin: 'human',
        createdAt: '2026-11-01T00:00:00Z',
        sourceRevisions: {
          testingSourceRevision: 2,
          sources: [
            { kind: 'requirement' },
            ...(withDocuments
              ? [{ kind: 'document', documentId: removedDocumentId, contentRevision: 1 }]
              : []),
          ],
        },
        currentBasisHash: 'a'.repeat(64),
        contentChanged: false,
        points: [
          { pointId: 'P-1', kind: 'acceptance', source: 'requirement', quote: '登录后显示工作台' },
          ...(withDocuments
            ? [
                {
                  pointId: 'P-removed',
                  kind: 'scenario',
                  source: 'document',
                  documentId: removedDocumentId,
                  quote: '旧资料登录说明',
                },
              ]
            : []),
        ],
        coverageIssues: withDocuments
          ? [{ pointId: 'P-1', kind: 'uncovered_point', reason: '等待人工核对' }]
          : [],
      });
    if (path.endsWith('/test-basis-confirmations')) {
      const body: unknown = request.postDataJSON();
      state.basisConfirmed.push(body);
      return json({ basisId, seq: 2, basisHash: 'b'.repeat(64), testingRevision: 8 });
    }
    if (path.endsWith('/resources'))
      return json({
        treeVersion: 1,
        prdVersion: 1,
        items: withDocuments
          ? [
              {
                id: documentId,
                category: 'prd',
                nodeType: 'file',
                parentId: null,
                name: '登录PRD',
                sortOrder: 0,
                attachmentId: null,
                contentRevision: 3,
                version: 0,
                createdBy: user.id,
                uploaderId: user.id,
                updatedAt: '2026-11-01T00:00:00Z',
                mimeType: 'text/markdown',
                sizeBytes: 100,
              },
            ]
          : [],
        previewAvailable: false,
        canManage: true,
      });
    if (path.endsWith('/test-cases') && request.method() === 'GET') {
      state.filters.push(url.search);
      return json({ items: rows, total: 2, pageInfo: { hasMore: false, nextCursor: null } });
    }
    const row = rows.find((item) => path.endsWith(`/test-cases/${item.id}`));
    if (row && request.method() === 'GET') return json(row);
    if (row && request.method() === 'PATCH') {
      const body: unknown = request.postDataJSON();
      state.patched.push(body);
      if (state.conflict)
        return route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({
            code: 1007,
            data: null,
            success: false,
            message: '版本已变化',
            requestId: 'testing-fixture',
          }),
        });
      return json({ ...row, ...z.object({ title: z.string() }).parse(body) });
    }
    if (path.endsWith('/clarifications')) return json({ items: [], total: 0 });
    if (path.endsWith('/test-case-generations') && request.method() === 'POST') {
      const body: unknown = request.postDataJSON();
      state.generated.push(body);
      const output = {
        analysisComplete: !asyncGeneration,
        basisPoints: [],
        coverage: [],
        questions: [],
        proposals: [
          {
            proposalId: 'proposal-1',
            operation: 'update',
            targetCaseId: rows[0].id,
            expectedCaseVersion: 3,
            reason: '补充错误密码的异常分支',
            sourceRefs: [],
            caseDraft: {
              title: '登录验证建议',
              priority: 'P1',
              method: 'manual',
              objectiveMd: '登录边界',
              preconditionMd: '账号有效',
              testDataMd: '错误密码',
              applicabilityMd: null,
              steps: [
                { stepId: 'step-1', action: '输入错误密码', expected: '保留用户名并提示认证失败' },
              ],
              sourceRefs: [],
            },
          },
        ],
      };
      state.generationOutput = output;
      return json(
        asyncGeneration
          ? { requestId, status: 'processing' }
          : { requestId, status: 'success', ...output },
      );
    }
    if (path.endsWith(`/test-case-generations/${requestId}`))
      return json({
        requestId,
        status: 'success',
        errorCode: null,
        confirmedAt: null,
        output: state.generationOutput,
      });
    if (path.endsWith(`/test-case-generations/${requestId}/confirm`)) {
      const body: unknown = request.postDataJSON();
      state.confirmed.push(body);
      return json({
        requestId,
        basisId,
        testingRevision: 8,
        addedCaseIds: [],
        updatedCaseIds: [rows[0].id],
        retiredCaseIds: [],
        reusedCaseIds: [],
      });
    }
    if (path.endsWith('/test-runs')) {
      if (request.method() === 'POST') {
        const body: unknown = request.postDataJSON();
        state.runs.push(body);
        return json({ runId, status: 'pending' });
      }
      state.runFilters.push(url.search);
      return json({ items: [], total: 0, pageInfo: { hasMore: false, nextCursor: null } });
    }
    if (path.endsWith(`/test-runs/${runId}`))
      return json({
        id: runId,
        projectId,
        requirementId,
        basisId,
        channel: 'human',
        origin: 'web',
        ownerId: user.id,
        status: 'pending',
        version: 0,
        context: { environmentId: '预发布 Chrome' },
        itemCount: 1,
        iterationId: null,
        iterationName: null,
        createdAt: '2026-11-01T00:00:00Z',
        startedAt: null,
        finishedAt: null,
        validity: 'current',
        resultCounts: { not_run: 1 },
        items: [],
      });
    return route.fallback();
  });
  await page.goto('/login');
  await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
  await page.getByLabel('密码', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.getByRole('button', { name: /星河研发团队/ }).click();
  await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();
  await page.goto(`${prefix}?requirementId=${requirementId}`);
  await expect(page.getByText('登录验证用例1', { exact: true })).toBeVisible();
  await page.waitForLoadState('networkidle');
  return { state, rows };
}

for (const width of [1440, 1280, 1024])
  test(`testing selection and proposal review at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const { state, rows } = await fixture(page);
    await expect(page.getByText('人工：通过', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('AI：失败', { exact: true }).first()).toBeVisible();
    await page.getByRole('button', { name: '人工结果筛选' }).click();
    await page.getByRole('menuitemradio', { name: '通过', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'AI结果筛选' }).click();
    await page.getByRole('menuitemradio', { name: '失败', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('checkbox', { name: '结果不一致', exact: true }).click();
    await expect(page.getByRole('checkbox', { name: '结果不一致', exact: true })).toBeChecked();
    await expect
      .poll(() => {
        const filters = new URLSearchParams(state.filters.at(-1));
        return [
          filters.get('humanStatus'),
          filters.get('aiStatus'),
          filters.get('resultDisagreement'),
        ];
      })
      .toEqual(['passed', 'failed', 'true']);
    await page.getByLabel('选择 FLOW-C-2', { exact: true }).check();
    await page.getByLabel('目标环境', { exact: true }).fill('预发布 Chrome');
    await page.getByRole('button', { name: '创建人工批次（已选 1/100）', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(
      z
        .object({ caseIds: z.array(z.string()), context: z.object({ environmentId: z.string() }) })
        .parse(state.runs[0]),
    ).toEqual({ caseIds: [rows[1].id], context: { environmentId: '预发布 Chrome' } });
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: '分析当前变更', exact: true }).click();
    await expect(page.getByText('补充错误密码的异常分支', { exact: true })).toBeVisible();
    expect(
      z.object({ testingRevision: z.number() }).parse(state.generated[0]).testingRevision,
    ).toBe(7);
    await page.getByRole('button', { name: '查看完整内容与修改对照', exact: true }).click();
    await expect(page.getByText('输入正确密码', { exact: true })).toBeVisible();
    await page.getByLabel('建议预期 1', { exact: true }).fill('显示明确的失败原因且保留用户名');
    await page.getByRole('button', { name: '收起用例内容', exact: true }).click();
    await page.getByRole('button', { name: '查看完整内容与修改对照', exact: true }).click();
    await expect(page.getByLabel('建议预期 1', { exact: true })).toHaveText(
      '显示明确的失败原因且保留用户名',
    );
    await page.screenshot({ path: `test-results/testing-proposals-${width}.png`, fullPage: true });
    await expect(page.getByRole('button', { name: /确认选中的建议/ })).toBeDisabled();
    await page.getByRole('button', { name: '保留编辑草稿', exact: true }).click();
    await page.getByRole('button', { name: /确认选中的建议/ }).click();
    await expect.poll(() => state.confirmed.length).toBe(1);
    expect(
      z
        .object({
          testingRevision: z.number(),
          selections: z.array(
            z.object({
              caseDraft: z.object({ steps: z.array(z.object({ expected: z.string() })) }),
            }),
          ),
        })
        .parse(state.confirmed[0]),
    ).toMatchObject({
      testingRevision: 7,
      selections: [{ caseDraft: { steps: [{ expected: '显示明确的失败原因且保留用户名' }] } }],
    });
    await expect(page.locator('body')).toHaveJSProperty('scrollWidth', width);
    await page.screenshot({ path: `test-results/testing-workflow-${width}.png`, fullPage: true });
    await page.getByRole('tab', { name: '执行记录', exact: true }).click();
    await expect(page.getByRole('button', { name: '执行通道' })).toBeVisible();
    await page.getByRole('button', { name: '执行通道' }).click();
    await page.getByRole('menuitemradio', { name: 'AI客户端自报', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: '需求范围' }).click();
    await page.getByRole('menuitemradio', { name: '全部需求', exact: true }).click();
    await expect
      .poll(() => {
        const filters = new URLSearchParams(state.runFilters.at(-1));
        return [filters.get('requirementId'), filters.get('channel')];
      })
      .toEqual([null, 'ai']);
  });

test('testing editor keeps input on a version conflict and sends the collection revision', async ({
  page,
}) => {
  const { state } = await fixture(page);
  state.conflict = true;
  await page.getByRole('button', { name: '登录验证用例1', exact: true }).click();
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  const dialog = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('heading', { name: '编辑测试用例' }) });
  await dialog.getByLabel('标题', { exact: true }).fill('保留本人的冲突草稿');
  const objective = dialog.getByLabel('测试目的', { exact: true });
  await objective.fill('保留测试目的草稿');
  await objective.press('ControlOrMeta+a');
  await objective.press('ControlOrMeta+b');
  await dialog.getByRole('button', { name: '保存用例', exact: true }).click();
  await expect.poll(() => state.patched.length).toBe(1);
  expect(z.object({ testingRevision: z.number() }).parse(state.patched[0]).testingRevision).toBe(7);
  await expect(dialog.getByLabel('标题', { exact: true })).toHaveValue('保留本人的冲突草稿');
  await expect(objective.locator('strong')).toHaveText('保留测试目的草稿');
  expect(state.patched[0]).toMatchObject({ objectiveMd: '**保留测试目的草稿**' });
  await expect(dialog.getByText('版本已变化', { exact: true })).toBeVisible();
});

test('basis review explicitly replaces removed PRD sources and records coverage reasons', async ({
  page,
}) => {
  const { state } = await fixture(page, true);
  await page
    .getByRole('checkbox', { name: `已移除PRD（${removedDocumentId}），请取消选择`, exact: true })
    .click();
  await expect(
    page.getByRole('checkbox', {
      name: `已移除PRD（${removedDocumentId}），请取消选择`,
      exact: true,
    }),
  ).not.toBeVisible();
  await page.getByRole('checkbox', { name: '登录PRD · v3', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: '登录PRD · v3', exact: true })).toBeChecked();
  await page.getByLabel('覆盖处理理由 P-1', { exact: true }).fill('已由登录回归用例覆盖');
  await expect(page.getByRole('button', { name: '分析当前变更', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '确认当前依据', exact: true }).click();
  await expect.poll(() => state.basisConfirmed.length).toBe(1);
  const body = z
    .object({
      testingRevision: z.number(),
      expectedBasisId: z.string(),
      sources: z.array(
        z.object({
          kind: z.string(),
          documentId: z.string().optional(),
          contentRevision: z.number().optional(),
        }),
      ),
      points: z.array(z.object({ pointId: z.string() })),
      coverageIssues: z.array(z.unknown()),
      resolvedCoverageIssues: z.array(
        z.object({ pointId: z.string().nullable(), reason: z.string() }),
      ),
    })
    .parse(state.basisConfirmed[0]);
  expect(body).toEqual({
    testingRevision: 7,
    expectedBasisId: basisId,
    sources: [{ kind: 'requirement' }, { kind: 'document', documentId, contentRevision: 3 }],
    points: [{ pointId: 'P-1' }],
    coverageIssues: [],
    resolvedCoverageIssues: [{ pointId: 'P-1', reason: '已由登录回归用例覆盖' }],
  });
});

test('a polled generation can explicitly confirm zero selected proposals', async ({ page }) => {
  const { state } = await fixture(page, false, true);
  await page.getByRole('button', { name: '分析当前变更', exact: true }).click();
  const selected = page.getByRole('checkbox', { name: '采纳建议 proposal-1', exact: true });
  await expect(selected).toBeChecked();
  await expect(page.getByLabel('覆盖处理理由 unassessed_source', { exact: true })).toBeVisible();
  await selected.click();
  await expect(selected).not.toBeChecked();
  await page.getByRole('button', { name: '确认选中的建议（0）', exact: true }).click();
  await expect.poll(() => state.confirmed.length).toBe(1);
  expect(
    z.object({ selections: z.array(z.unknown()) }).parse(state.confirmed[0]).selections,
  ).toEqual([]);
});
