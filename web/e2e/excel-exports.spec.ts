import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { mockApi, tenantA } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010';
const labelId = '01900000-0000-7000-8000-000000000099';
const assigneeId = '00000000-0000-4000-8000-000000000003';
const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const envelope = (data: unknown) => ({
  code: 0,
  data,
  message: 'OK',
  success: true,
  requestId: 'excel-test',
});
for (const width of [1440, 1280, 1024]) {
  test(`downloads Excel from all three pages at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page);
    const bytes = await readFile(new URL('./fixtures/export.xlsx', import.meta.url));
    const requests: URL[] = [];
    await page.route('**/api/**/exports/*.xlsx*', (route) => {
      requests.push(new URL(route.request().url()));
      return route.fulfill({ contentType: mime, body: bytes });
    });
    await page.route('**/api/tenants/*/my-time/policy*', (route) =>
      route.fulfill({
        json: envelope({
          today: '2026-10-30',
          timezone: 'Asia/Shanghai',
          stepHours: '0.50',
          dailyMaxHours: '24.00',
          editWindowDays: 7,
          canManage: true,
          projectArchived: false,
        }),
      }),
    );
    const cumulative = {
      taskCount: 0,
      estimateHours: '0.00',
      actualHours: '0.00',
      deviationHours: '0.00',
      deviationApplicable: false,
    };
    await page.route('**/api/**/time-summary*', (route) =>
      route.fulfill({
        json: envelope({
          dateRange: { startDate: '2026-10-24', endDate: '2026-10-30' },
          timezone: 'Asia/Shanghai',
          statsAsOf: '2026-10-30T00:00:00Z',
          interval: {
            totalHours: '0.00',
            taskHours: '0.00',
            nonTaskHours: '0.00',
            cancelledTaskHours: '0.00',
            byTask: [],
            groupCount: 0,
          },
          cumulative: {
            label: '整个任务累计',
            selectionBasis: 'project_tasks',
            active: cumulative,
            cancelled: cumulative,
            unestimated: cumulative,
          },
          reference: {
            memberCount: 1,
            workdayCount: 5,
            standardDailyHours: '8.00',
            capacityHours: '40.00',
            ratio: '0.00',
            basis: 'uniform_work_schedule',
          },
          offset: 0,
          limit: 20,
        }),
      }),
    );
    await page.route('**/api/**/time-entries?*', (route) =>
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
    for (const [path, name, filename] of [
      [
        `tasks?view=board&status=todo&priority=P1&assignee=unassigned&iteration=unplanned&code=FLOW-T-1&labelId=${labelId}`,
        '导出任务 Excel',
        'tasks.xlsx',
      ],
      [
        `requirements?status=confirmed&priority=P2&assignee=${assigneeId}&iteration=unplanned&code=FLOW-R-1&labelId=${labelId}`,
        '导出需求 Excel',
        'requirements.xlsx',
      ],
      ['time?startDate=2026-10-24&endDate=2026-10-30', '导出工时 Excel', 'time-entries.xlsx'],
    ] as const) {
      await page.goto(`/organizations/${tenantA}/projects/${projectId}/${path}`);
      const button = page.getByRole('button', { name, exact: true });
      await expect(button).toBeVisible();
      await page.waitForLoadState('networkidle');
      const downloadPromise = page.waitForEvent('download');
      await button.click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toBe(filename);
      expect(await download.failure()).toBeNull();
      const file = await download.path();
      if (!file) throw new Error('Missing downloaded workbook');
      expect(await readFile(file)).toEqual(bytes);
      await page.screenshot({
        path: test.info().outputPath(`${filename}-${width}.png`),
        fullPage: true,
      });
    }
    expect(requests.map((url) => url.pathname.split('/').at(-1))).toEqual([
      'tasks.xlsx',
      'requirements.xlsx',
      'time-entries.xlsx',
    ]);
    expect(Object.fromEntries(requests[0]?.searchParams ?? [])).toEqual({
      status: 'todo',
      priority: 'P1',
      unassigned: 'true',
      unplanned: 'true',
      code: 'FLOW-T-1',
      labelId,
    });
    expect(Object.fromEntries(requests[1]?.searchParams ?? [])).toEqual({
      status: 'confirmed',
      priority: 'P2',
      assigneeId,
      unplanned: 'true',
      code: 'FLOW-R-1',
      labelId,
    });
    expect(requests[2]?.searchParams.get('startDate')).toBe('2026-10-24');
    expect(requests[2]?.searchParams.get('endDate')).toBe('2026-10-30');
  });
}
