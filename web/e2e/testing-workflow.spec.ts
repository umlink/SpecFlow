import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { mockApi, tenantA } from './support/api-fixture.js';
const projectId = '00000000-0000-4000-8000-000000000010';
const requirementId = '00000000-0000-4000-8000-000000000012';
const caseId = '00000000-0000-4000-8000-000000000090';
const user = { id: '00000000-0000-4000-8000-000000000003', displayName: '林沐' };
const instant = '2026-11-01T00:00:00Z';
for (const width of [1440, 1024])
  test(`direct test state and multiple defect forms at ${width}px (Mock)`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 960 });
    await mockApi(page, { authenticated: true });
    let current = {
      id: caseId,
      code: 'FLOW-C-1',
      title: '登录边界验证',
      projectId,
      requirementId,
      priority: 'P1',
      method: 'manual',
      state: 'active',
      executionStatus: 'pending',
      reviewedBasisId: null,
      version: 0,
      testingRevision: 0,
      createdBy: user,
      updatedBy: user,
      createdAt: instant,
      updatedAt: instant,
      objectiveMd: '验证登录边界',
      preconditionMd: '账号有效',
      testDataMd: null,
      applicabilityMd: null,
      sourceRefs: [],
      steps: [{ stepId: 's1', action: '点击登录', expected: '显示登录结果信息' }],
    };
    const writes: unknown[] = [];
    await page.route('**/api/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const json = (data: unknown) =>
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            code: 0,
            data,
            message: 'OK',
            success: true,
            requestId: 'fixture',
          }),
        });
      if (url.pathname.endsWith(`/test-cases/${caseId}/execution-status`)) {
        const body = z
          .object({ version: z.number(), status: z.enum(['pending', 'passed', 'failed']) })
          .parse(req.postDataJSON());
        writes.push(body);
        current = { ...current, executionStatus: body.status, version: current.version + 1 };
        // Preserve the real network gap between menu selection and opening the defect dialog.
        await new Promise((resolve) => setTimeout(resolve, 250));
        return json(current);
      }
      if (url.pathname.endsWith(`/test-cases/${caseId}`)) return json(current);
      if (url.pathname.endsWith('/test-cases'))
        return json({ items: [current], total: 1, pageInfo: { hasMore: false, nextCursor: null } });
      if (url.pathname.endsWith('/defects') && req.method() === 'GET')
        return json({ items: [], total: 0, pageInfo: { hasMore: false, nextCursor: null } });
      return route.fallback();
    });
    await page.goto(`/organizations/${tenantA}/projects/${projectId}/test-cases?view=mindmap`);
    await expect(page.getByRole('table', { name: '测试用例', exact: true })).toBeVisible();
    await expect(page.getByRole('tablist', { name: '测试用例视图', exact: true })).toHaveCount(0);
    await expect(page.getByText('执行记录', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: '登录边界验证', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: /测试用例详情：\s*登录边界验证/ });
    await expect(drawer).toBeVisible();
    const box = await drawer.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(600);
    expect(box?.width).toBeLessThanOrEqual(1000);
    await drawer.getByRole('button', { name: '测试状态', exact: true }).click();
    await page.getByRole('menuitemradio', { name: '测试失败', exact: true }).click();
    const form = page.getByRole('dialog', { name: '新建缺陷', exact: true });
    await expect(form).toBeVisible();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await form.getByRole('button', { name: '取消', exact: true }).click();
    await expect(form).not.toBeVisible();
    await expect(drawer.getByRole('button', { name: '测试状态', exact: true })).toContainText(
      '测试失败',
    );
    expect(writes).toHaveLength(1);
    await drawer.getByRole('button', { name: '新建缺陷', exact: true }).click();
    await expect(form).toBeVisible();
    await expect(form.getByLabel('标题', { exact: true })).toHaveValue('登录边界验证');
    await page.screenshot({ path: info.outputPath(`failure-form-${width}.png`) });
    await form.getByRole('button', { name: '取消', exact: true }).click();
    await expect(drawer.getByRole('heading', { name: '关联缺陷', exact: true })).toBeVisible();
    expect(await page.evaluate<boolean>('document.documentElement.scrollWidth <= innerWidth')).toBe(
      true,
    );
  });
