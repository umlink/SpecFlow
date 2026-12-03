import { expect, test, type Page } from '@playwright/test';
import { fixtureIterationId, mockApi, tenantA } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010';
const listPath = `/organizations/${tenantA}/projects/${projectId}/requirements`;
const storageKey = 'aiflow.table.requirements.v1';

async function openList(page: Page) {
  await page.goto('/login');
  await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
  await page.getByLabel('密码', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.getByRole('button', { name: /星河研发团队/ }).click();
  await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();
  await page.goto(listPath);
  await expect(page.getByRole('table', { name: '需求列表', exact: true })).toBeVisible();
}

test('always sends a query and keeps the button as wide as reset while loading', async ({
  page,
}) => {
  await mockApi(page);
  let response: Promise<void> | undefined;
  let releaseResponse = () => {};

  try {
    await openList(page);
    const requestedCodes: string[] = [];
    await page.route('**/api/tenants/*/projects/*/requirements?*', async (route) => {
      requestedCodes.push(new URL(route.request().url()).searchParams.get('code') ?? '');
      await response;
      await route.fallback();
    });
    const query = page.getByRole('button', { name: '查询', exact: true });
    const reset = page.getByRole('button', { name: '重置', exact: true });
    const width = (await reset.boundingBox())?.width;
    expect(width).toBeDefined();
    expect((await query.boundingBox())?.width).toBe(width);

    const input = page.getByRole('textbox', { name: '按业务编码查询' });
    const codes = ['', 'FLOW-R-1', 'FLOW-R-1', 'FLOW-R-2', 'FLOW-R-1'];
    for (const [index, code] of codes.entries()) {
      response = new Promise<void>((resolve) => {
        releaseResponse = resolve;
      });
      await input.fill(code);
      await query.click();
      await expect(query).toBeDisabled();
      await expect(query.locator('[data-slot="spinner"]')).toBeVisible();
      await expect.poll(() => requestedCodes).toEqual(codes.slice(0, index + 1));
      expect((await query.boundingBox())?.width).toBe(width);

      releaseResponse();
      await expect(query).toBeEnabled();
    }
  } finally {
    releaseResponse();
  }
});

test('reveals only the active cell actions without shifting its content', async ({ page }) => {
  await mockApi(page);
  await openList(page);

  const code = page.getByText('FLOW-R-1', { exact: true });
  const codeCell = page.getByRole('cell').filter({ has: code });
  const copy = codeCell.getByRole('button', { name: '复制 FLOW-R-1' });
  const status = page.getByRole('button', { name: '修改需求 FLOW-R-1 的状态' });
  const arrow = status.locator('svg.lucide-chevron-down');
  await expect(copy).toHaveCSS('opacity', '0');
  await expect(arrow).toHaveCSS('display', 'none');

  const before = await code.boundingBox();
  await codeCell.hover();
  await expect(copy).toHaveCSS('opacity', '1');
  await expect(arrow).toHaveCSS('display', 'none');
  expect(await code.boundingBox()).toEqual(before);
  const icon = await copy.boundingBox();
  const cell = await codeCell.boundingBox();
  expect(icon).not.toBeNull();
  expect(cell).not.toBeNull();
  if (!icon || !cell) throw new Error('Copy action and cell must be visible.');
  expect(cell.x + cell.width - icon.x - icon.width).toBeLessThan(16);

  await status.hover();
  await expect(copy).toHaveCSS('opacity', '0');
  await expect(arrow).toBeVisible();
  await codeCell.hover();
  await status.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(status).toBeFocused();
  await expect(arrow).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await expect(arrow).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
});

async function manyRequirements(page: Page, total = 1000) {
  await page.route('**/api/tenants/*/projects/*/requirements?*', async (route) => {
    const url = new URL(route.request().url());
    const offset = Number(url.searchParams.get('cursor') ?? '0');
    const filtered = url.searchParams.has('code');
    const count = filtered ? 1 : total;
    const length = Math.min(30, count - offset);
    const titles = [
      '统一登录与账号安全体验优化',
      '需求资料与验收标准管理',
      '项目工作台概览与风险提醒',
      '迭代排期与任务协作',
      '权限与成员访问边界核对',
    ];
    await route.fulfill({
      json: {
        code: 0,
        success: true,
        message: 'OK',
        requestId: 'table-browser-fixture',
        data: {
          items: Array.from({ length }, (_, index) => {
            const number = offset + index + 1;
            return {
              id: `00000000-0000-4000-8000-${String(1000 + number).padStart(12, '0')}`,
              code: `FLOW-R-${number}`,
              projectId,
              title: `${titles[(number - 1) % titles.length]} ${number}`,
              status: ['confirmed', 'in_progress', 'draft', 'done', 'cancelled'][(number - 1) % 5],
              priority: ['P1', 'P0', 'P2', 'P3'][(number - 1) % 4],
              assignee:
                number % 4 === 0
                  ? null
                  : {
                      id: '00000000-0000-4000-8000-000000000003',
                      displayName: ['林沐', '陈汐', '赵一'][(number - 1) % 3],
                    },
              iterationId: number % 3 === 0 ? null : fixtureIterationId,
              hasCloseSnapshot: false,
              version: 0,
              createdBy: { id: '00000000-0000-4000-8000-000000000003', displayName: '林沐' },
              createdAt: '2026-10-28T08:00:00Z',
              updatedAt: '2026-11-02T02:00:00Z',
            };
          }),
          total: count,
          pageInfo: {
            nextCursor: offset + length < count ? String(offset + length) : null,
            hasMore: offset + length < count,
          },
        },
      },
    });
  });
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 1024, height: 768 },
]) {
  test(`table scrollbars appear only while scrolling below the header ${viewport.width}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    await mockApi(page);
    await manyRequirements(page);
    await openList(page);
    // Widen a real column so both axes overflow even at the widest desktop size.
    const resize = page.getByRole('separator', { name: '调整标题列宽' });
    await resize.focus();
    for (let step = 0; step < 30; step++) await page.keyboard.press('ArrowRight');
    const region = page.getByRole('region', { name: '需求列表滚动区域' });
    // Native tracks must not reserve a permanent gutter, including beside the header.
    await expect(region).toHaveCSS('scrollbar-width', 'none');
    const vertical = page.locator(
      '[data-slot="data-table-scrollbar"][data-orientation="vertical"]',
    );
    const horizontal = page.locator(
      '[data-slot="data-table-scrollbar"][data-orientation="horizontal"]',
    );
    await region.hover();
    await expect(vertical).toHaveCSS('opacity', '0');
    await expect(horizontal).toHaveCSS('opacity', '0');
    const header = page.getByRole('columnheader', { name: /^编码/ });
    const before = await header.boundingBox();
    if (!before) throw new Error('Table header is not visible');
    const track = await vertical.boundingBox();
    if (!track) throw new Error('Vertical scrollbar track is missing');
    expect(track.y).toBeGreaterThanOrEqual(before.y + before.height);
    await page.mouse.wheel(180, 180);
    await expect(vertical).toHaveCSS('opacity', '1');
    await expect(horizontal).toHaveCSS('opacity', '1');
    await expect
      .poll(() => region.evaluate((element: { scrollTop: number }) => element.scrollTop))
      .toBeGreaterThan(0);
    await expect
      .poll(() => region.evaluate((element: { scrollLeft: number }) => element.scrollLeft))
      .toBeGreaterThan(0);
    expect((await header.boundingBox())?.y).toBeCloseTo(before.y, 0);
    expect((await header.boundingBox())?.x).toBeCloseTo(before.x, 0);
    const thumb = await vertical.locator('> div').boundingBox();
    if (!thumb) throw new Error('Vertical scrollbar thumb is missing');
    const beforeDrag = await region.evaluate((element: { scrollTop: number }) => element.scrollTop);
    await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2);
    await page.mouse.down();
    await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2 + 20, { steps: 3 });
    await expect
      .poll(() => region.evaluate((element: { scrollTop: number }) => element.scrollTop))
      .toBeGreaterThan(beforeDrag);
    await page.screenshot({
      path: testInfo.outputPath(`scrolling-${viewport.width}.png`),
    });
    await page.mouse.up();
    // Staying hovered after scrolling stops must not keep either track visible.
    await expect(vertical).toHaveCSS('opacity', '0');
    await expect(horizontal).toHaveCSS('opacity', '0');
    await region.focus();
    const scrollTop = await region.evaluate((element: { scrollTop: number }) => element.scrollTop);
    await page.keyboard.press('ArrowDown');
    await expect
      .poll(() => region.evaluate((element: { scrollTop: number }) => element.scrollTop))
      .toBeGreaterThan(scrollTop);
    await expect(vertical).toHaveCSS('opacity', '0');
    await page.screenshot({
      path: testInfo.outputPath(`idle-${viewport.width}.png`),
    });
  });

  test(`requirement table layout and sticky columns ${viewport.width}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    await mockApi(page);
    await manyRequirements(page);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await openList(page);
    const region = page.getByRole('region', { name: '需求列表滚动区域' });
    await expect(page.getByText(/共 1000 条需求/)).toBeVisible();
    await expect(page.locator('body')).toHaveJSProperty('scrollWidth', viewport.width);
    const codeHeader = page.getByRole('columnheader', { name: /^编码/ });
    const before = await codeHeader.boundingBox();
    await region.evaluate((element: { scrollLeft: number; scrollTop: number }) => {
      element.scrollLeft = 250;
      element.scrollTop = 160;
    });
    await expect
      .poll(async () => (await codeHeader.boundingBox())?.x)
      .toBeCloseTo(before?.x ?? 0, 0);
    await expect
      .poll(async () => (await codeHeader.boundingBox())?.y)
      .toBeCloseTo(before?.y ?? 0, 0);
    await expect
      .poll(() => page.getByRole('table').locator('tbody tr:not([aria-hidden])').count())
      .toBeLessThanOrEqual(30);
    const rowHeight = await page
      .getByRole('table')
      .locator('tbody tr:not([aria-hidden])')
      .first()
      .evaluate(
        (element: { getBoundingClientRect: () => { height: number } }) =>
          element.getBoundingClientRect().height,
      );
    expect(rowHeight).toBe(44);
    await region.evaluate((element: { scrollLeft: number; scrollTop: number }) => {
      element.scrollLeft = 0;
      element.scrollTop = 0;
    });
    await page.screenshot({
      path: testInfo.outputPath(`requirements-${viewport.width}.png`),
      fullPage: true,
    });
    expect(errors).toEqual([]);
  });
}

test('table scrollbars are absent when neither axis overflows', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await manyRequirements(page, 1);
  await openList(page);
  await expect(page.getByText(/共 1 条需求/)).toBeVisible();
  await expect(page.locator('[data-slot="data-table-scrollbar"]')).toHaveCount(0);
});

test('column resize persists while column settings are hidden by default', async ({ page }) => {
  await mockApi(page);
  await manyRequirements(page);
  await openList(page);
  const handle = page.getByRole('separator', { name: '调整编码列宽' });
  await handle.focus();
  await page.keyboard.press('ArrowRight');
  await expect(handle).toHaveAttribute('aria-valuenow', '144');
  const box = await handle.boundingBox();
  if (!box) throw new Error('Column resize handle not visible');
  await page.mouse.move(box.x + box.width / 2, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + 20, { steps: 4 });
  await page.mouse.up();
  await expect(handle).toHaveAttribute('aria-valuenow', '184');
  await expect(page.getByRole('button', { name: '显示列' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('separator', { name: '调整编码列宽' })).toHaveAttribute(
    'aria-valuenow',
    '184',
  );
  await page.getByRole('separator', { name: '调整编码列宽' }).focus();
  await page.keyboard.press('Home');
  await expect(page.getByRole('columnheader', { name: /所属迭代/ })).toBeVisible();
  await expect(page.getByRole('separator', { name: '调整编码列宽' })).toHaveAttribute(
    'aria-valuenow',
    '128',
  );
  expect(
    await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key) ?? '{}') as unknown,
      storageKey,
    ),
  ).toMatchObject({ columnVisibility: {} });
});

test('cursor loading remains virtualized and filtering resets scroll', async ({ page }) => {
  await mockApi(page);
  await manyRequirements(page, 10_000);
  await openList(page);
  const region = page.getByRole('region', { name: '需求列表滚动区域' });
  await page.getByRole('button', { name: '加载更多', exact: true }).click();
  await expect(page.getByText(/已加载 60 条/)).toBeVisible();
  await expect
    .poll(() => page.getByRole('table').locator('tbody tr:not([aria-hidden])').count())
    .toBeLessThan(40);
  await region.evaluate((element: { scrollLeft: number; scrollTop: number }) => {
    element.scrollTop = 300;
    element.scrollLeft = 200;
  });
  await page.getByLabel('按业务编码查询').fill('FLOW-R-1');
  await page.getByRole('button', { name: '查询', exact: true }).click();
  await expect(page.getByText(/共 1 条需求/)).toBeVisible();
  await expect(region).toHaveJSProperty('scrollTop', 0);
  await expect(region).toHaveJSProperty('scrollLeft', 0);
  await expect(page).toHaveURL(/code=FLOW-R-1/);
});
