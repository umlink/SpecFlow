import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { fixtureTaskId, mockApi, tenantA } from './support/api-fixture.js';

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
async function openTasks(page: Page) {
  await page.getByRole('link', { name: '项目列表', exact: true }).first().click();
  await page.getByRole('link', { name: '进入项目 协作平台' }).click();
  await page.getByRole('link', { name: '任务', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(tenantA + `/projects/${projectId}/tasks$`));
}
test('task list shows rows and the detail renders status, timeline and properties', async ({
  page,
}) => {
  await mockApi(page);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await login(page);
  await openTasks(page);
  await expect(page.getByText('FLOW-T-1')).toBeVisible();
  await expect(page.getByText('实现登录表单校验')).toBeVisible();
  await expect(page.getByText('迭代一')).toBeVisible();
  await expect(page.getByText(/共 1 条任务/)).toBeVisible();
  await page.getByRole('button', { name: '打开任务 实现登录表单校验' }).click();
  await expect(page).toHaveURL(new RegExp('/tasks/' + fixtureTaskId));
  await expect(page.getByRole('button', { name: '实现登录表单校验', exact: true })).toBeVisible();
  await expect(page.getByText('这是只读的任务说明。')).toBeVisible();
  await expect(page.getByLabel('计划工时')).toBeVisible();
  expect(errors).toEqual([]);
});
test('creating a task closes the form and keeps the list open', async ({ page }) => {
  await mockApi(page);
  await login(page);
  await openTasks(page);
  await page.getByRole('button', { name: '新建任务' }).click();
  await page.getByLabel('标题').fill('完善登录表单校验');
  await page.getByRole('button', { name: '创建任务' }).click();
  await expect(page.getByRole('dialog', { name: '新建任务', exact: true })).toHaveCount(0);
  await expect(page).toHaveURL(/\/tasks$/);
  await expect(page.getByRole('table', { name: '任务列表', exact: true })).toBeVisible();
});
test('moving to blocked requires a reason and shows it on the page', async ({ page }) => {
  await mockApi(page);
  await login(page);
  await openTasks(page);
  await page.getByRole('button', { name: '打开任务 实现登录表单校验' }).click();
  await expect(page.getByRole('button', { name: '实现登录表单校验', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '状态（执行态互转）' }).click();
  await page.getByRole('menuitem', { name: '阻塞' }).click();
  await expect(page.getByText('转入阻塞', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '确认转入阻塞' })).toBeDisabled();
  await page.getByLabel('阻塞原因').fill('等待第三方接口联调环境');
  await page.getByRole('button', { name: '确认转入阻塞' }).click();
  await expect(page.getByText('阻塞原因', { exact: true })).toBeVisible();
  await expect(page.getByText('等待第三方接口联调环境')).toBeVisible();
  await expect(page.getByText('待办 → 阻塞')).toBeVisible();
});
test('completing and reopening a task round-trips through the confirm dialog', async ({ page }) => {
  await mockApi(page);
  await login(page);
  await openTasks(page);
  await page.getByRole('button', { name: '打开任务 实现登录表单校验' }).click();
  await expect(page.getByRole('button', { name: '实现登录表单校验', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '标记完成' }).click();
  await expect(page.getByText('已完成', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: '更多' }).click();
  await page.getByRole('menuitem', { name: '重开任务' }).click();
  await expect(page.getByText(/任务将重开为待办/)).toBeVisible();
  await page.getByRole('button', { name: '确认重开为待办' }).click();
  await expect(page.getByText('待办', { exact: true }).first()).toBeVisible();
});
test('task pages stay within 1280px', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await mockApi(page);
  await login(page);
  await openTasks(page);
  await expect(page.getByText('FLOW-T-1')).toBeVisible();
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 1280);
  await page.screenshot({ path: 'test-results/tasks-1280.png', fullPage: true });
  await page.getByRole('button', { name: '打开任务 实现登录表单校验' }).click();
  await expect(page.getByRole('button', { name: '实现登录表单校验', exact: true })).toBeVisible();
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 1280);
  await page.screenshot({ path: 'test-results/task-detail-1280.png', fullPage: true });
});
