import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { mockApi, tenantA } from './support/api-fixture.js';
const project = '00000000-0000-4000-8000-000000000010';
const requirement = '00000000-0000-4000-8000-000000000012';
const prefix = `/organizations/${tenantA}/projects/${project}`;
for (const width of [1440, 1280, 1024]) {
  test(`verified scope, deep link and conflict fixes at ${width}px (Mock API)`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 1000 });
    const state = await mockApi(page);
    const versions: number[] = [],
      errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        path = new URL(request.url()).pathname;
      const respond = (data: unknown) =>
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            code: 0,
            data,
            success: true,
            message: 'OK',
            requestId: 'verified-fixes',
          }),
        });
      const reject = (status: number, code: number) =>
        route.fulfill({
          status,
          contentType: 'application/json',
          body: JSON.stringify({
            code,
            data: null,
            success: false,
            message: 'fixture failure',
            requestId: 'verified-fixes',
          }),
        });
      if (path.endsWith('/management')) return reject(403, 1003);
      if (path.endsWith('/task-summary'))
        return respond({
          counts: { todo: 1, in_progress: 0, blocked: 0, done: 0, cancelled: 0 },
          dataAsOf: '2026-10-31T00:00:00Z',
        });
      if (path.endsWith('/comments') && request.method() === 'GET') return reject(400, 1005);
      if (path.endsWith(`/requirements/${requirement}/history`)) return reject(400, 1005);
      if (path.endsWith(`/requirements/${requirement}`) && request.method() === 'PATCH') {
        const body = z.object({ version: z.number() }).parse(request.postDataJSON() as unknown);
        versions.push(body.version);
        if (versions.length === 1) {
          state.requirementVersion = 2;
          state.requirementTitle = '服务器新标题';
          return reject(409, 1007);
        }
      }
      return route.fallback();
    });
    const deep = `${prefix}/requirements/${requirement}?tab=prd`;
    await page.goto(deep);
    await expect(page).toHaveURL(/\/login/);
    await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
    await page.getByLabel('密码', { exact: true }).fill('correct-password');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/requirements/${requirement}\\?tab=prd$`));
    await expect(
      page.getByRole('button', { name: '状态（推进或回退）', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: '编辑需求名称', exact: true }).click();
    await page.getByLabel('需求标题', { exact: true }).fill('我的保留修改');
    await page.getByLabel('需求标题', { exact: true }).press('Enter');
    await page.getByRole('button', { name: '查看最新内容', exact: true }).click();
    const review = page.getByRole('dialog', { name: '核对最新内容' });
    await expect(review.getByLabel('本次输入', { exact: true })).toHaveValue(/我的保留修改/);
    await expect(review.getByLabel('服务器最新内容', { exact: true })).toHaveValue(/服务器新标题/);
    expect(versions).toEqual([0]);
    await page.screenshot({
      path: info.outputPath(`conflict-review-${width}.png`),
      fullPage: true,
      animations: 'disabled',
    });
    await review.getByRole('button', { name: '已核对，保留我的编辑' }).click();
    await expect(page.getByLabel('需求标题', { exact: true })).toHaveValue('我的保留修改');
    await page.getByLabel('需求标题', { exact: true }).press('Enter');
    await expect(page.getByRole('heading', { name: '我的保留修改', exact: true })).toBeVisible();
    expect(versions).toEqual([0, 2]);
    await page
      .getByRole('navigation', { name: '需求内容' })
      .getByRole('button', { name: '概览', exact: true })
      .click();
    await expect(page.getByText('评论加载失败', { exact: true })).toBeVisible();
    await page
      .getByRole('navigation', { name: '需求内容' })
      .getByRole('button', { name: '状态时间线', exact: true })
      .click();
    await expect(page.getByText('需求时间线加载失败', { exact: true })).toBeVisible();
    await expect(page.getByText('还没有评论。', { exact: true })).toHaveCount(0);
    await page.goto(`${prefix}/settings`);
    await expect(page.getByText('没有管理权限', { exact: true })).toBeVisible();
    await expect(page.getByText('无法访问此项目', { exact: true })).toHaveCount(0);
    await page.screenshot({
      path: info.outputPath(`local-forbidden-${width}.png`),
      fullPage: true,
      animations: 'disabled',
    });
    expect(errors).toEqual([]);
  });
}
