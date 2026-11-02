import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mockApi, tenantA } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010';
const requirementId = '00000000-0000-4000-8000-000000000012';
async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
  await page.getByLabel('密码', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('heading', { name: '选择你的工作空间' })).toBeVisible();
  await page.getByRole('button', { name: /星河研发团队/ }).click();
  await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();
}
async function openRequirements(page: Page) {
  await page.getByRole('link', { name: '项目列表', exact: true }).first().click();
  await page.getByRole('link', { name: '进入项目 协作平台' }).click();
  await page.getByRole('link', { name: '需求', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(tenantA + `/projects/${projectId}/requirements$`));
}
test('requirement list shows table rows and the detail renders the full workspace', async ({
  page,
}) => {
  await mockApi(page);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await login(page);
  await openRequirements(page);
  await expect(page.getByText('FLOW-R-1')).toBeVisible();
  await expect(page.getByText('统一登录体验')).toBeVisible();
  await expect(page.getByText('迭代一')).toBeVisible();
  await expect(page.getByText(/共 1 条需求/)).toBeVisible();
  await page.getByRole('button', { name: '打开需求 统一登录体验' }).click();
  await expect(page).toHaveURL(new RegExp('/requirements/' + requirementId));
  await expect(page.getByRole('heading', { name: '统一登录体验' })).toBeVisible();
  await expect(page.getByText('统一登录体验的第一阶段目标。')).toBeVisible();
  await expect(page.getByText('状态时间线')).toBeVisible();
  await expect(page.getByText('创建 → 草案')).toBeVisible();
  expect(errors).toEqual([]);
});
test('completing a requirement with unfinished tasks needs explicit confirmation', async ({
  page,
}) => {
  await mockApi(page);
  await login(page);
  await openRequirements(page);
  await page.getByRole('button', { name: '打开需求 统一登录体验' }).click();
  await expect(page.getByRole('heading', { name: '统一登录体验' })).toBeVisible();
  await page.getByRole('button', { name: '标记完成' }).click();
  await expect(page.getByRole('dialog', { name: '请核对关联任务与验收标准' })).toBeVisible();
  await page.getByRole('button', { name: '确认完成需求' }).click();
  await expect(page.getByText('已完成', { exact: true }).first()).toBeVisible();
});
test('publishing a Markdown comment appends it to the thread', async ({ page }) => {
  await mockApi(page);
  await login(page);
  await openRequirements(page);
  await page.getByRole('button', { name: '打开需求 统一登录体验' }).click();
  await page.getByLabel('评论内容').fill('同意推进，先排入迭代一。');
  await page.getByRole('button', { name: '发布评论' }).click();
  await expect(page.getByText('同意推进，先排入迭代一。')).toBeVisible();
});
test('requirement pages stay within 1280px', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await mockApi(page);
  await login(page);
  await openRequirements(page);
  await expect(page.getByText('FLOW-R-1')).toBeVisible();
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 1280);
  await page.screenshot({ path: 'test-results/requirements-1280.png', fullPage: true });
  await page.getByRole('button', { name: '打开需求 统一登录体验' }).click();
  await expect(page.getByRole('heading', { name: '统一登录体验' })).toBeVisible();
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 1280);
  await page.screenshot({ path: 'test-results/requirement-detail-1280.png', fullPage: true });
});
