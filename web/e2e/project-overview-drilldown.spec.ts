import { expect, test } from '@playwright/test';
import { mockApi, tenantA } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010';
const memberId = '00000000-0000-4000-8000-000000000003';
const base = `/organizations/${tenantA}/projects/${projectId}`;
const apiBase = `/api/tenants/${tenantA}/projects/${projectId}`;
const envelope = (data: unknown) => ({
  code: 0,
  data,
  message: 'OK',
  success: true,
  requestId: 'overview-drilldown',
});

for (const width of [1440, 1280, 1024]) {
  test(`overview drilldown preserves scope, filters and back navigation at ${width}px (Mock API)`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page, { authenticated: true });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const requests: URL[] = [];
    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      requests.push(url);
      if (url.pathname.endsWith('/my-time/policy'))
        return route.fulfill({
          json: envelope({
            today: '2026-10-29',
            timezone: 'Asia/Shanghai',
            stepHours: '0.50',
            dailyMaxHours: '24.00',
            editWindowDays: 7,
            canManage: false,
            projectArchived: false,
          }),
        });
      if (url.pathname === `${apiBase}/risks`)
        return route.fulfill({
          json: envelope({
            projectId,
            dataAsOf: '2026-10-29T02:00:00Z',
            timezone: 'Asia/Shanghai',
            thresholds: {
              overloadTaskCount: 10,
              overloadHours: '40.00',
              dueSoonDays: 7,
              completionThreshold: '0.80',
              overtimeMultiplier: '1.20',
            },
            items: [],
            total: 0,
            counts: {
              overdue: 0,
              blocked: 0,
              overload: 0,
              requirement_without_tasks: 0,
              project_due: 0,
              overtime: 0,
            },
            pageInfo: { hasMore: false, nextCursor: null },
          }),
        });
      if (url.pathname === `${apiBase}/time-summary`) {
        const cumulative = {
          taskCount: 0,
          estimateHours: '0.00',
          actualHours: '0.00',
          deviationHours: '0.00',
          deviationApplicable: false,
        };
        return route.fulfill({
          json: envelope({
            dateRange: {
              startDate: url.searchParams.get('startDate'),
              endDate: url.searchParams.get('endDate'),
            },
            timezone: 'Asia/Shanghai',
            statsAsOf: '2026-10-29T02:00:00Z',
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
              workdayCount: 4,
              standardDailyHours: '8.00',
              capacityHours: '32.00',
              ratio: '0.00',
              basis: 'uniform_work_schedule',
            },
            offset: 0,
            limit: 20,
          }),
        });
      }
      if (url.pathname === `${apiBase}/time-entries`)
        return route.fulfill({
          json: envelope({ items: [], total: 0, pageInfo: { hasMore: false, nextCursor: null } }),
        });
      return route.fallback();
    });
    const origin = `${base}?source=overview`;
    await page.goto(origin);
    await expect(page.getByRole('region', { name: '项目统计' })).toBeVisible();
    expect(await page.evaluate<boolean>('document.documentElement.scrollWidth <= innerWidth')).toBe(
      true,
    );
    await page.screenshot({
      path: info.outputPath(`overview-drilldown-${width}.png`),
      fullPage: true,
    });
    for (const name of ['规则风险', '最近更新']) {
      await page.getByRole('region', { name }).scrollIntoViewIfNeeded();
      await page.screenshot({
        path: info.outputPath(`overview-drilldown-${name}-${width}.png`),
        fullPage: true,
      });
    }

    const status = page.getByRole('link', { name: /^查看阻塞任务/ });
    await status.focus();
    await status.press('Enter');
    await expect(page).toHaveURL(`${base}/tasks?status=blocked`);
    await expect
      .poll(() =>
        requests.some(
          (url) =>
            url.pathname === `${apiBase}/tasks` && url.searchParams.get('status') === 'blocked',
        ),
      )
      .toBe(true);
    await page.goBack();
    await expect(page).toHaveURL(origin);

    await page.getByRole('link', { name: '查看林沐的全部任务' }).click();
    await expect(page).toHaveURL(`${base}/tasks?assignee=${memberId}`);
    await expect
      .poll(() =>
        requests.some(
          (url) =>
            url.pathname === `${apiBase}/tasks` && url.searchParams.get('assigneeId') === memberId,
        ),
      )
      .toBe(true);
    await page.goBack();

    await page
      .getByRole('region', { name: '规则风险' })
      .getByRole('link', { name: '逾期任务', exact: true })
      .click();
    await expect(page).toHaveURL(`${base}/risks?type=overdue`);
    await expect
      .poll(() =>
        requests.some(
          (url) =>
            url.pathname === `${apiBase}/risks` && url.searchParams.get('type') === 'overdue',
        ),
      )
      .toBe(true);
    await page.goBack();

    await page.getByRole('link', { name: '查看工时明细' }).click();
    await expect(page).toHaveURL(`${base}/time?startDate=2026-10-26&endDate=2026-10-29`);
    await expect(page.getByRole('heading', { name: '整个任务累计', exact: true })).toBeVisible();
    await expect
      .poll(() =>
        requests.some(
          (url) =>
            url.pathname === `${apiBase}/time-summary` &&
            url.searchParams.get('startDate') === '2026-10-26' &&
            url.searchParams.get('endDate') === '2026-10-29',
        ),
      )
      .toBe(true);
    await page.goBack();

    await page
      .getByRole('region', { name: '最近更新' })
      .getByRole('link', { name: '完善登录校验' })
      .click();
    await expect(page).toHaveURL(
      `${base}?source=overview&taskId=00000000-0000-4000-8000-000000000011&taskProjectId=${projectId}`,
    );
    await expect(
      page.getByRole('heading', { name: '实现登录表单校验', exact: true }),
    ).toBeVisible();
    expect(errors).toEqual([]);
  });
}
