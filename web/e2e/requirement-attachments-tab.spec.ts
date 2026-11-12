import { expect, test } from '@playwright/test';
import { mockApi, tenantA } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010';
const requirementId = '00000000-0000-4000-8000-000000000012';
const path = `/organizations/${tenantA}/projects/${projectId}/requirements/${requirementId}`;

for (const width of [1440, 1280, 1024]) {
  test(`requirement attachments have a separate tab at ${width}px (Mock API)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page, { authenticated: true });
    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/task-summary')) {
        return route.fulfill({
          json: {
            code: 0,
            success: true,
            message: 'OK',
            requestId: 'task-summary-layout',
            data: {
              counts: { todo: 1, in_progress: 0, blocked: 0, done: 0, cancelled: 0 },
              dataAsOf: '2026-11-10T00:00:00Z',
            },
          },
        });
      }
      if (url.pathname.endsWith('/task-plans') && route.request().method() === 'GET') {
        return route.fulfill({
          json: {
            code: 0,
            success: true,
            message: 'OK',
            requestId: 'related-tasks-layout',
            data: {
              items: [
                {
                  id: '00000000-0000-4000-8000-000000000080',
                  code: 'FLOW-T-1',
                  plan: {
                    status: 'ready',
                    revision: 1,
                    updatedAt: '2026-11-10T00:00:00Z',
                    updatedBy: '00000000-0000-4000-8000-000000000003',
                  },
                  projectId,
                  title: '实现登录表单校验',
                  status: 'todo',
                  priority: 'P1',
                  assignee: { id: '00000000-0000-4000-8000-000000000003', displayName: '林沐' },
                  createdBy: { id: '00000000-0000-4000-8000-000000000003', displayName: '林沐' },
                  iterationId: null,
                  requirementId,
                  hasCloseSnapshot: false,
                  version: 0,
                  estimateHours: '4',
                  dueDate: '2026-11-05',
                  createdAt: '2026-10-28T08:00:00Z',
                  updatedAt: '2026-10-29T02:00:00Z',
                },
              ],
              total: 1,
              missing: 0,
              pageInfo: { hasMore: false, nextCursor: null },
            },
          },
        });
      }
      if (url.pathname.endsWith('/technical-plan'))
        return route.fulfill({
          json: {
            code: 0,
            success: true,
            message: 'OK',
            requestId: 'task-plan',
            data: {
              taskId: '00000000-0000-4000-8000-000000000080',
              taskVersion: 1,
              contextHash: 'a'.repeat(64),
              status: 'ready',
              revision: 1,
              updatedAt: '2026-11-10T00:00:00Z',
              updatedBy: '00000000-0000-4000-8000-000000000003',
              bodyMd: '# 登录校验实施方案\n\n复用现有表单校验和错误反馈。',
            },
          },
        });
      return route.fallback();
    });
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
      '状态时间线',
    ]);
    await expect(page.locator('#related-tasks')).toBeHidden();
    const fileInput = page.getByLabel('选择要上传的文件', { exact: true });
    await expect(page.getByRole('button', { name: '上传附件', exact: true })).toBeHidden();
    await page.getByRole('button', { name: '编辑需求概述', exact: true }).click();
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
    const attachments = page.locator('[data-slot="card"]').filter({ has: fileInput });
    await expect(attachments).toHaveCSS('border-radius', '0px');
    await expect(attachments).toHaveCSS('border-left-width', '0px');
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
    await expect(page.getByRole('link', { name: /FLOW-T-1/ })).toBeVisible();
    await expect(page.locator('#related-tasks')).toHaveCSS('border-radius', '0px');
    await expect(page.locator('#related-tasks')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(page.locator('#related-tasks')).toBeVisible();
    await expect(page.getByRole('button', { name: '上传附件', exact: true })).toBeHidden();
    await page.reload();
    await expect(nav.getByRole('button', { name: '关联任务', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await page.getByRole('button', { name: '查看 FLOW-T-1 技术方案' }).click();
    const sheet = page.getByRole('dialog', { name: /FLOW-T-1 · 技术方案/ });
    await expect(sheet.getByText('登录校验实施方案', { exact: true })).toBeVisible();
    await expect(sheet.getByRole('link', { name: '打开关联任务' })).toHaveAttribute(
      'href',
      /taskId=/,
    );
    await expect(sheet.getByRole('button', { name: '编辑方案' })).toHaveCount(0);
    await page.screenshot({
      path: `test-results/requirement-task-plan-${width}.png`,
      fullPage: true,
      animations: 'disabled',
    });
    await sheet.getByRole('button', { name: '关闭', exact: true }).click();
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
