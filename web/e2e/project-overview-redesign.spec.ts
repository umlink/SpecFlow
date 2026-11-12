import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { overview, overviewModule, projectA } from './support/project-overview-fixture.js';
import { mockApi, tenantA } from './support/api-fixture.js';

type ElementRectReader = {
  getBoundingClientRect(): { x: number; width: number; top: number; bottom: number };
};
async function setup(page: Page, total: number, isDenied = () => false, taskCount = 1) {
  await mockApi(page);
  await page.route(
    /\/overview(?:\/(?:workload|iteration-delays|blocked-tasks|overdue-tasks))?(?:\?.*)?$/,
    async (route) => {
      if (isDenied())
        return route.fulfill({
          status: 403,
          contentType: 'application/json',
          body: JSON.stringify({
            code: 1003,
            data: null,
            message: 'Denied',
            success: false,
            requestId: 'denied',
          }),
        });
      const url = new URL(route.request().url());
      const data = overview();
      for (const key of ['blocked', 'overdue'] as const) {
        const item = data[key].items[0];
        if (item)
          data[key] = {
            ...data[key],
            items: Array.from({ length: taskCount }, (_, index) => ({
              ...item,
              id: '00000000-0000-4000-8000-' + String(500 + index).padStart(12, '0'),
              code: 'FLOW-T-' + (index + 1),
            })),
            total: taskCount,
          };
      }
      const offset = Number(url.searchParams.get('offset') ?? 0);
      data.load = {
        items: Array.from({ length: Math.min(10, Math.max(total - offset, 0)) }, (_, i) => ({
          userId: '00000000-0000-4000-8000-' + String(offset + i + 100).padStart(12, '0'),
          displayName:
            offset + i === 0 ? '负责跨组织协作与数据导入的项目成员' : '成员' + (offset + i + 1),
          activeMember: true,
          taskCount: (offset + i) % 7,
          inProgress: 0,
          blocked: 0,
          overdue: 0,
        })),
        total,
        offset,
        limit: 10,
      };
      if (!total) {
        data.totals = {
          requirements: 0,
          iterations: 0,
          tasks: 0,
          members: 0,
          cumulativeHours: '0',
        };
        data.iterations = { items: [], total: 0, offset: 0, limit: 10 };
        data.blocked = { items: [], total: 0, offset: 0, limit: 10 };
        data.overdue = { ...data.blocked };
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          data: overviewModule(data, url.pathname.split('/overview/')[1]),
          message: 'OK',
          success: true,
          requestId: 'overview',
        }),
      });
    },
  );
}
async function loginAndOpen(page: Page) {
  await page.goto('/login');
  await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
  await page.getByLabel('密码', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.getByRole('button', { name: /星河研发团队/ }).click();
  await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();
  await page.goto('/organizations/' + tenantA + '/projects/' + projectA);
  await expect(page.getByRole('region', { name: '项目统计' })).toBeVisible();
}
test('focused overview places filters after introduction and all four modules on separate rows', async ({
  page,
}) => {
  await setup(page, 15);
  await loginAndOpen(page);
  for (const width of [1668, 1280, 1024, 390]) {
    await page.setViewportSize({ width, height: 1100 });
    await expect(page.getByRole('region', { name: '项目基础信息' })).toBeVisible();
    const rects = await page
      .locator('.po-chart-grid > *, .po-list-grid > *')
      .evaluateAll((elements: ElementRectReader[]) =>
        elements.map((el) => {
          const r = el.getBoundingClientRect();
          return { x: r.x, width: r.width, top: r.top, bottom: r.bottom };
        }),
      );
    expect(rects).toHaveLength(4);
    const first = rects[0];
    if (!first) throw new Error('Missing module');
    for (let i = 1; i < rects.length; i++) {
      const current = rects[i],
        previous = rects[i - 1];
      if (!current || !previous) throw new Error('Missing module');
      expect(current.top).toBeGreaterThan(previous.bottom);
      expect(Math.abs(current.x - first.x)).toBeLessThan(1);
      expect(Math.abs(current.width - first.width)).toBeLessThan(1);
    }
    const intro = await page.getByRole('region', { name: '项目基础信息' }).boundingBox();
    const filters = await page.getByRole('region', { name: '概览筛选' }).boundingBox();
    if (!intro || !filters) throw new Error('Missing project introduction or filters');
    expect(filters.y).toBeGreaterThanOrEqual(intro.y + intro.height);
    await expect(page.getByRole('region', { name: '累计投入工时' })).toHaveCount(0);
    await expect(page.getByText('累计投入工时', { exact: true })).toBeVisible();
    for (const name of ['每日工时', '最近更新', '规则风险', '任务状态分布'])
      await expect(page.getByRole('region', { name })).toHaveCount(0);
    await expect(page.locator('body')).toHaveJSProperty('scrollWidth', width);
    for (const footer of await page.locator('.po-list-grid .po-pagination').all())
      await expect(footer).toHaveCSS('border-top-width', '0px');
    for (const cell of await page.locator('.po-list-grid table tbody > tr:last-child > td').all())
      await expect(cell).toHaveCSS('border-bottom-width', '0px');
    await page.locator('#blocked-tasks').scrollIntoViewIfNeeded();
    await page.screenshot({
      path: 'test-results/project-overview-redesign/overview-' + width + '.png',
      fullPage: true,
    });
  }
});
for (const taskCount of [0, 1, 3, 10]) {
  test(`alert tables keep a single bottom boundary with ${taskCount} records (Mock)`, async ({
    page,
  }) => {
    await setup(page, 15, undefined, taskCount);
    await loginAndOpen(page);
    for (const kind of ['blocked', 'overdue']) {
      const panel = page.locator('#' + kind + '-tasks');
      await panel.scrollIntoViewIfNeeded();
      await expect(panel).toHaveCSS('border-bottom-width', '0px');
      const table = panel.getByRole('table');
      await expect(table).toBeVisible();
      await expect(panel.locator('.po-pagination')).toHaveCSS('border-top-width', '0px');
      if (!taskCount) {
        await expect(table.getByText(/当前没有.*任务/)).toBeVisible();
        continue;
      }
      const region = panel.getByRole('region', { name: /表格滚动区域/ });
      await region.evaluate((element: { scrollTop: number; scrollHeight: number }) => {
        element.scrollTop = element.scrollHeight;
      });
      const lastRow = table.locator('tbody tr[aria-rowindex="' + (taskCount + 1) + '"]');
      await expect(lastRow).toBeVisible();
      for (const cell of await lastRow.locator('td').all())
        await expect(cell).toHaveCSS('border-bottom-width', '0px');
      if (taskCount > 1)
        for (const cell of await lastRow.locator('xpath=preceding-sibling::tr[1]/td').all())
          await expect(cell).toHaveCSS('border-bottom-width', '1px');
    }
  });
}

test('member pages remain addressable after reload and support zero workload', async ({ page }) => {
  await setup(page, 31);
  await loginAndOpen(page);
  await expect(
    page.getByRole('link', { name: '查看负责跨组织协作与数据导入的项目成员的全部任务' }),
  ).toContainText('0');
  await page.getByRole('button', { name: '下一页成员' }).click();
  await expect(page.getByText('成员11', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/loadOffset=10/);
  await page.reload();
  await expect(page.getByText('成员11', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '下一页成员' }).click();
  await expect(page.getByText('成员21', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '下一页成员' }).click();
  await expect(page.getByText('成员31', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '下一页成员' })).toBeDisabled();
});

test('pagination and date changes request only the affected module', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.includes('/overview')) calls.push(path);
  });
  await setup(page, 31);
  await loginAndOpen(page);
  await expect(page.getByText('25%', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: '查看成员10的全部任务' })).toBeVisible();
  const base = '/api/tenants/' + tenantA + '/projects/' + projectA + '/overview';
  await page.getByRole('button', { name: '下一页成员' }).click();
  await expect(page.getByText('成员11', { exact: true })).toBeVisible();
  expect(calls.filter((path) => path === base + '/workload')).toHaveLength(2);
  for (const path of [
    base,
    base + '/iteration-delays',
    base + '/blocked-tasks',
    base + '/overdue-tasks',
  ])
    expect(calls.filter((value) => value === path)).toHaveLength(1);
  await page.getByRole('button', { name: '时间范围' }).click();
  await page.getByRole('menuitemradio', { name: '本月' }).click();
  await expect
    .poll(() => calls.filter((path) => path === base + '/iteration-delays').length)
    .toBe(2);
  expect(calls.filter((path) => path === base + '/workload')).toHaveLength(2);
  expect(calls.filter((path) => path === base)).toHaveLength(1);
  await expect(page).toHaveURL(/loadOffset=10/);
});
test('empty project stays readable and revoked access clears statistics', async ({ page }) => {
  let denied = false;
  await setup(page, 0, () => denied);
  await loginAndOpen(page);
  await expect(page.getByText('当前范围内没有成员负载。')).toBeVisible();
  await expect(page.getByText('当前没有逾期任务。')).toBeVisible();
  denied = true;
  await page.getByRole('button', { name: '刷新概览' }).click();
  await expect(page.getByText('暂时无法访问这些项目', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: '项目统计' })).toHaveCount(0);
});
