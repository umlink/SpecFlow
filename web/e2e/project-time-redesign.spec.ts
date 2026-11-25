import { expect, test } from '@playwright/test';
import { mockApi, tenantA } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010';
const envelope = (data: unknown) => ({
  code: 0,
  data,
  message: 'OK',
  success: true,
  requestId: 'project-time-redesign',
});

for (const width of [1440, 1280, 1024]) {
  test(`project time keeps the global time hierarchy at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page);
    await page.route('**/api/tenants/*/my-time/policy*', (route) =>
      route.fulfill({
        json: envelope({
          today: '2026-10-30',
          timezone: 'Asia/Shanghai',
          stepHours: '0.50',
          dailyMaxHours: '24.00',
          editWindowDays: 7,
          canManage: false,
          projectArchived: false,
        }),
      }),
    );
    await page.route('**/api/tenants/*/projects/*/time-summary*', (route) =>
      route.fulfill({
        json: envelope({
          dateRange: { startDate: '2026-10-24', endDate: '2026-10-30' },
          timezone: 'Asia/Shanghai',
          statsAsOf: '2026-10-30T00:00:00Z',
          interval: {
            totalHours: '12.00',
            taskHours: '7.50',
            nonTaskHours: '3.00',
            cancelledTaskHours: '1.50',
            byTask: [],
            groupCount: 2,
          },
          cumulative: {
            label: '整个任务累计',
            selectionBasis: 'project_tasks',
            active: {
              taskCount: 2,
              estimateHours: '20.00',
              actualHours: '12.00',
              deviationHours: '-8.00',
              deviationApplicable: true,
            },
            cancelled: {
              taskCount: 1,
              estimateHours: '4.00',
              actualHours: '1.50',
              deviationHours: '-2.50',
              deviationApplicable: false,
            },
            unestimated: {
              taskCount: 1,
              estimateHours: '0.00',
              actualHours: '2.00',
              deviationHours: '2.00',
              deviationApplicable: false,
            },
          },
          offset: 0,
          limit: 20,
        }),
      }),
    );
    await page.route('**/api/tenants/*/projects/*/time-entries?*', (route) =>
      route.fulfill({
        json: envelope({ items: [], total: 0, pageInfo: { nextCursor: null, hasMore: false } }),
      }),
    );

    await page.goto('/login');
    await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
    await page.getByLabel('密码', { exact: true }).fill('correct-password');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('button', { name: /星河研发团队/ }).click();
    await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();

    await page.goto(
      `/organizations/${tenantA}/projects/${projectId}/time?tab=detail&startDate=2026-10-24&endDate=2026-10-30`,
    );
    await expect(page.getByRole('button', { name: '统计区间' })).toHaveText(
      '近 7 天：2026-10-24至2026-10-30',
    );
    await expect(page.getByRole('button', { name: '记录工时', exact: true })).toHaveCount(1);
    await expect(page.getByRole('button', { name: '导出工时 Excel' })).toHaveCount(0);
    await expect(page.getByText('暂无工时记录')).toBeVisible();
    await page.getByRole('tab', { name: '投入分析' }).click();
    await expect(page.getByRole('heading', { name: '任务全周期估算对照' })).toBeVisible();
    await expect(page.getByText('项目合计', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '成员投入' })).toHaveCount(0);
    expect(await page.evaluate<boolean>('document.documentElement.scrollWidth <= innerWidth')).toBe(
      true,
    );
    await page.screenshot({
      path: testInfo.outputPath(`project-time-${width}.png`),
      fullPage: true,
    });
  });
}
