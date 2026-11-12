import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mockApi, tenantA } from './support/api-fixture.js';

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
async function openProjects(page: Page) {
  await page.getByRole('link', { name: '项目列表', exact: true }).first().click();
  await expect(page).toHaveURL(new RegExp(tenantA + '/projects$'));
}
test('projects list, archived filter and overview use real-shaped aggregates', async ({ page }) => {
  await mockApi(page);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await login(page);
  await openProjects(page);
  await expect(page.getByRole('heading', { name: '项目', exact: true })).toBeVisible();
  await expect(page.getByText('共 1 个项目')).toBeVisible();
  await expect(page.getByRole('link', { name: '协作平台', exact: true })).toBeVisible();
  await page.getByRole('link', { name: '进入项目 协作平台' }).click();
  await expect(page).toHaveURL(new RegExp(tenantA + '/projects/' + projectId));
  await expect(
    page
      .getByRole('region', { name: '项目基础信息' })
      .getByRole('heading', { name: '协作平台', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('25%', { exact: true })).toBeVisible();
  await expect(page.getByText('累计投入工时', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('region', { name: '项目统计' }).getByText('28.5', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: '成员负载', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /FLOW-T-1 完善登录校验/ }).first()).toBeVisible();
  await page.getByRole('combobox', { name: '切换项目' }).click();
  await expect(page.getByRole('option', { name: /协作平台/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: '项目列表', exact: true }).first().click();
  await page.getByRole('tab', { name: '已归档' }).click();
  await expect(page.getByText('历史项目', { exact: true })).toBeVisible();
  await expect(page.getByText('协作平台', { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});
test('creating a project validates fields, rejects duplicate identifiers and enters the new project', async ({
  page,
}) => {
  const api = await mockApi(page);
  await login(page);
  await openProjects(page);
  await page.getByRole('button', { name: '新建项目' }).click();
  await page.getByRole('button', { name: '创建项目' }).click();
  await expect(page.getByText('请输入项目标识', { exact: true })).toBeVisible();
  await expect(page.getByText('请输入项目名称', { exact: true })).toBeVisible();
  expect(api.projectCreates).toBe(0);
  await page.getByLabel('项目标识', { exact: true }).fill('FLOW');
  await page.getByLabel('项目名称', { exact: true }).fill('新交付项目');
  await page.getByRole('button', { name: '创建项目' }).click();
  await expect(page.getByText('该项目标识已被使用，请更换。', { exact: true })).toBeVisible();
  await page.getByLabel('项目标识', { exact: true }).fill('NEXT');
  await page.getByRole('button', { name: '创建项目' }).click();
  await expect(
    page
      .getByRole('region', { name: '项目基础信息' })
      .getByRole('heading', { name: '新交付项目', exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(new RegExp(tenantA + '/projects/[0-9a-f-]{36}$'));
  expect(api.projectCreates).toBe(2);
});
test('projects stay within 1280px', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await mockApi(page);
  await login(page);
  await openProjects(page);
  await expect(page.getByText('共 1 个项目')).toBeVisible();
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 1280);
  await page.screenshot({ path: 'test-results/projects-1280.png', fullPage: true });
  await page.getByRole('link', { name: '进入项目 协作平台' }).click();
  await expect(page.getByRole('region', { name: '项目统计' })).toBeVisible();
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 1280);
  const projectTabs = page.locator('nav[aria-label="项目页签"]');
  const projectTabOverflow = await projectTabs.evaluate(
    (el: { scrollHeight: number; clientHeight: number }) => el.scrollHeight - el.clientHeight,
  );
  expect(projectTabOverflow, '项目页签不应产生纵向滚动').toBeLessThanOrEqual(0);
  await page.screenshot({ path: 'test-results/project-overview-1280.png', fullPage: true });
});
