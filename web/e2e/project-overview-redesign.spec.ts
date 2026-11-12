import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { operations } from '../src/lib/api/schema.js';
import { mockApi, tenantA } from './support/api-fixture.js';

// E2E 按 Node tsconfig 编译，仅声明在页面内读取的几何接口，不引入全局 DOM 类型。
type ElementRectReader = {
  getBoundingClientRect(): { x: number; width: number; top: number; bottom: number };
};
const projectA = '00000000-0000-4000-8000-000000000010';
type Dashboard =
  operations['getProjectDashboard']['responses'][200]['content']['application/json']['data'];

function overviewData(offset: number, total: number) {
  const base: Dashboard = {
    projectId: projectA,
    dataAsOf: '2026-10-29T02:00:00Z',
    timezone: 'Asia/Shanghai',
    scope: { iteration: null, unplanned: false, assignee: null, unassigned: false },
    timeTrend: [{ date: '2026-10-29', hours: '19.50' }],
    statusDistribution: {},
    completion: { done: 0, effective: 0, cancelled: 0, rate: '0' },
    load: { basis: 'current_project_unfinished_tasks', items: [], total: 0, offset: 0, limit: 15 },
    time: {
      dateRange: { startDate: '2026-10-26', endDate: '2026-11-01' },
      totalHours: '19.50',
      taskHours: '16.00',
      nonTaskHours: '2.50',
      cancelledTaskHours: '1.00',
      cumulative: {
        label: '整个任务累计',
        active: {
          taskCount: 4,
          estimateHours: '20.00',
          actualHours: '22.50',
          deviationHours: '2.50',
          deviationApplicable: true,
        },
        cancelled: {
          taskCount: 1,
          estimateHours: '4.00',
          actualHours: '1.00',
          deviationHours: '-3.00',
          deviationApplicable: true,
        },
        unestimated: {
          taskCount: 2,
          estimateHours: '0.00',
          actualHours: '0.00',
          deviationHours: '0.00',
          deviationApplicable: false,
        },
      },
    },
    recent: [
      {
        type: 'task',
        id: '00000000-0000-4000-8000-000000000011',
        title: '完善登录校验',
        status: 'in_progress',
        updatedAt: '2026-10-29T01:00:00Z',
      },
    ],
    risks: {
      total: 2,
      counts: { overdue: 1, blocked: 1 },
      preview: [
        {
          type: 'overdue',
          subject: {
            id: '00000000-0000-4000-8000-000000000011',
            title: '完善登录校验',
            type: 'task',
          },
          assignee: { id: '00000000-0000-4000-8000-000000000003', displayName: '林沐' },
          dueDate: '2026-10-20',
          blockedReason: null,
          taskCount: null,
          unestimatedTaskCount: null,
          estimateHours: null,
          actualHours: null,
          deviationHours: null,
        },
      ],
    },
  };
  const members = Array.from({ length: total }, (_, index) => ({
    userId: `00000000-0000-4000-8000-${String(index + 100).padStart(12, '0')}`,
    displayName: index === 0 ? '负责跨组织协作与数据导入的项目成员' : `成员${index + 1}`,
    taskCount: (index % 7) + 1,
    unestimatedTaskCount: index % 3,
    estimateHours: '12.50',
  }));
  const unfinished = members.reduce((sum, member) => sum + member.taskCount, 0);
  const done = total ? 9 : 0;
  const firstRisk = base.risks.preview[0];
  if (!firstRisk) throw new Error('Missing risk fixture');
  return {
    ...base,
    statusDistribution: {
      todo: unfinished,
      in_progress: 0,
      blocked: 0,
      done,
      cancelled: total ? 1 : 0,
    },
    completion: {
      done,
      effective: unfinished + done,
      cancelled: total ? 1 : 0,
      rate: total ? String(done / (unfinished + done)) : '0',
    },
    load: { ...base.load, items: members.slice(offset, offset + 15), total, offset, limit: 15 },
    risks: total
      ? {
          ...base.risks,
          preview: [
            {
              ...firstRisk,
              type: 'blocked' as const,
              subject: {
                ...firstRisk.subject,
                title: '完善跨组织数据导入与字段校验的异常恢复流程，并覆盖长标题和多行原因',
              },
              blockedReason:
                '等待最终渠道字典与历史别名对照；需要保留完整原因以便项目成员核对处理，不应因为列宽变化而截断重要说明。',
            },
          ],
        }
      : { total: 0, counts: {}, preview: [] },
    recent: total ? base.recent : [],
  };
}
async function loginAndOpen(page: Page) {
  await page.goto('/login');
  await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
  await page.getByLabel('密码', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.getByRole('button', { name: /星河研发团队/ }).click();
  await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();
  await page.goto(`/organizations/${tenantA}/projects/${projectA}`);
  await expect(page.getByRole('region', { name: '项目统计' })).toBeVisible();
}
async function setup(page: Page, total: number, isDenied = () => false) {
  await mockApi(page);
  await page.route(/\/dashboard(?:\?.*)?$/, async (route) => {
    if (isDenied())
      return route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 1003,
          data: null,
          message: 'Denied',
          success: false,
          requestId: 'overview-denied',
        }),
      });
    const url = new URL(route.request().url());
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        data: overviewData(Number(url.searchParams.get('loadOffset') ?? 0), total),
        message: 'OK',
        success: true,
        requestId: 'overview-layout',
      }),
    });
  });
}

test('overview switches from two columns to stacked panels without horizontal overflow', async ({
  page,
}) => {
  await setup(page, 15);
  await loginAndOpen(page);
  const background = await page
    .locator('.project-overview')
    .evaluate((element: { computedStyleMap(): { get(property: string): unknown } }) =>
      String(element.computedStyleMap().get('background-color')),
    );
  expect(background).toMatch(/rgba\(0,\s*0,\s*0,\s*0\)|transparent/);
  for (const width of [1440, 1280, 1024, 390]) {
    await page.setViewportSize({ width, height: 1100 });
    await expect(page.getByText('显示 1–15 / 15 人')).toBeVisible();
    const modules = await page
      .locator('.po-overview-grid')
      .first()
      .locator(':scope > *')
      .evaluateAll((elements: ElementRectReader[]) =>
        elements.map((element) => {
          const rect = element.getBoundingClientRect();
          return { x: rect.x, width: rect.width, top: rect.top, bottom: rect.bottom };
        }),
      );
    expect(modules).toHaveLength(2);
    const first = modules[0];
    if (!first) throw new Error('Missing overview panels');
    const second = modules[1];
    if (!second) throw new Error('Missing time panel');
    const overview = await page.locator('.project-overview').boundingBox();
    if (!overview) throw new Error('Missing overview');
    if (overview.width > 760) expect(second.x).toBeGreaterThan(first.x + first.width);
    else {
      expect(second.top).toBeGreaterThan(first.bottom);
      expect(Math.abs(second.width - first.width)).toBeLessThan(1);
    }
    await expect(page.locator('body')).toHaveJSProperty('scrollWidth', width);
    await expect(page.getByText('等待最终渠道字典与历史别名对照', { exact: false })).toBeVisible();
    await page.screenshot({
      path: `test-results/project-overview-redesign/overview-${width}.png`,
      fullPage: true,
    });
  }
});
test('member pages use server offsets, remain addressable and can reach the final member', async ({
  page,
}) => {
  await setup(page, 31);
  await loginAndOpen(page);
  await page.getByRole('button', { name: '下一页成员' }).click();
  await expect(page.getByText('显示 16–30 / 31 人')).toBeVisible();
  await expect(page).toHaveURL(/loadOffset=15/);
  await page.reload();
  await expect(page.getByText('显示 16–30 / 31 人')).toBeVisible();
  await page.getByRole('button', { name: '下一页成员' }).click();
  await expect(page.getByText('显示 31–31 / 31 人')).toBeVisible();
  await expect(page.getByText('成员31', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '下一页成员' })).toBeDisabled();
});
test('empty project remains readable and a revoked read clears project statistics', async ({
  page,
}) => {
  let denied = false;
  await setup(page, 0, () => denied);
  await loginAndOpen(page);
  await expect(page.getByText('0%', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: '任务状态分布' }).getByRole('img')).toHaveCount(0);
  await expect(page.getByText('当前没有未完成任务，成员负载为空。')).toBeVisible();
  denied = true;
  await page.getByRole('button', { name: '刷新概览' }).click();
  await expect(page.getByText('暂时无法访问这些项目', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: '项目统计' })).toHaveCount(0);
});
