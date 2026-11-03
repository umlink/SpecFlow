import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mockApi, tenantA, fixtureTaskId } from './support/api-fixture.js';

const fixtureProjectId = '00000000-0000-4000-8000-000000000010';
const userId = '00000000-0000-4000-8000-000000000003';
const entryId = '00000000-0000-4000-8000-000000000091';
const envelope = (data: unknown) => ({
  code: 0,
  data,
  message: 'OK',
  success: true,
  requestId: 'my-time-redesign',
});

async function setup(page: Page, empty = false) {
  await mockApi(page);
  let created = false;
  await page.route('**/api/tenants/*/my-time**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/policy'))
      return route.fulfill({
        json: envelope({
          today: '2026-10-30',
          timezone: 'Asia/Shanghai',
          stepHours: '0.50',
          dailyMaxHours: '24.00',
          editWindowDays: 7,
          canManage: false,
          projectArchived: false,
        }),
      });
    const start = url.searchParams.get('startDate') ?? '2026-10-26',
      end = url.searchParams.get('endDate') ?? '2026-11-01';
    const active = start === '2026-10-26' && !empty;
    const hours = created ? '13.50' : '12.00';
    return route.fulfill({
      json: envelope({
        dateRange: { startDate: start, endDate: end },
        timezone: 'Asia/Shanghai',
        rows: active
          ? [
              {
                projectId: fixtureProjectId,
                projectName: '研发协作平台',
                projectArchived: false,
                taskId: fixtureTaskId,
                taskTitle: '实现 CSV 解析与编码识别',
                taskCode: 'FLOW-T-19',
                hoursByDate: { '2026-10-29': '8.00', '2026-10-30': created ? '5.50' : '4.00' },
                totalHours: hours,
              },
              {
                projectId: fixtureProjectId,
                projectName: '研发协作平台',
                projectArchived: false,
                taskId: null,
                taskTitle: null,
                taskCode: null,
                hoursByDate: { '2026-10-28': '1.00' },
                totalHours: '1.00',
              },
            ]
          : [],
        totalRows: active ? 2 : 0,
        offset: 0,
        limit: 20,
        dailyTotals: active
          ? { '2026-10-28': '1.00', '2026-10-29': '8.00', '2026-10-30': created ? '5.50' : '4.00' }
          : {},
        totalHours: active ? (created ? '14.50' : '13.00') : '0.00',
      }),
    });
  });
  await page.route('**/api/tenants/*/projects/*/time-entries**', async (route) => {
    if (route.request().method() === 'POST') {
      const body: unknown = route.request().postDataJSON();
      expect(body).toMatchObject({ workDate: '2026-10-30', hours: '1.50', note: '核对导入异常' });
      created = true;
      return route.fulfill({
        status: 201,
        json: envelope({
          id: entryId,
          projectId: fixtureProjectId,
          taskId: null,
          user: { id: userId, displayName: '林沐' },
          workDate: '2026-10-30',
          hours: '1.50',
          note: '核对导入异常',
          version: 0,
        }),
      });
    }
    const url = new URL(route.request().url());
    expect(url.searchParams.get('userId')).toBe(userId);
    return route.fulfill({
      json: envelope({
        items: [
          {
            id: entryId,
            projectId: fixtureProjectId,
            taskId: fixtureTaskId,
            user: { id: userId, displayName: '林沐' },
            workDate: '2026-10-29',
            hours: '8.00',
            note: '跨编码场景联调',
            version: 0,
          },
        ],
        total: 1,
        pageInfo: { nextCursor: null, hasMore: false },
      }),
    });
  });
  await page.goto('/login');
  await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
  await page.getByLabel('密码', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.getByRole('button', { name: /星河研发团队/ }).click();
  await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();
  await page.goto(`/organizations/${tenantA}/my-time`);
  await expect(page.getByRole('heading', { name: '我的工时', exact: true })).toBeVisible();
  return () => created;
}

test('weekly activity and grouped work stay readable at three desktop widths', async ({
  page,
}, testInfo) => {
  await setup(page);
  await expect(page.getByRole('heading', { name: '研发协作平台', exact: true })).toHaveCount(1);
  await expect(page.getByRole('heading', { name: '工作记录' })).toBeVisible();
  for (const width of [1440, 1280, 1024]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await page.evaluate<boolean>('document.documentElement.scrollWidth <= innerWidth')).toBe(
      true,
    );
    await page.screenshot({ path: testInfo.outputPath(`my-time-${width}.png`), fullPage: true });
  }
  await page.getByRole('button', { name: /实现 CSV 解析与编码识别 2026-10-29/ }).click();
  await expect(page.getByText('跨编码场景联调')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '周表', exact: true }).click();
  for (const width of [1440, 1280, 1024]) {
    await page.setViewportSize({ width, height: 1000 });
    const table = page.getByRole('table', { name: '每周工时表格', exact: true });
    await expect(table).toBeVisible();
    await expect(table.locator('tfoot').getByText('跨项目合计')).toBeVisible();
    await expect(table.locator('tbody').getByText('跨项目合计')).toHaveCount(0);
    expect(await page.evaluate('document.documentElement.scrollWidth <= innerWidth')).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`my-time-table-${width}.png`),
      animations: 'disabled',
    });
  }
  await expect(
    page.getByRole('button', { name: /实现 CSV 解析与编码识别 2026-10-31/ }),
  ).toBeDisabled();
  await page.getByRole('button', { name: '上一周', exact: true }).click();
  await expect(page.getByText('这一周还没有工时记录')).toBeVisible();
  await page.getByRole('button', { name: '回到本周', exact: true }).click();
  await expect(page.getByRole('button', { name: '回到本周', exact: true })).toBeDisabled();
});

test('primary recorder chooses a project and opens the existing protected entry form', async ({
  page,
}) => {
  const created = await setup(page);
  await page.getByRole('button', { name: '记录工时', exact: true }).click();
  const chooser = page.getByRole('dialog');
  await expect(chooser.getByRole('heading', { name: '这笔工时记在哪个项目？' })).toBeVisible();
  await chooser.getByRole('button', { name: '协作平台' }).click();
  await expect(page.getByRole('heading', { name: '记录实际投入' })).toBeVisible();
  await page.getByLabel('实际工时（小时）').fill('1.50');
  await page.getByLabel('投入说明').fill('核对导入异常');
  await page.getByRole('button', { name: '保存工时' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(created()).toBe(true);
});
