import { expect, test, type Page } from '@playwright/test';
import { z } from 'zod';
import { fixtureIterationId, fixtureTaskId, mockApi, tenantA } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010';
const listPath = `/organizations/${tenantA}/projects/${projectId}/tasks`;
const apiPath = `/api/tenants/${tenantA}/projects/${projectId}/tasks`;

async function fixture(page: Page, holdReadsAfterWrite = false) {
  await mockApi(page);
  let current = {
    id: fixtureTaskId,
    projectId,
    code: 'FLOW-T-1',
    title: '实现登录表单校验',
    parentTaskId: '00000000-0000-4000-8000-000000000099',
    labels: [
      { id: '00000000-0000-4000-8000-000000000090', name: '客户端体验', color: 'blue' },
      { id: '00000000-0000-4000-8000-000000000091', name: '回归验证', color: 'green' },
    ],
    status: 'todo',
    priority: 'P1',
    assignee: { id: '00000000-0000-4000-8000-000000000003', displayName: '林沐' },
    iterationId: fixtureIterationId,
    hasCloseSnapshot: false,
    version: 0,
    createdBy: { id: '00000000-0000-4000-8000-000000000003', displayName: '林沐' },
    createdAt: '2026-10-28T08:00:00Z',
    updatedAt: '2026-11-02T02:00:00Z',
    requirementId: null,
    estimateHours: '4',
    dueDate: '2026-11-05',
    descriptionMd: '任务说明',
    blockedReason: z.string().nullable().parse(null),
  };
  const requests: string[] = [];
  const writes: { method: string; version: number; priority?: string; to?: string }[] = [];
  let releaseRead = () => undefined as void;
  const readGate = new Promise<void>((resolve) => {
    releaseRead = resolve;
  });
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/'))
      requests.push(`${request.method()} ${new URL(request.url()).pathname}`);
  });
  await page.route('**/api/tenants/*/projects/*/tasks**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const method = route.request().method();
    const fulfill = (data: unknown) =>
      route.fulfill({
        json: { code: 0, data, message: 'OK', success: true, requestId: 'inline-edit-fixture' },
      });
    if (path === apiPath && method === 'GET') {
      if (holdReadsAfterWrite && writes.length) await readGate;
      const match =
        (!url.searchParams.get('status') || url.searchParams.get('status') === current.status) &&
        (!url.searchParams.get('priority') ||
          url.searchParams.get('priority') === current.priority);
      return fulfill({
        items: match ? [current] : [],
        total: match ? 1 : 0,
        pageInfo: { nextCursor: null, hasMore: false },
      });
    }
    if (path === `${apiPath}/${fixtureTaskId}` && method === 'GET') return fulfill(current);
    if (path.startsWith(`${apiPath}/${fixtureTaskId}`) && ['PATCH', 'POST'].includes(method)) {
      const input: unknown = route.request().postDataJSON();
      const body = z
        .object({
          version: z.number(),
          priority: z.enum(['P0', 'P1', 'P2', 'P3']).optional(),
          to: z.enum(['todo', 'in_progress', 'blocked', 'done']).optional(),
          blockedReason: z.string().optional(),
          confirm: z.boolean().optional(),
        })
        .parse(input);
      if (body.version !== current.version)
        return route.fulfill({
          status: 409,
          json: {
            code: 1007,
            data: null,
            success: false,
            message: 'Version conflict',
            requestId: 'inline-edit-fixture',
          },
        });
      writes.push({ method, version: body.version, priority: body.priority, to: body.to });
      if (method === 'PATCH' && body.priority) current = { ...current, priority: body.priority };
      else if (path.endsWith('/cancel') && body.confirm)
        current = { ...current, status: 'cancelled' };
      else if (path.endsWith('/reopen') && body.confirm) current = { ...current, status: 'todo' };
      else if (body.to)
        current = {
          ...current,
          status: body.to,
          blockedReason: body.blockedReason ?? current.blockedReason,
        };
      current = { ...current, version: current.version + 1 };
      return fulfill(current);
    }
    return route.fallback();
  });
  return { requests, writes, releaseRead };
}

async function openList(page: Page, query = '') {
  await page.goto('/login');
  await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
  await page.getByLabel('密码', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.getByRole('button', { name: /星河研发团队/ }).click();
  await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();
  await page.goto(listPath + query);
  await expect(page.getByRole('button', { name: '修改任务 FLOW-T-1 的状态' })).toBeEnabled();
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 1024, height: 768 },
]) {
  test(`task scrollbars preserve pinned edge columns at ${viewport.width}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    await fixture(page);
    await openList(page);
    await page.getByRole('separator', { name: '调整任务列宽' }).focus();
    for (let step = 0; step < 30; step++) await page.keyboard.press('ArrowRight');
    const region = page.getByRole('region', { name: '任务列表滚动区域' });
    const horizontal = page.locator(
      '[data-slot="data-table-scrollbar"][data-orientation="horizontal"]',
    );
    await expect(
      page.locator('[data-slot="data-table-scrollbar"][data-orientation="vertical"]'),
    ).toHaveCount(0);
    await region.hover();
    await expect(horizontal).toHaveCSS('opacity', '0');
    const table = page.getByRole('table', { name: '任务列表' });
    const edges = [
      table.locator('thead th').first(),
      table.locator('thead th').last(),
      table.locator('tbody tr:not([aria-hidden]) td').first(),
      table.locator('tbody tr:not([aria-hidden]) td').last(),
    ];
    const before = await Promise.all(edges.map((cell) => cell.boundingBox()));
    await page.mouse.wheel(180, 0);
    await expect(horizontal).toHaveCSS('opacity', '1');
    await expect
      .poll(() => region.evaluate((element: { scrollLeft: number }) => element.scrollLeft))
      .toBeGreaterThan(0);
    for (const [index, cell] of edges.entries()) {
      expect((await cell.boundingBox())?.x).toBeCloseTo(before[index]?.x ?? 0, 0);
    }
    await page.screenshot({
      path: testInfo.outputPath(`tasks-scrollbars-${viewport.width}.png`),
    });
    await expect(horizontal).toHaveCSS('opacity', '0');
  });

  test(`static menus and confirmed inline edits at ${viewport.width}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    const f = await fixture(page);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await openList(page);
    await expect(page.getByRole('table', { name: '任务列表' })).toBeVisible();
    const before = f.requests.slice();
    const status = page.getByRole('button', { name: '修改任务 FLOW-T-1 的状态' });
    const priority = page.getByRole('button', { name: '修改任务 FLOW-T-1 的优先级' });
    await status.click();
    await expect(page.getByRole('menuitem')).toHaveCount(5);
    await page.keyboard.press('Escape');
    await priority.click();
    await expect(page.getByRole('menuitem')).toHaveCount(4);
    expect(f.requests).toEqual(before);
    await page.getByRole('menuitem', { name: /P0/ }).click();
    await expect(priority).toContainText('P0 紧急');
    const resizePriority = page.getByRole('separator', { name: '调整优先级列宽' });
    await resizePriority.press('ArrowLeft');
    await resizePriority.press('ArrowLeft');
    await page.getByRole('columnheader', { name: /优先级/ }).hover();
    await expect(priority.locator('svg.lucide-chevron-down')).toHaveCSS('display', 'none');
    const priorityBadge = priority.locator('[data-priority="P0"]');
    await expect
      .poll(async () => {
        const [badge, content] = await Promise.all([
          priorityBadge.boundingBox(),
          priority.locator('span').first().boundingBox(),
        ]);
        return badge && content
          ? Math.round(badge.x + badge.width - content.x - content.width)
          : Infinity;
      })
      .toBeLessThanOrEqual(0);
    await status.click();
    await page.getByRole('menuitem', { name: '进行中', exact: true }).click();
    await expect(status).toContainText('进行中');
    await expect(status).toBeEnabled();
    expect(f.writes.map((write) => write.version)).toEqual([0, 1]);
    expect(f.requests.filter((request) => request === `GET ${apiPath}/${fixtureTaskId}`)).toEqual(
      [],
    );
    await expect(page).not.toHaveURL(/taskId=/);
    await expect(page.locator('body')).toHaveJSProperty('scrollWidth', viewport.width);
    await expect(page.getByRole('table').locator('tbody tr:not([aria-hidden])').first()).toHaveCSS(
      'height',
      '44px',
    );
    const table = page.getByRole('table', { name: '任务列表' });
    await expect(table.locator('thead th').nth(1)).toHaveCSS('border-right-width', '1px');
    await expect(table.locator('tbody tr:not([aria-hidden]) td').nth(1)).toHaveCSS(
      'border-right-width',
      '1px',
    );
    const leftHeader = table.locator('thead th').first();
    const rightHeader = table.locator('thead th').last();
    const leftCell = table.locator('tbody tr:not([aria-hidden]) td').first();
    const rightCell = table.locator('tbody tr:not([aria-hidden]) td').last();
    // A fixed edge uses one 1px divider, without an adjacent regular cell border.
    for (const cell of [leftHeader, leftCell]) {
      await expect(cell).toHaveCSS('border-right-width', '0px');
      await expect(cell).toHaveCSS('box-shadow', /1px 0px 0px 0px$/);
    }
    for (const cell of [rightHeader, rightCell]) {
      await expect(cell).toHaveCSS('box-shadow', /-1px 0px 0px 0px$/);
    }
    const left = await leftHeader.boundingBox();
    const right = await rightHeader.boundingBox();
    const region = page.getByRole('region', { name: '任务列表滚动区域' });
    await region.evaluate((element: { scrollLeft: number }) => {
      element.scrollLeft = 200;
    });
    await expect.poll(async () => (await leftHeader.boundingBox())?.x).toBeCloseTo(left?.x ?? 0, 0);
    await expect
      .poll(async () => (await rightHeader.boundingBox())?.x)
      .toBeCloseTo(right?.x ?? 0, 0);
    await expect.poll(async () => (await leftCell.boundingBox())?.x).toBeCloseTo(left?.x ?? 0, 0);
    await expect.poll(async () => (await rightCell.boundingBox())?.x).toBeCloseTo(right?.x ?? 0, 0);
    await expect(rightHeader).toHaveCSS('position', 'sticky');
    await expect(rightCell).toHaveCSS('right', '0px');
    await region.evaluate((element: { scrollLeft: number }) => {
      element.scrollLeft = 0;
    });
    await page.screenshot({
      path: testInfo.outputPath(`tasks-compact-${viewport.width}.png`),
      fullPage: true,
    });
    expect(errors).toEqual([]);
  });
}

for (const field of ['status', 'priority'] as const) {
  test(`removes a row from combined filters after ${field} change before refetch completes`, async ({
    page,
  }) => {
    const f = await fixture(page, true);
    try {
      await openList(page, '?status=todo&priority=P1');
      await page
        .getByRole('button', {
          name: `修改任务 FLOW-T-1 的${field === 'status' ? '状态' : '优先级'}`,
        })
        .click();
      await page
        .getByRole('menuitem', {
          name: field === 'status' ? '进行中' : /P0/,
          exact: field === 'status',
        })
        .click();
      await expect(page.getByText('当前筛选下没有任务', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: '打开任务 实现登录表单校验' })).toHaveCount(0);
      expect(f.writes).toHaveLength(1);
      await expect(page).toHaveURL(/status=todo&priority=P1/);
    } finally {
      f.releaseRead();
    }
  });
}

test('blocked reason, cancellation, and terminal reopening stay explicit', async ({ page }) => {
  const f = await fixture(page);
  await openList(page);
  const status = page.getByRole('button', { name: '修改任务 FLOW-T-1 的状态' });
  await status.click();
  await page.getByRole('menuitem', { name: '阻塞', exact: true }).click();
  expect(f.writes).toHaveLength(0);
  await page.getByRole('textbox', { name: '阻塞原因', exact: true }).fill('等待接口联调');
  await page.getByRole('button', { name: '确认阻塞' }).click();
  await expect(status).toContainText('阻塞');
  await status.click();
  await page.getByRole('menuitem', { name: '已取消', exact: true }).click();
  expect(f.writes).toHaveLength(1);
  await page.getByRole('button', { name: '确认取消' }).click();
  await expect(status).toContainText('已取消');
  await status.click();
  await expect(page.getByRole('menuitem')).toHaveCount(1);
  await page.getByRole('menuitem', { name: '重开为待办' }).click();
  expect(f.writes).toHaveLength(2);
  await page.getByRole('button', { name: '确认重开', exact: true }).click();
  await expect(status).toContainText('待办');
  expect(f.writes.map((write) => write.version)).toEqual([0, 1, 2]);
});

test('task list keeps column sizing and browser preferences with column settings hidden', async ({
  page,
}) => {
  await fixture(page);
  await openList(page);
  const handle = page.getByRole('separator', { name: '调整编码列宽' });
  await handle.focus();
  await page.keyboard.press('ArrowRight');
  await expect(handle).toHaveAttribute('aria-valuenow', '144');
  await expect(page.getByRole('button', { name: '显示列', exact: true })).toHaveCount(0);
  await expect(page.getByRole('columnheader', { name: /所属迭代/ })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: /截止日期/ })).toHaveCSS(
    'position',
    'sticky',
  );
  await expect(page.getByRole('columnheader', { name: /截止日期/ })).toHaveCSS('right', '0px');
  await page.reload();
  await expect(page.getByRole('table', { name: '任务列表' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: /所属迭代/ })).toBeVisible();
  await expect(page.getByRole('separator', { name: '调整编码列宽' })).toHaveAttribute(
    'aria-valuenow',
    '144',
  );
  await page.getByRole('separator', { name: '调整编码列宽' }).focus();
  await page.keyboard.press('Home');
  await expect(page.getByRole('columnheader', { name: /所属迭代/ })).toBeVisible();
});
