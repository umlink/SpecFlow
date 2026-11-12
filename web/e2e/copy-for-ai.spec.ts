import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { mockApi, tenantA, fixtureTaskId } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010';
const requirementId = '00000000-0000-4000-8000-000000000012';
const caseId = '00000000-0000-4000-8000-000000000090';
const defectId = '00000000-0000-4000-8000-000000000091';
const base = `/organizations/${tenantA}/projects/${projectId}`;
const user = { id: '00000000-0000-4000-8000-000000000003', displayName: '林沐' };
const now = '2026-11-02T00:00:00Z';
const testCase = {
  id: caseId,
  code: 'FLOW-C-1',
  title: '验证复制对象',
  projectId,
  requirementId,
  priority: 'P1',
  method: 'browser',
  state: 'active',
  reviewedBasisId: null,
  version: 0,
  clarityRevision: 0,
  testingRevision: 0,
  humanResult: null,
  aiResult: null,
  openClarifications: 0,
  resultDisagreement: false,
  createdBy: user,
  updatedBy: user,
  createdAt: now,
  updatedAt: now,
  objectiveMd: null,
  preconditionMd: null,
  testDataMd: null,
  applicabilityMd: null,
  sourceRefs: [],
  steps: [{ stepId: 'one', action: '复制', expected: '得到稳定引用' }],
};
const defect = {
  id: defectId,
  code: 'FLOW-D-1',
  projectId,
  title: '复制失败反馈',
  status: 'ready_for_retest',
  resolution: 'fixed',
  severity: 'medium',
  priority: 'P1',
  reporter: user,
  assignee: user,
  requirement: null,
  iteration: null,
  requirementSnapshot: null,
  iterationSnapshot: null,
  source: null,
  relatedTaskId: null,
  version: 0,
  createdBy: user,
  createdAt: now,
  updatedAt: now,
  descriptionMd: '检查剪贴板反馈',
  expectedMd: null,
  actualMd: null,
  reproStepsMd: null,
  environmentMd: null,
  resolutionReasonMd: null,
  sourceObservedMd: null,
  latestFix: {
    commitSha: null,
    branch: null,
    pullRequestUrl: null,
    ciRunUrl: null,
    summaryMd: 'AI测试通过（客户端自报），尚未人工复测。',
    clientName: 'SpecFlow',
    reportedAt: now,
  },
  startedAt: null,
  fixedAt: now,
  closedAt: null,
};

for (const width of [1440, 1280, 1024]) {
  test(`four structured object copy actions at ${width}px (Mock API)`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page, { authenticated: true });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: (text: string) => {
            Reflect.set(globalThis, '__copiedAiRequest', text);
            return Promise.resolve();
          },
        },
      });
    });
    const writes: string[] = [];
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (
        request.method() !== 'GET' &&
        /\/(requirements|tasks|defects|test-cases|test-runs)(\/|$)/.test(path)
      )
        writes.push(path);
      const json = (data: unknown) =>
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            code: 0,
            data,
            success: true,
            message: 'OK',
            requestId: 'copy-ai-fixture',
          }),
        });
      if (path.endsWith(`/defects/${defectId}`)) return json(defect);
      if (path.endsWith(`/defects/${defectId}/history`))
        return json({ items: [], total: 0, pageInfo: { hasMore: false, nextCursor: null } });
      if (path.endsWith(`/test-cases/${caseId}`)) return json(testCase);
      if (path.endsWith('/test-cases'))
        return json({
          items: [testCase],
          total: 1,
          pageInfo: { hasMore: false, nextCursor: null },
        });
      if (path.endsWith('/clarifications')) return json({ items: [], total: 0 });
      return route.fallback();
    });
    const scenarios = [
      {
        path: `${base}/requirements/${requirementId}`,
        code: 'FLOW-R-1',
        action: '规划增量任务',
        id: requirementId,
        kind: 'requirement',
      },
      {
        path: `${base}/tasks?taskId=${fixtureTaskId}&taskProjectId=${projectId}`,
        code: 'FLOW-T-1',
        action: '执行此任务',
        id: fixtureTaskId,
        kind: 'task',
      },
      {
        path: `${base}/defects/${defectId}`,
        code: 'FLOW-D-1',
        action: '复现并修复',
        id: defectId,
        kind: 'defect',
      },
      {
        path: `${base}/test-cases?caseId=${caseId}`,
        code: 'FLOW-C-1',
        action: '执行此测试用例',
        id: caseId,
        kind: 'test_case',
      },
    ];
    for (const scenario of scenarios) {
      await page.goto(scenario.path);
      const copy = page.getByRole('button', { name: '复制给 AI', exact: true });
      await expect(copy).toBeVisible();
      await expect(copy).toBeInViewport();
      if (scenario.kind === 'defect') {
        await expect(page.getByText('已修复', { exact: true }).first()).toBeVisible();
        await expect(
          page.getByText('AI测试通过（客户端自报），尚未人工复测。', { exact: true }),
        ).toBeVisible();
        await page.locator('#defect-next-status').click();
        await expect(
          page.getByRole('menuitemradio', { name: '已关闭', exact: true }),
        ).toBeVisible();
        await page.keyboard.press('Escape');
        expect(
          await page.evaluate<boolean>('document.documentElement.scrollWidth <= innerWidth'),
        ).toBe(true);
      }
      if (scenario.kind === 'test_case') {
        await expect(copy).toBeDisabled();
        await expect(copy).toHaveAttribute('title', /MCP 已禁用/);
        expect(writes).toEqual([]);
        continue;
      }
      await copy.click();
      if (scenario.kind === 'task' || scenario.kind === 'requirement') {
        await expect(page.getByRole('button', { name: '已复制', exact: true })).toBeVisible();
        await expect(page.getByText('已复制，可粘贴到编码助手')).toHaveCount(0);
      } else {
        await expect(page.getByText('已复制，可粘贴到编码助手')).toBeVisible();
      }
      const text: unknown = await page.evaluate((): unknown =>
        Reflect.get(globalThis, '__copiedAiRequest'),
      );
      if (typeof text !== 'string') throw new Error('clipboard request missing');
      expect(text).not.toContain(scenario.code);
      expect(text).toContain(scenario.action);
      expect(text).toContain(
        `specflow-${scenario.kind === 'requirement' ? 'plan' : scenario.kind} Skill`,
      );
      expect(text).not.toContain('协作平台');
      expect(text).toContain(scenario.id);
      expect(text).not.toContain('afp_');
      expect(text).not.toContain('http');
      const raw: unknown = JSON.parse(text.slice(text.indexOf('{')));
      const locator = z
        .strictObject({
          tenantId: z.uuid(),
          projectId: z.uuid(),
          type: z.enum(['requirement', 'task', 'defect', 'test_case']),
          id: z.uuid(),
        })
        .parse(raw);
      expect(locator).toEqual({
        tenantId: tenantA,
        projectId,
        type: scenario.kind,
        id: scenario.id,
      });
      await page.screenshot({
        path: info.outputPath(`${scenario.kind}-${width}.png`),
        fullPage: false,
      });
      await page.reload();
      await expect(page.getByRole('button', { name: '复制给 AI', exact: true })).toBeVisible();
      expect(writes).toEqual([]);
    }
    if (width === 1024) {
      await page.goto(`${base}/defects/${defectId}`);
      await expect(page.getByRole('button', { name: '复制给 AI', exact: true })).toBeEnabled();
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: () => Promise.reject(new Error('clipboard denied')) },
        });
      });
      await page.getByRole('button', { name: '复制给 AI', exact: true }).click();
      const fallback = page.getByRole('dialog', { name: '手动复制给 AI' });
      await expect(fallback).toBeVisible();
      await expect(fallback.getByRole('textbox', { name: 'AI 执行指令' })).toContainText(defectId);
      await page.screenshot({ path: info.outputPath('manual-copy-1024.png'), fullPage: false });
      await fallback.getByRole('button', { name: '关闭', exact: true }).click();
      await expect(fallback).not.toBeVisible();
      await expect(page.getByRole('button', { name: '复制给 AI', exact: true })).toBeVisible();
      expect(writes).toEqual([]);
    }
  });
}
