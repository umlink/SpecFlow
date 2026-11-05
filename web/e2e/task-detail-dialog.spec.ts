import { expect, test } from '@playwright/test';
import { mockApi, tenantA, fixtureTaskId } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010';
const base = `/organizations/${tenantA}/projects/${projectId}`;

for (const width of [1440, 1280, 1024]) {
  test(`task list, workbench and old links share one dialog at ${width}px (Mock APIs)`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page);
    // This scenario exercises the current split workbench and task time contracts.
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      const json = (data: unknown) =>
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            code: 0,
            data,
            message: 'OK',
            success: true,
            requestId: 'task-dialog-fixture',
          }),
        });
      const empty = { count: 0, items: [] };
      if (path.endsWith('/workbench/overview'))
        return json({
          today: '2026-11-02',
          timezone: 'Asia/Shanghai',
          allTasksTotal: 1,
          groups: {
            overdue: empty,
            next7Days: empty,
            noDueDate: empty,
            today: {
              count: 1,
              items: [
                {
                  id: fixtureTaskId,
                  code: 'FLOW-T-1',
                  title: '星河 · 今日待办',
                  status: 'todo',
                  priority: 'P1',
                  dueDate: '2026-11-02',
                  updatedAt: '2026-11-02T00:00:00Z',
                  project: { id: projectId, name: '协作平台' },
                },
              ],
            },
          },
        });
      if (path.endsWith('/workbench/requirements'))
        return json({ total: 0, selectionBasis: 'current_assignee', items: [] });
      if (path.endsWith('/workbench/defects'))
        return json({ assigned: empty, reported: empty, readyForRetest: empty, reopened: empty });
      if (/\/workbench\/recent\/(tasks|requirements)$/.test(path))
        return json({ timezone: 'Asia/Shanghai', recent: [] });
      if (path.endsWith('/my-time/policy'))
        return json({
          today: '2026-11-02',
          timezone: 'Asia/Shanghai',
          stepHours: '0.50',
          dailyMaxHours: '24.00',
          editWindowDays: 7,
          canManage: false,
          projectArchived: false,
        });
      if (path.endsWith('/time-entries'))
        return json({ items: [], total: 0, pageInfo: { hasMore: false, nextCursor: null } });
      return route.fallback();
    });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/login');
    await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
    await page.getByLabel('密码', { exact: true }).fill('correct-password');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('button', { name: /星河研发团队/ }).click();
    await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();

    await page.goto(`${base}/tasks?priority=P1`);
    await page.getByRole('button', { name: '打开任务 实现登录表单校验', exact: true }).click();
    const detail = page.getByRole('dialog', { name: '任务详情', exact: true });
    await expect(
      detail.getByRole('button', { name: '实现登录表单校验', exact: true }),
    ).toBeVisible();
    await expect(page).toHaveURL(
      `${base}/tasks?priority=P1&taskId=${fixtureTaskId}&taskProjectId=${projectId}`,
    );
    await page.screenshot({
      path: info.outputPath(`task-dialog-${width}.png`),
      animations: 'disabled',
    });
    await detail.getByRole('button', { name: '全屏查看' }).click();
    await page.screenshot({
      path: info.outputPath(`task-dialog-full-${width}.png`),
      animations: 'disabled',
    });
    await page.keyboard.press('Escape');
    await expect(detail.getByRole('button', { name: '全屏查看' })).toBeVisible();
    await detail.getByRole('button', { name: '实现登录表单校验', exact: true }).click();
    await detail.getByLabel('任务标题', { exact: true }).fill('尚未保存');
    await detail.getByRole('button', { name: '关闭', exact: true }).click();
    const discard = page.getByRole('dialog', { name: '放弃未保存的修改？' });
    await discard.getByRole('button', { name: '继续编辑' }).click();
    await expect(detail.getByLabel('任务标题', { exact: true })).toHaveValue('尚未保存');
    await detail.getByRole('button', { name: '关闭', exact: true }).click();
    await discard.getByRole('button', { name: '放弃并离开' }).click();
    await expect(detail).toHaveCount(0);
    await expect(page).toHaveURL(`${base}/tasks?priority=P1`);

    const source = `/organizations/${tenantA}/workbench?wbGroup=today`;
    await page.goto(source);
    const workbenchTable = page.getByRole('table', { name: '今天任务列表', exact: true });
    await expect(workbenchTable).toBeVisible();
    // The grow column must follow the pointer rather than having its new width
    // cancelled out by automatic viewport filling.
    const taskHeader = workbenchTable.locator('thead th').nth(1);
    const taskBoundary = page.getByRole('separator', { name: '调整任务列宽' });
    const beforeDrag = await taskBoundary.boundingBox();
    const beforeHeader = await taskHeader.boundingBox();
    if (!beforeDrag || !beforeHeader) throw new Error('Task column boundary is not visible');
    const startX = beforeDrag.x + beforeDrag.width / 2;
    const startY = beforeDrag.y + beforeDrag.height / 2;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX - 60, startY, { steps: 6 });
    await expect
      .poll(async () => {
        const boundary = await taskBoundary.boundingBox();
        return boundary ? boundary.x + boundary.width / 2 : 0;
      })
      .toBeCloseTo(startX - 60, 0);
    await page.mouse.up();
    const workbenchViewport = page.getByRole('region', { name: '今天任务列表滚动区域' });
    const viewportBox = await workbenchViewport.boundingBox();
    const resizedTableBox = await workbenchTable.boundingBox();
    if (!viewportBox || !resizedTableBox) throw new Error('Resized table is not visible');
    expect(resizedTableBox.width).toBeGreaterThanOrEqual(viewportBox.width - 1);
    await expect
      .poll(async () => (await taskHeader.boundingBox())?.width ?? 0)
      .toBeCloseTo(beforeHeader.width - 60, 0);
    const lastHeader = workbenchTable.locator('thead th').last();
    await expect(lastHeader.getByRole('separator')).toHaveCount(0);
    await expect(lastHeader).toHaveCSS('border-right-width', '0px');
    await expect(page.getByRole('heading', { name: '今天任务列表', exact: true })).toHaveCount(0);
    await expect(workbenchTable.getByRole('columnheader', { name: /^任务/ })).toHaveCSS(
      'border-right-width',
      '1px',
    );
    expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(
      true,
    );
    await page.screenshot({
      path: info.outputPath(`workbench-table-${width}.png`),
      animations: 'disabled',
    });
    await page.getByRole('button', { name: /星河 · 今日待办/ }).click();
    await expect(
      detail.getByRole('button', { name: '实现登录表单校验', exact: true }),
    ).toBeVisible();
    await expect(page).toHaveURL(`${source}&taskId=${fixtureTaskId}&taskProjectId=${projectId}`);
    await page.reload();
    await expect(
      detail.getByRole('button', { name: '实现登录表单校验', exact: true }),
    ).toBeVisible();
    await detail.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(page).toHaveURL(source);

    await page.getByRole('separator', { name: '调整项目列宽' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('button', { name: '显示列', exact: true })).toHaveCount(0);
    await page.getByRole('tab', { name: /^全部/ }).click();
    const allTasks = page.getByRole('table', { name: '全部未完成任务列表', exact: true });
    await expect(
      allTasks.getByRole('button', { name: '星河 · 远期任务', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: '全部未完成任务列表', exact: true }),
    ).toHaveCount(0);
    await expect(page.getByRole('separator', { name: '调整项目列宽' })).toHaveAttribute(
      'aria-valuenow',
      '196',
    );
    await expect(page.getByText('本页 1 项 · 共 21 项')).toBeVisible();
    await page.getByRole('button', { name: '下一页', exact: true }).click();
    await expect(
      allTasks.getByRole('button', { name: '星河 · 下一页任务', exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(
      allTasks.getByRole('button', { name: '星河 · 下一页任务', exact: true }),
    ).toBeVisible();
    const pageSize = page.getByRole('button', { name: '全部未完成任务列表每页数量' });
    await expect(page.getByRole('separator', { name: '调整项目列宽' })).toHaveAttribute(
      'aria-valuenow',
      '196',
    );
    await pageSize.click();
    await page.getByRole('menuitemradio', { name: '每页 50 项', exact: true }).click();
    await expect(page).toHaveURL(/wbLimit=50/);
    await expect(page).not.toHaveURL(/wbCursor=/);
    await expect(
      allTasks.getByRole('button', { name: '星河 · 远期任务', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: '返回首屏' })).toBeDisabled();
    await expect(page.getByRole('button', { name: '显示列', exact: true })).toHaveCount(0);
    expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(
      true,
    );
    await page.screenshot({
      path: info.outputPath(`workbench-all-table-${width}.png`),
      animations: 'disabled',
    });

    await page.goto(`${base}/tasks/${fixtureTaskId}`);
    await expect(
      detail.getByRole('button', { name: '实现登录表单校验', exact: true }),
    ).toBeVisible();
    await expect(page).toHaveURL(
      `${base}/tasks?taskId=${fixtureTaskId}&taskProjectId=${projectId}`,
    );
    await detail.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(page).toHaveURL(`${base}/tasks`);
    expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(
      true,
    );
    expect(errors).toEqual([]);
  });
}
