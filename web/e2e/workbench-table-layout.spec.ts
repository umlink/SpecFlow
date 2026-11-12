import { expect, test, type Locator } from '@playwright/test';
import { mockApi, tenantA } from './support/api-fixture.js';

async function expectSharedDivider(table: Locator, viewport: Locator) {
  const footer = viewport.locator('../..').locator('[data-slot="data-table-footer"]');
  const lastRow = table.locator('tbody tr:not([aria-hidden="true"])').last();
  await expect
    .poll(async () => {
      const row = await lastRow.boundingBox();
      const bar = await footer.boundingBox();
      return row && bar ? Math.abs(bar.y - (row.y + row.height)) : 100;
    })
    .toBeLessThan(1);
  await expect(footer).toHaveCSS('border-top-width', '1px');
  for (const cell of await lastRow.locator('td').all())
    await expect(cell).toHaveCSS('border-bottom-width', '0px');
}

for (const width of [1440, 1280, 1024]) {
  test(`short and scrolling workbench tables share a single divider at ${width}px (Mock)`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page);
    let count = 2;
    let hasRequirements = true;
    const project = { id: '00000000-0000-4000-8000-000000000010', name: '布局测试项目' };
    const items = (length: number) =>
      Array.from({ length }, (_, index) => ({
        id: `00000000-0000-4000-8000-${String(500 + index).padStart(12, '0')}`,
        code: `FLOW-T-${index + 1}`,
        title: `布局任务 ${index + 1}`,
        project,
        status: 'todo',
        priority: 'P2',
        dueDate: null,
        updatedAt: '2026-11-04T00:00:00Z',
      }));
    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      const json = (data: unknown) =>
        route.fulfill({
          json: { code: 0, data, message: 'OK', success: true, requestId: 'layout-fixture' },
        });
      const empty = { count: 0, items: [] };
      if (path.endsWith('/workbench/overview'))
        return json({
          today: '2026-11-04',
          timezone: 'Asia/Shanghai',
          allTasksTotal: count,
          groups: {
            overdue: empty,
            today: { count: 2, items: items(2) },
            next7Days: empty,
            noDueDate: empty,
          },
        });
      if (path.endsWith('/workbench/requirements'))
        return json({
          total: hasRequirements ? 1 : 0,
          selectionBasis: 'current_assignee',
          items: hasRequirements
            ? [
                {
                  id: '00000000-0000-4000-8000-000000000030',
                  code: 'FLOW-R-1',
                  project,
                  title: '工作台需求表格',
                  status: 'confirmed',
                  updatedAt: '2026-11-04T00:00:00Z',
                },
              ]
            : [],
        });
      if (path.endsWith('/workbench/defects')) {
        const item = {
          id: '00000000-0000-4000-8000-000000000040',
          code: 'FLOW-D-1',
          project,
          title: '工作台缺陷表格',
          status: 'reported',
          severity: 'high',
          updatedAt: '2026-11-04T00:00:00Z',
        };
        return json({
          assigned: { count: 1, items: [item] },
          reported: { count: 1, items: [item] },
          readyForRetest: empty,
          reopened: empty,
        });
      }
      if (path.endsWith('/workbench/recent/tasks'))
        return json({
          timezone: 'Asia/Shanghai',
          recent: [
            {
              id: '00000000-0000-4000-8000-000000000050',
              code: 'FLOW-T-50',
              project,
              title: '工作台动态表格',
              type: 'task',
              status: 'in_progress',
              updatedAt: '2026-11-04T00:00:00Z',
            },
          ],
        });
      if (path.endsWith('/workbench/recent/requirements'))
        return json({ timezone: 'Asia/Shanghai', recent: [] });
      if (path.endsWith('/my-tasks'))
        return json({
          items: items(Math.min(count, Number(url.searchParams.get('limit')) || 20)),
          total: count,
          pageInfo: { hasMore: false, nextCursor: null },
        });
      return route.fallback();
    });
    await page.goto('/login');
    await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
    await page.getByLabel('密码', { exact: true }).fill('correct-password');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('button', { name: /星河研发团队/ }).click();
    await page.goto(`/organizations/${tenantA}/workbench?wbGroup=today`);
    await expect(page.getByRole('button', { name: '查看全部', exact: true })).toHaveCount(0);
    await expect(page.getByText('当前组织中，分配给我的未完成任务')).toHaveCount(0);
    const short = page.getByRole('table', { name: '今天任务列表', exact: true });
    const shortViewport = page.getByRole('region', { name: '今天任务列表滚动区域', exact: true });
    await expect(short.getByRole('button', { name: '布局任务 2', exact: true })).toBeVisible();
    await expectSharedDivider(short, shortViewport);
    await expect
      .poll(() =>
        shortViewport.evaluate((element: { clientHeight: number }) => element.clientHeight),
      )
      .toBe(40 + 2 * 44);
    await page.screenshot({ path: info.outputPath('short-table.png'), animations: 'disabled' });

    const all = page.getByRole('table', { name: '全部未完成任务列表', exact: true });
    const viewport = page.getByRole('region', { name: '全部未完成任务列表滚动区域', exact: true });
    for (const length of [8, 20]) {
      count = length;
      await page.goto(`/organizations/${tenantA}/workbench?view=all&wbLimit=100`);
      await expect(all.getByRole('button', { name: '布局任务 1', exact: true })).toBeVisible();
      await expect
        .poll(() => viewport.evaluate((element: { clientHeight: number }) => element.clientHeight))
        .toBe(40 + 8 * 44);
      if (length === 20) {
        const windowLastRow = all.locator('tbody tr[aria-rowindex]').last();
        await expect
          .poll(async () => Number(await windowLastRow.getAttribute('aria-rowindex')))
          .toBeLessThan(length + 1);
        for (const cell of await windowLastRow.locator('td').all())
          await expect(cell).toHaveCSS('border-bottom-width', '1px');
      }
      await viewport.evaluate((element: { scrollTop: number; scrollHeight: number }) => {
        element.scrollTop = element.scrollHeight;
      });
      await expect(
        all.getByRole('button', { name: `布局任务 ${length}`, exact: true }),
      ).toBeVisible();
      await expectSharedDivider(all, viewport);
    }
    await page.screenshot({ path: info.outputPath('scrolling-table.png'), animations: 'disabled' });
    count = 2;
    await page.getByRole('button', { name: '全部未完成任务列表每页数量' }).click();
    await page.getByRole('menuitemradio', { name: '每页 30 项', exact: true }).click();
    await expect(page.getByText('本页 2 项 · 共 2 项')).toBeVisible();
    await expectSharedDivider(all, viewport);
    count = 0;
    await page.getByRole('button', { name: '全部未完成任务列表每页数量' }).click();
    await page.getByRole('menuitemradio', { name: '每页 40 项', exact: true }).click();
    await expect(page.getByText('当前没有未完成任务')).toBeVisible();
    await expect(page.getByRole('button', { name: '全部未完成任务列表每页数量' })).toBeEnabled();

    const modules = page.getByRole('tablist', { name: '工作台模块', exact: true });
    await expect(modules.getByRole('tab')).toHaveCount(4);
    await expect(modules.locator('svg')).toHaveCount(4);
    await expect(modules).toHaveAttribute('data-variant', 'default');
    await modules.getByRole('tab', { name: '我的需求', exact: true }).click();
    await expect(page.getByRole('table', { name: '我的需求列表', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '工作台需求表格', exact: true })).toBeVisible();
    await page.reload();
    await expect(modules.getByRole('tab', { name: '我的需求', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByRole('table', { name: '我的需求列表', exact: true })).toBeVisible();
    await page.screenshot({
      path: info.outputPath('requirements-tab.png'),
      animations: 'disabled',
    });
    await modules.getByRole('tab', { name: '我的缺陷', exact: true }).click();
    const defectTable = page.getByRole('table', { name: '我的缺陷列表', exact: true });
    await expect(
      defectTable.getByRole('link', { name: '工作台缺陷表格', exact: true }),
    ).toHaveCount(1);
    await expect(defectTable.getByText('我负责的、我提交的', { exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath('defects-tab.png'), animations: 'disabled' });
    await modules.getByRole('tab', { name: '最近动态', exact: true }).click();
    await expect(page.getByRole('table', { name: '最近动态列表', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '工作台动态表格', exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath('recent-tab.png'), animations: 'disabled' });
    await modules.getByRole('tab', { name: '我的需求', exact: true }).click();
    hasRequirements = false;
    await page.getByRole('button', { name: '刷新工作台', exact: true }).click();
    await expect(modules.getByRole('tab', { name: '我的需求', exact: true })).toHaveCount(0);
    await expect(modules.getByRole('tab', { name: '我的任务', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page).not.toHaveURL(/wbSection=/);
    expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(
      true,
    );
  });
}
