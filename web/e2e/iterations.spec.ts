import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { fixtureIterationId, mockApi, tenantA } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010';
async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
  await page.getByLabel('密码', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('heading', { name: '选择你的工作空间' })).toBeVisible();
  await page.getByRole('button', { name: /星河研发团队/ }).click();
  await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();
}
async function openIterations(page: Page) {
  await page.getByRole('link', { name: '项目列表', exact: true }).first().click();
  await page.getByRole('link', { name: '进入项目 协作平台' }).click();
  await page.getByRole('link', { name: '迭代', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(tenantA + `/projects/${projectId}/iterations$`));
}
test('iteration list shows rows and the detail renders stats and burndown', async ({ page }) => {
  await mockApi(page);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await login(page);
  await openIterations(page);
  await expect(page.getByText('FLOW-I-1')).toBeVisible();
  await expect(page.getByText('迭代一')).toBeVisible();
  await expect(page.getByText(/共 1 个迭代/)).toBeVisible();
  await page.getByRole('button', { name: '打开迭代 迭代一' }).click();
  await expect(page).toHaveURL(new RegExp('/iterations/' + fixtureIterationId));
  await expect(page.getByRole('heading', { name: '迭代一' })).toBeVisible();
  await expect(page.getByText('需求完成', { exact: true })).toBeVisible();
  await expect(page.getByText('按日期累计，非独占，不可跨执行段/迭代相加。')).toBeVisible();
  await expect(page.getByRole('img', { name: '任务数燃尽图：实际剩余与理想线' })).toBeVisible();
  await expect(page.getByText('暂无关闭记录。')).toBeVisible();
  expect(errors).toEqual([]);
});
test('completing an iteration confirms carry-over and exposes the close snapshot', async ({
  page,
}) => {
  await mockApi(page);
  await login(page);
  await openIterations(page);
  await page.getByRole('button', { name: '打开迭代 迭代一' }).click();
  await expect(page.getByRole('heading', { name: '迭代一' })).toBeVisible();
  await page.getByRole('button', { name: '完成迭代' }).click();
  await expect(page.getByText('确认后先保留关闭快照')).toBeVisible();
  await expect(page.getByText('结转 1')).toBeVisible();
  await page.getByRole('button', { name: '确认完成迭代' }).click();
  await expect(page.getByText('迭代已完成')).toBeVisible();
  await expect(page.getByRole('button', { name: '重开迭代' })).toBeVisible();
  await page.getByRole('button', { name: /第 1 次关闭/ }).click();
  await expect(page.getByText('关闭快照（第 1 次）')).toBeVisible();
  await expect(page.getByText('实现登录表单校验')).toBeVisible();
  await expect(page.getByText('统一登录体验', { exact: true })).toBeVisible();
});
test('a planned iteration blocks deletion while tasks remain and can start', async ({ page }) => {
  await mockApi(page, { iterationStatus: 'planned' });
  await login(page);
  await openIterations(page);
  await page.getByRole('button', { name: '打开迭代 迭代一' }).click();
  await expect(page.getByRole('heading', { name: '迭代一' })).toBeVisible();
  const remove = page.getByRole('button', { name: '删除迭代' });
  await expect(remove).toBeDisabled();
  await page.getByRole('button', { name: '开始迭代' }).click();
  await expect(page.getByText('进行中', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: '完成迭代' })).toBeVisible();
});
