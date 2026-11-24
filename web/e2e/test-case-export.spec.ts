import { expect, test } from '@playwright/test';
import { mockApi, tenantA } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010';
const requirementId = '00000000-0000-4000-8000-000000000012';
test('requires a first-position requirement filter and exports all selected case filters (Mock API)', async ({
  page,
}) => {
  await mockApi(page, { authenticated: true });
  await page.route(/\/api\/tenants\/[^/]+\/projects\/[^/]+\/test-cases\?/, (route) =>
    route.fulfill({
      json: {
        code: 0,
        success: true,
        message: 'OK',
        requestId: 'cases',
        data: { items: [], total: 0, pageInfo: { hasMore: false, nextCursor: null } },
      },
    }),
  );
  const exported: URL[] = [];
  await page.route('**/exports/test-cases.xlsx?*', (route) => {
    exported.push(new URL(route.request().url()));
    return route.fulfill({
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      body: Buffer.from('mock-workbook'),
    });
  });
  const path = `/organizations/${tenantA}/projects/${projectId}/test-cases`;
  await page.goto(path);
  const button = page.getByRole('button', { name: '导出', exact: true });
  await expect(button).toBeDisabled();
  await page.locator('[data-slot="tooltip-trigger"]').filter({ has: button }).hover();
  await expect(page.getByText('请先选择需求再导出', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('group', { name: '用例筛选' }).getByRole('combobox').first(),
  ).toHaveAccessibleName('按需求筛选');
  await page.goto(
    `${path}?requirementId=${requirementId}&state=retired&executionStatus=failed&method=api&priority=P1&code=FX-C-1`,
  );
  await expect(button).toBeEnabled();
  await button.click();
  const download = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Excel', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('test-cases.xlsx');
  expect(exported).toHaveLength(1);
  expect(Object.fromEntries(exported[0]?.searchParams ?? [])).toEqual({
    requirementId,
    state: 'retired',
    executionStatus: 'failed',
    method: 'api',
    priority: 'P1',
    code: 'FX-C-1',
  });
  await page.getByRole('button', { name: '重置', exact: true }).click();
  await expect(button).toBeDisabled();
});
