import { z } from 'zod';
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

async function setup(page: Page, empty = false, today = '2026-10-30') {
  await mockApi(page);
  let created = false;
  await page.route('**/api/tenants/*/my-time**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/calendar')) {
      const startDate = url.searchParams.get('startDate') ?? today;
      const endDate = url.searchParams.get('endDate') ?? today;
      const days = [];
      for (let date = startDate; date <= endDate;) {
        const value = new Date(date + 'T00:00:00Z');
        const weekday = value.getUTCDay() || 7;
        days.push({
          date,
          festivals: date === '2026-10-01' ? [{ id: 'national_day', name: '国庆节' }] : [],
          lunarDateText: date === '2026-10-01' ? '八月廿一' : '八月廿二',
          festivalStatus: 'calculated',
          isWorkday: weekday <= 5,
          scheduleSource: 'tenant_workdays',
        });
        value.setUTCDate(value.getUTCDate() + 1);
        date = value.toISOString().slice(0, 10);
      }
      return route.fulfill({
        json: envelope({
          dateRange: { startDate, endDate },
          calendarCode: 'CN',
          timezone: 'Asia/Shanghai',
          days,
        }),
      });
    }
    if (url.pathname.endsWith('/policy'))
      return route.fulfill({
        json: envelope({
          today,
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
  await expect(page.getByRole('button', { name: /星河研发团队/ })).toBeVisible();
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

test('month calendar records a chosen date and opens its individual entries', async ({ page }) => {
  await setup(page);
  const date = '2026-10-30';
  const entries: {
    id: string;
    projectName: string;
    taskTitle: null;
    note: string;
    hours: string;
  }[] = [];
  await page.route('**/my-time/summary?**', (route) => {
    const total = entries.reduce((sum, row) => sum + Number(row.hours), 0).toFixed(2);
    return route.fulfill({
      json: envelope({
        dateRange: { startDate: '2026-10-01', endDate: '2026-10-31' },
        timezone: 'Asia/Shanghai',
        dailyTotals: {
          [date]: total,
          '2026-10-29': '7.99',
          '2026-10-24': '0.00',
          '2026-10-25': '0.00',
          '2026-10-28': '0.00',
          '2026-10-31': '0.00',
        },
        totalHours: (Number(total) + 7.99).toFixed(2),
      }),
    });
  });
  await page.route('**/my-time/entries?**', (route) => {
    expect(new URL(route.request().url()).searchParams.get('date')).toBe(date);
    return route.fulfill({ json: envelope({ items: entries, nextCursor: null }) });
  });
  await page.route('**/projects/*/time-entries', (route) => {
    const { workDate, hours, note } = z
      .object({ workDate: z.iso.date(), hours: z.string(), note: z.string() })
      .parse(route.request().postDataJSON());
    expect(workDate).toBe(date);
    const id = entries.length ? userId : entryId;
    entries.push({ id, projectName: '协作平台', taskTitle: null, hours, note });
    return route.fulfill({
      json: envelope({
        id,
        projectId: fixtureProjectId,
        taskId: null,
        user: { id: userId, displayName: '林沐' },
        workDate,
        hours,
        note,
        version: 0,
      }),
    });
  });
  await page.getByRole('tab', { name: '月视图', exact: true }).click();
  const table = page.getByRole('table', { name: '月工时日历' });
  const cell = table.locator('[aria-current="date"]');
  const warning = table.getByRole('button', { name: '2026-10-28 未记录工时' });
  await warning.hover();
  await expect(page.getByRole('tooltip')).toHaveText('2026-10-28 未记录工时');
  for (const quietDate of ['2026-10-24', '2026-10-25', '2026-10-31']) {
    await expect(table.getByRole('button', { name: quietDate + ' 未记录工时' })).toHaveCount(0);
  }
  await expect(cell.getByText('未记录')).toBeVisible();
  await expect(table.getByRole('button', { name: '2026-10-29 7.99 小时明细' })).toHaveClass(
    /text-amber/,
  );
  const past = table.getByRole('button', { name: '添加 2026-10-29 工时' });
  await table.getByRole('button', { name: '2026-10-29 7.99 小时明细' }).hover();
  await past.click();
  await page.getByRole('dialog').getByRole('button', { name: '协作平台' }).click();
  await expect(page.getByRole('button', { name: '工作日期' })).toHaveText('2026-10-29');
  await page.getByRole('button', { name: '取消', exact: true }).click();
  for (const [hours, note] of [
    ['3', '开发'],
    ['5', '联调'],
  ] as const) {
    await cell.hover();
    await cell.getByRole('button', { name: '添加 ' + date + ' 工时' }).click();
    await page.getByRole('dialog').getByRole('button', { name: '协作平台' }).click();
    await page.getByLabel('实际工时（小时）').fill(hours);
    await page.getByLabel('投入说明').fill(note);
    await page.getByRole('button', { name: '保存工时' }).click();
    await expect(cell.getByText('未记录')).toHaveCount(0);
    const value = hours === '3' ? '3' : '8';
    await expect(cell.getByRole('button', { name: date + ' ' + value + ' 小时明细' })).toHaveClass(
      hours === '3' ? /text-amber/ : /text-emerald/,
    );
  }
  await cell.getByRole('button', { name: date + ' 8 小时明细' }).click();
  const dialog = page.getByRole('dialog', { name: date + ' 工时明细' });
  await expect(dialog.getByText('开发', { exact: true })).toBeVisible();
  await expect(dialog.getByText('联调', { exact: true })).toBeVisible();
});

test('picks calendar weeks and months across years', async ({ page }) => {
  await setup(page);
  await page.getByRole('button', { name: /^选择周，/ }).click();
  const week = page.getByRole('dialog', { name: '选择周' });
  await week.locator('button[data-day]').filter({ hasText: /^14$/ }).click();
  await expect(page).toHaveURL(/week=2026-10-12/);
  await page.getByRole('tab', { name: '月视图' }).click();
  const trigger = page.getByRole('button', { name: /^选择月份，/ });
  await trigger.click();
  const month = page.getByRole('dialog', { name: '选择月份' });
  await expect(month.getByRole('button', { name: '11 月', exact: true })).toBeDisabled();
  await month.getByRole('button', { name: '上一年' }).click();
  await month.getByRole('button', { name: '12 月', exact: true }).click();
  await expect(page).toHaveURL(/month=2025-12/);
  await trigger.click();
  await month.getByRole('button', { name: '下一年' }).click();
  await page.keyboard.press('Escape');
  await expect(trigger).toHaveText(/2025 年 12 月/);
});

test('uses adjacent dates for entries without counting them in the selected month', async ({
  page,
}) => {
  await setup(page, false, '2026-10-02');
  const boundary = '2026-09-30';
  let saved = false;
  await page.route('**/my-time/summary?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const startDate = params.get('startDate') ?? '',
      endDate = params.get('endDate') ?? '';
    const totals: Record<string, string> = {
      '2026-09-28': '0.00',
      '2026-09-29': '0.00',
      [boundary]: saved ? '4.00' : '2.00',
      '2026-10-01': '8.00',
    };
    const dailyTotals = Object.fromEntries(
      Object.entries(totals).filter(([date]) => startDate <= date && date <= endDate),
    );
    const totalHours = Object.values(dailyTotals)
      .reduce((sum, hours) => sum + Number(hours), 0)
      .toFixed(2);
    return route.fulfill({
      json: envelope({
        dateRange: { startDate, endDate },
        timezone: 'Asia/Shanghai',
        dailyTotals,
        totalHours,
      }),
    });
  });
  await page.route('**/my-time/entries?**', (route) => {
    expect(new URL(route.request().url()).searchParams.get('date')).toBe(boundary);
    return route.fulfill({
      json: envelope({
        items: [
          {
            id: entryId,
            projectName: '协作平台',
            taskTitle: null,
            hours: '2.00',
            note: '月末复盘',
          },
        ],
        nextCursor: null,
      }),
    });
  });
  await page.route('**/projects/*/time-entries', (route) => {
    const body = z
      .object({ workDate: z.iso.date(), hours: z.string() })
      .parse(route.request().postDataJSON());
    expect(body).toMatchObject({ workDate: boundary, hours: '2' });
    saved = true;
    return route.fulfill({
      json: envelope({
        ...body,
        id: entryId,
        projectId: fixtureProjectId,
        taskId: null,
        note: null,
        user: { id: userId, displayName: '林沐' },
        version: 0,
      }),
    });
  });
  await page.getByRole('tab', { name: '月视图' }).click();
  const calendar = page.getByRole('table', { name: '月工时日历' });

  const festival = calendar.getByRole('button', { name: '2026-10-01 国庆节 八月廿一' });
  await expect(festival).toHaveClass(/text-destructive/);
  await festival.hover();
  await expect(page.getByRole('tooltip')).toHaveText('国庆节 · 八月廿一');
  const festivalCell = calendar.locator('td:has(time[datetime="2026-10-01"])');
  await expect(festivalCell.locator('time')).toHaveClass(/text-destructive/);
  await expect(festivalCell.getByRole('button', { name: '2026-10-01 8 小时明细' })).toHaveClass(
    /text-emerald/,
  );
  await festivalCell.getByRole('button', { name: '添加 2026-10-01 工时' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '协作平台' }).click();
  await expect(page.getByRole('button', { name: '工作日期' })).toHaveText('2026-10-01');
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await expect(calendar.getByRole('button', { name: '添加 2026-11-01 工时' })).toBeDisabled();
  await expect(calendar.getByRole('button', { name: '2026-09-29 未记录工时' })).toBeVisible();
  const cell = calendar.getByRole('cell', { name: boundary, exact: true });
  await cell.getByRole('button', { name: boundary + ' 2 小时明细' }).click();
  await expect(page.getByRole('dialog').getByText('月末复盘')).toBeVisible();
  await page.keyboard.press('Escape');
  await cell.hover();
  await cell.getByRole('button', { name: '添加 ' + boundary + ' 工时' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '协作平台' }).click();
  await expect(page.getByRole('button', { name: '工作日期' })).toHaveText(boundary);
  await page.getByLabel('实际工时（小时）').fill('2');
  await page.getByRole('button', { name: '保存工时' }).click();
  await expect(cell.getByRole('button', { name: boundary + ' 4 小时明细' })).toBeVisible();
  await expect(page.getByText(/月总工时 8 小时.*已记录 1 天/)).toBeVisible();
  await page.getByRole('button', { name: '上个月', exact: true }).click();
  await expect(
    calendar
      .getByRole('cell', { name: '2026-10-01', exact: true })
      .getByRole('button', { name: '2026-10-01 8 小时明细' }),
  ).toBeVisible();
  await expect(festivalCell.locator('time')).toHaveClass(/font-normal/);
  await expect(festivalCell.locator('time')).toHaveClass(/text-destructive\/85/);
  await expect(page.getByText(/月总工时 4 小时.*已记录 1 天/)).toBeVisible();
});
