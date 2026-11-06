import { test, expect } from '@playwright/test';
import { mockApi, tenantA } from './support/api-fixture.js';
const project = '00000000-0000-4000-8000-000000000010';
test('uploads Excel and Markdown from a code block without invalid editor content (Mock API)', async ({
  page,
}) => {
  await mockApi(page, { authenticated: true });
  let count = 0;
  await page.route('**/attachments', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const markdown = count++ > 0;
    return route.fulfill({
      json: {
        code: 0,
        message: 'OK',
        success: true,
        requestId: 'context',
        data: {
          id: markdown
            ? '01900000-0000-7000-8000-000000000002'
            : '01900000-0000-7000-8000-000000000001',
          originalName: markdown ? '说明.md' : '工时.xlsx',
          mimeType: markdown
            ? 'text/markdown'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          sizeBytes: 100,
          uploaderId: '01900000-0000-7000-8000-000000000003',
          status: 'temp',
          createdAt: '2026-11-06T00:00:00Z',
          expiresAt: '2027-01-01T00:00:00Z',
          contentPath: '/api/content',
          stableReference: 'ignored',
        },
      },
    });
  });
  await page.goto(`/organizations/${tenantA}/projects/${project}/tasks`);
  await page.getByRole('button', { name: '新建任务', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新建任务', exact: true });
  const editor = dialog.getByLabel('任务描述', { exact: true });
  await editor.fill('existing code');
  await editor.press('Control+A');
  await dialog.getByRole('button', { name: '文本样式', exact: true }).click();
  await page.getByRole('menuitem', { name: '独立代码块', exact: true }).click();
  await editor.locator('pre code').click();
  await dialog.getByLabel('选择正文附件').setInputFiles({
    name: '工时.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from('excel'),
  });
  await expect(page.getByRole('dialog', { name: '上传未完成' })).toHaveCount(0);
  await expect(editor.locator('[data-body-file]')).toHaveText('工时.xlsx');
  const fileLink = editor.getByRole('link', { name: '工时.xlsx' });
  await expect(fileLink).toHaveAttribute('target', '_blank');
  await expect(fileLink).toHaveAttribute('href', /\/attachments\/.*\?name=/);
  const arrow = fileLink.locator('.lucide-arrow-up-right');
  await expect(arrow).toHaveCSS('opacity', '0');
  await fileLink.hover();
  await expect(arrow).toHaveCSS('opacity', '1');
  const popupPromise = page.waitForEvent('popup');
  await fileLink.click();
  const popup = await popupPromise;
  expect(new URL(popup.url()).pathname).toContain('/attachments/');
  await popup.close();
  await dialog
    .getByLabel('选择正文附件')
    .setInputFiles({ name: '说明.md', mimeType: 'text/markdown', buffer: Buffer.from('# Notes') });
  await expect(editor.locator('[data-body-file]')).toHaveCount(2);
  await expect(page.getByRole('dialog', { name: '上传未完成' })).toHaveCount(0);
});
