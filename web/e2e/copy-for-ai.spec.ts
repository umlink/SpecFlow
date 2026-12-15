import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { mockApi, tenantA, fixtureTaskId, fixtureIterationId } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010';
const requirementId = '00000000-0000-4000-8000-000000000012';
const defectId = '00000000-0000-4000-8000-000000000091';
const base = `/organizations/${tenantA}/projects/${projectId}`;
const user = { id: '00000000-0000-4000-8000-000000000003', displayName: '林沐' };
const now = '2026-11-02T00:00:00Z';
const defect = {
  id: defectId,
  code: 'FLOW-D-1',
  projectId,
  title: '复制失败反馈',
  status: 'ready_for_retest',
  resolution: 'fixed',
  severity: 'medium',
  scene: 'offline',
  category: null,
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
  test(`three structured object copy actions at ${width}px (Mock API)`, async ({ page }, info) => {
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
        /\/(requirements|tasks|defects|test-cases)(\/|$)/.test(path)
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
      if (
        request.method() === 'GET' &&
        path.endsWith(`/requirements/${requirementId}/business-modules`)
      )
        return json({ items: [], version: 0 });
      if (path.endsWith('/iterations/names'))
        return json({
          items: [{ id: fixtureIterationId, name: '迭代一', status: 'in_development' }],
        });
      if (path.endsWith(`/tasks/${fixtureTaskId}/technical-plan`))
        return json({
          taskId: fixtureTaskId,
          taskVersion: 0,
          contextHash: 'a'.repeat(64),
          bodyMd: null,
          status: 'missing',
          revision: 0,
          updatedAt: null,
          updatedBy: null,
        });
      if (path.endsWith(`/tasks/${fixtureTaskId}/children`))
        return json({
          items: [],
          total: 0,
          completed: 0,
          cancelled: 0,
          estimateHours: '0.00',
          actualHours: '0.00',
          cancelledActualHours: '0.00',
          parentActualHours: '0.00',
        });
      if (path.endsWith('/my-time/policy'))
        return json({
          today: '2026-11-02',
          timezone: 'Asia/Shanghai',
          stepHours: '0.50',
          dailyMaxHours: '24.00',
          editWindowDays: 7,
          canManage: false,
          projectArchived: false,
        });
      if (path.endsWith('/time-entries'))
        return json({ items: [], total: 0, pageInfo: { nextCursor: null, hasMore: false } });
      if (path.endsWith('/notifications/unread-count')) return json({ count: 0 });
      if (path.endsWith(`/requirements/${requirementId}/task-summary`))
        return json({
          counts: { todo: 1, in_progress: 0, blocked: 0, done: 0, cancelled: 0 },
          dataAsOf: now,
        });
      if (request.method() === 'GET' && path.endsWith(`/projects/${projectId}/defects`))
        return json({ items: [defect], total: 1, pageInfo: { hasMore: false, nextCursor: null } });
      if (path.endsWith(`/defects/${defectId}`)) return json(defect);
      if (path.endsWith(`/defects/${defectId}/history`))
        return json({ items: [], total: 0, pageInfo: { hasMore: false, nextCursor: null } });
      return route.fallback();
    });
    const scenarios = [
      {
        path: `${base}/requirements/${requirementId}`,
        code: 'FLOW-R-1',
        label: '分析需求',
        action: '只分析此需求',
        id: requirementId,
        kind: 'requirement',
      },
      {
        path: `${base}/tasks?taskId=${fixtureTaskId}&taskProjectId=${projectId}`,
        code: 'FLOW-T-1',
        label: '验证当前实现',
        action: '仅验证此任务',
        id: fixtureTaskId,
        kind: 'task',
      },
      {
        path: `${base}/defects/${defectId}`,
        code: 'FLOW-D-1',
        label: '审查修复质量',
        action: '只读审查此缺陷',
        id: defectId,
        kind: 'defect',
      },
    ];
    for (const scenario of scenarios) {
      await page.goto(scenario.path);
      const copyLabel = 'AI 助手';
      const copy = page.getByRole('button', { name: copyLabel, exact: true });
      await expect(copy).toBeVisible();
      await expect(copy).toBeInViewport();
      if (scenario.kind === 'defect') {
        await expect(page.getByRole('button', { name: '缺陷状态' })).toHaveText('待复测');
        await page.getByRole('tab', { name: /处理记录/ }).click();
        await expect(
          page.getByText('AI测试通过（客户端自报），尚未人工复测。', { exact: true }),
        ).toBeVisible();
        await page.getByRole('button', { name: '缺陷状态', exact: true }).click();
        await expect(page.getByRole('menuitem', { name: '已关闭', exact: true })).toBeVisible();
        await page.keyboard.press('Escape');
        expect(
          await page.evaluate<boolean>('document.documentElement.scrollWidth <= innerWidth'),
        ).toBe(true);
      }
      await copy.click();
      if (scenario.kind === 'defect')
        await expect(page.getByRole('menuitem', { name: '复现并修复' })).toHaveCount(0);
      await page.getByRole('menuitem', { name: scenario.label, exact: true }).click();
      await expect(page.getByRole('button', { name: '已复制', exact: true })).toBeVisible();
      await expect(page.getByText('已复制，可粘贴到编码助手')).toHaveCount(0);
      const text: unknown = await page.evaluate((): unknown =>
        Reflect.get(globalThis, '__copiedAiRequest'),
      );
      if (typeof text !== 'string') throw new Error('clipboard request missing');
      expect(text).not.toContain(scenario.code);
      expect(text).toContain(scenario.action);
      expect(text.startsWith('$specflow ')).toBe(true);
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
      await expect(copy).toBeVisible();
      expect(writes).toEqual([]);
    }
    if (width === 1024) {
      await page.goto(`${base}/defects/${defectId}`);
      const copy = page.getByRole('button', { name: 'AI 助手', exact: true });
      await expect(copy).toBeEnabled();
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: () => Promise.reject(new Error('clipboard denied')) },
        });
      });
      await copy.click();
      await page.getByRole('menuitem', { name: '审查修复质量' }).click();
      const fallback = page.getByRole('dialog', { name: '手动复制给 AI' });
      await expect(fallback).toBeVisible();
      await expect(fallback.getByRole('textbox', { name: 'AI 执行指令' })).toContainText(defectId);
      await page.screenshot({ path: info.outputPath('manual-copy-1024.png'), fullPage: false });
      await fallback.getByRole('button', { name: '关闭', exact: true }).click();
      await expect(fallback).not.toBeVisible();
      await expect(copy).toBeVisible();
      expect(writes).toEqual([]);
    }
  });
}
