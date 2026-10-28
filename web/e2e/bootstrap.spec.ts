import { expect, test } from '@playwright/test';

test('home, route fallback and the real API proxy work together', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('让团队协作更有条理');
  await page.goto('/missing-page');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('页面不存在');
  await page.getByRole('link', { name: '返回首页' }).click();
  await expect(page).toHaveURL('/');
  const response = await page.request.get('/api/health/live');
  expect(response.status()).toBe(200);
  const body: unknown = await response.json();
  expect(body).toEqual({ status: 'ok' });
  expect(errors).toEqual([]);
});

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 1024, height: 768 },
]) {
  test('home remains readable at ' + viewport.width, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('body')).toHaveJSProperty('scrollWidth', viewport.width);
    await page.screenshot({ path: 'test-results/desktop-' + viewport.width + '.png' });
  });
}
