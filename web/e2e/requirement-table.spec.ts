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
  test(`requirement table layout and sticky columns ${viewport.width}`, async ({ page }) => {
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
      path: `../.project-flow/evidence/requirement-table-browser/requirements-${viewport.width}.png`,
      fullPage: true,
    });
    expect(errors).toEqual([]);
  });
}

test('column resize, visibility, browser persistence, and reset', async ({ page }) => {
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
  await page.getByRole('button', { name: '显示列' }).click();
  await page.getByRole('menuitemcheckbox', { name: '所属迭代', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: /所属迭代/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.getByRole('separator', { name: '调整编码列宽' })).toHaveAttribute(
    'aria-valuenow',
    '184',
  );
  await expect(page.getByRole('columnheader', { name: /所属迭代/ })).toHaveCount(0);
  await page.getByRole('button', { name: '显示列' }).click();
  await expect(page.getByRole('menuitemcheckbox', { name: '编码', exact: true })).toBeDisabled();
  await page.getByRole('menuitem', { name: '恢复默认列设置' }).click();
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
  ).toEqual({ columnSizing: {}, columnVisibility: {} });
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
