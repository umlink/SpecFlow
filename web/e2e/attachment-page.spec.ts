import { test, expect } from '@playwright/test';
import { mockApi, tenantA } from './support/api-fixture.js';

test('opens attachment links as an authenticated standalone page (Mock API)', async ({ page }) => {
  await mockApi(page, { authenticated: true });
  const base = `/organizations/${tenantA}/projects/00000000-0000-4000-8000-000000000010/attachments/01900000-0000-7000-8000-000000000001`;
  let requests = 0;
  await page.route('**/attachments/*/content', (route) => {
    requests++;
    return route.fulfill({ contentType: 'text/markdown', body: '# Notes' });
  });
  await page.goto(`${base}?name=${encodeURIComponent('说明.md')}`);
  await expect(page.getByRole('heading', { name: '说明.md' })).toBeVisible();
  await expect(page.locator('iframe')).toHaveAttribute('src', /^blob:/);
  await expect(page.getByRole('button', { name: '下载', exact: true })).toHaveAttribute(
    'download',
    '说明.md',
  );
  expect(requests).toBe(1);
  await page.route('**/attachments/*/content', (route) =>
    route.fulfill({
      status: 403,
      json: { code: 40300, message: '无权访问此附件', success: false, requestId: 'denied' },
    }),
  );
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('无权访问此附件');
  await expect(page.locator('iframe')).toHaveCount(0);
});
