import { expect, test } from '@playwright/test';
import { mockApi, tenantA } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010';
const requirementId = '00000000-0000-4000-8000-000000000012';
const path = `/organizations/${tenantA}/projects/${projectId}/requirements/${requirementId}`;

for (const width of [1440, 1280, 1024]) {
  test(`requirement attachments have a separate tab at ${width}px (Mock API)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page, { authenticated: true });
    await page.goto(path);
    const nav = page.getByRole('navigation', { name: '需求内容' });
    for (const name of ['概览', 'PRD 文档', '交互稿', '关联任务', '附件']) {
      await expect(nav.getByRole('button', { name, exact: true }).locator('svg')).toHaveCount(1);
    }
    await expect(nav.getByRole('button')).toHaveText([
      '概览',
      'PRD 文档',
      '交互稿',
      '关联任务',
      '附件',
    ]);
    await expect(page.locator('#related-tasks')).toBeHidden();
    const fileInput = page.getByLabel('选择要上传的文件', { exact: true });
    await expect(page.getByRole('button', { name: '上传附件', exact: true })).toBeHidden();
    await page.getByRole('button', { name: '编辑需求', exact: true }).click();
    const description = page.getByLabel('需求描述', { exact: true });
    await description.fill('切换页签保留的草稿');
    await nav.getByRole('button', { name: '附件', exact: true }).click();
    await page.getByRole('button', { name: '继续编辑', exact: true }).click();
    await expect(description).toHaveText('切换页签保留的草稿');
    await page.getByRole('button', { name: '取消编辑', exact: true }).click();
    await nav.getByRole('button', { name: '附件', exact: true }).click();
    await expect(page).toHaveURL(/tab=attachments/);
    await expect(nav.getByRole('button', { name: '附件', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.getByRole('button', { name: '上传附件', exact: true })).toBeVisible();
    await expect(fileInput).toBeAttached();
    await expect(description).toBeHidden();
    await page.screenshot({
      path: `test-results/requirement-attachments-${width}.png`,
      fullPage: true,
    });
    await nav.getByRole('button', { name: '概览', exact: true }).click();
    await expect(page.getByText('统一登录体验的第一阶段目标。', { exact: true })).toBeVisible();
    await nav.getByRole('button', { name: '附件', exact: true }).click();
    await page.reload();
    await expect(nav.getByRole('button', { name: '附件', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.getByRole('button', { name: '上传附件', exact: true })).toBeVisible();
    await page.goBack();
    await expect(nav.getByRole('button', { name: '概览', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await nav.getByRole('button', { name: '关联任务', exact: true }).click();
    await expect(page).toHaveURL(/tab=tasks/);
    await expect(page.locator('#related-tasks')).toBeVisible();
    await expect(page.getByRole('button', { name: '上传附件', exact: true })).toBeHidden();
    await page.reload();
    await expect(nav.getByRole('button', { name: '关联任务', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await page.screenshot({ path: `test-results/requirement-tasks-${width}.png`, fullPage: true });
    await page.goto(`${path}?tab=overview#related-tasks`);
    await expect(nav.getByRole('button', { name: '关联任务', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.locator('#related-tasks')).toBeVisible();
    expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(
      true,
    );
  });
}
