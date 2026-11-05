import { expect, test } from '@playwright/test';
import { mockApi, tenantA } from './support/api-fixture.js';
const project = '00000000-0000-4000-8000-000000000010';
const requirement = '00000000-0000-4000-8000-000000000012';
const prefix = `/organizations/${tenantA}/projects/${project}`;

for (const width of [1440, 1280, 1024]) {
  test(`requirement execution and safe detail return at ${width}px (Mock APIs)`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const queries: string[] = [];
    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      const json = (data: unknown) =>
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            code: 0,
            data,
            success: true,
            message: 'OK',
            requestId: 'product-experience-fixture',
          }),
        });
      if (url.pathname.endsWith('/task-summary'))
        return json({
          counts: { todo: 1, in_progress: 0, blocked: 0, done: 0, cancelled: 0 },
          dataAsOf: '2026-10-31T00:00:00Z',
        });
      if (url.pathname.endsWith('/ai/availability'))
        return json({
          features: [
            { feature: 'breakdown', available: false, reason: 'AI_PROVIDER_DISABLED' },
            { feature: 'requirement_analysis', available: true, reason: null },
          ],
        });
      if (url.pathname.endsWith('/tasks') && route.request().method() === 'GET')
        queries.push(url.search);
      return route.fallback();
    });
    await page.goto('/login');
    await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
    await page.getByLabel('密码', { exact: true }).fill('correct-password');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('button', { name: /星河研发团队/ }).click();
    await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();
    await expect(page).toHaveURL(/wbGroup=overdue/);
    await page.getByRole('tab', { name: /今天/ }).click();
    await page.getByRole('button', { name: /星河 · 今日待办/ }).click();
    await page.getByRole('link', { name: '打开完整任务' }).click();
    await expect(page.getByRole('link', { name: '返回工作台' })).toBeVisible();
    await page.getByRole('link', { name: '返回工作台' }).click();
    await expect(page).toHaveURL(/wbGroup=today/);
    await page.goto(`${prefix}/requirements/${requirement}`);
    await expect(page.getByText('有效 1 项', { exact: true })).toBeVisible();
    await expect(page.getByText(/当前 AI 提供商已停用/)).toBeVisible();
    await expect(page.getByRole('link', { name: '前往 AI 设置' })).toHaveCount(0);
    await page.screenshot({
      path: testInfo.outputPath(`requirement-execution-${width}.png`),
      fullPage: true,
    });
    const card = page.locator('#related-tasks');
    await card.getByRole('link', { name: '手工新建任务' }).click();
    const create = page.getByRole('dialog', { name: '新建任务', exact: true });
    await expect(create).toBeVisible();
    await expect(create.getByRole('combobox', { name: '关联需求' })).toBeDisabled();
    await expect(create.getByRole('combobox', { name: '关联需求' })).toContainText('统一登录体验');
    await create.getByRole('button', { name: '取消', exact: true }).click();
    await expect(page).not.toHaveURL(/newTask=1/);
    await page.goto(`${prefix}/requirements/${requirement}`);
    await card.getByRole('link', { name: /FLOW-T-1/ }).click();
    await page.getByRole('button', { name: '实现登录表单校验', exact: true }).click();
    await page.getByRole('textbox', { name: '任务标题' }).fill('尚未保存的任务修改');
    await page.getByRole('link', { name: '返回来源' }).click();
    await expect(page.getByRole('dialog', { name: '放弃未保存的修改？' })).toBeVisible();
    await page.getByRole('button', { name: '继续编辑', exact: true }).click();
    await expect(page.getByRole('textbox', { name: '任务标题' })).toHaveValue('尚未保存的任务修改');
    await page.getByRole('link', { name: '返回来源' }).click();
    await page.getByRole('button', { name: '放弃并离开', exact: true }).click();
    await expect(page).toHaveURL(/tab=overview#related-tasks/);
    await card.getByRole('link', { name: /查看全部关联任务/ }).click();
    await expect(page).toHaveURL(new RegExp(`requirementId=${requirement}`));
    await expect(page.getByText(/关联需求：FLOW-R-1/)).toBeVisible();
    await page.getByRole('tab', { name: '看板', exact: true }).click();
    await expect(page).toHaveURL(/view=board/);
    await expect(page).toHaveURL(new RegExp(`requirementId=${requirement}`));
    await expect
      .poll(() =>
        queries.some(
          (query) =>
            query.includes(`requirementId=${requirement}`) && query.includes('status=todo'),
        ),
      )
      .toBe(true);
    await expect(page.locator('body')).toHaveJSProperty('scrollWidth', width);
    await page.screenshot({
      path: testInfo.outputPath(`product-experience-${width}.png`),
      fullPage: true,
    });
    expect(errors).toEqual([]);
  });
}
