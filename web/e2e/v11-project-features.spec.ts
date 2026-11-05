import { createServer } from 'node:http';
import type { ServerResponse } from 'node:http';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { z } from 'zod';
import { mockApi, tenantA, fixtureTaskId, fixtureIterationId } from './support/api-fixture.js';

const project = '00000000-0000-4000-8000-000000000010';
const child = '00000000-0000-4000-8000-000000000082';
const labelId = '00000000-0000-4000-8000-000000000083';
const requestId = '00000000-0000-4000-8000-000000000084';
const person = { id: '00000000-0000-4000-8000-000000000003', displayName: '林沐' };
const prefix = `/organizations/${tenantA}/projects/${project}`;
const envelope = (data: unknown) => ({
  code: 0,
  data,
  success: true,
  message: 'OK',
  requestId: 'v11-browser',
});
const task = (id = fixtureTaskId, title = '父任务', parentTaskId: string | null = null) => ({
  id,
  title,
  parentTaskId,
  projectId: project,
  code: id === child ? 'FLOW-T-2' : 'FLOW-T-1',
  priority: 'P1',
  assignee: person,
  iterationId: null,
  requirementId: null,
  hasCloseSnapshot: false,
  version: 0,
  createdBy: person,
  createdAt: '2026-10-31T00:00:00Z',
  updatedAt: '2026-10-31T00:00:00Z',
  status: 'todo',
  estimateHours: '4.00',
  dueDate: null,
  descriptionMd: '独立维护进度与工时。',
  blockedReason: null,
});
async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
  await page.getByLabel('密码', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.getByRole('button', { name: /星河研发团队/ }).click();
  await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();
}
for (const width of [1440, 1280, 1024]) {
  test(`labels, one-level children and velocity with Mock data at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page);
    const label = { id: labelId, name: '前端', color: 'blue', version: 0 };
    let assigned = false,
      created = false,
      version = 0;
    let creation: unknown;
    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url()),
        path = url.pathname,
        method = route.request().method();
      const json = (data: unknown, status = 200) =>
        route.fulfill({
          status,
          contentType: 'application/json',
          body: JSON.stringify(envelope(data)),
        });
      const parent = () => ({ ...task(), version, labels: assigned ? [label] : [] });
      if (path.endsWith('/my-time/policy'))
        return json({
          today: '2026-10-31',
          timezone: 'Asia/Shanghai',
          stepHours: '0.50',
          dailyMaxHours: '24.00',
          editWindowDays: 7,
          canManage: false,
          projectArchived: false,
        });
      if (path.endsWith('/time-entries'))
        return json({ items: [], total: 0, pageInfo: { nextCursor: null, hasMore: false } });
      if (path.endsWith('/labels')) return json({ items: [label], total: 1, canManage: true });
      if (path.endsWith(`/tasks/${fixtureTaskId}`)) {
        if (method === 'PATCH') {
          const body = z
            .object({ labelIds: z.array(z.string()), version: z.number() })
            .parse(route.request().postDataJSON() as unknown);
          assigned = body.labelIds.includes(labelId);
          version = body.version + 1;
        }
        return json(parent());
      }
      if (path.endsWith(`/tasks/${child}`))
        return json(task(child, '浏览器创建的子任务', fixtureTaskId));
      if (path.endsWith('/children'))
        return json({
          items: [task(child, '独立子任务', fixtureTaskId)],
          total: 1,
          completed: 0,
          cancelled: 0,
          estimateHours: '2.00',
          actualHours: '1.25',
          cancelledActualHours: '0.00',
          parentActualHours: '0.50',
        });
      if (path.endsWith('/tasks') && method === 'POST') {
        creation = route.request().postDataJSON() as unknown;
        created = true;
        return json(task(child, '浏览器创建的子任务', fixtureTaskId), 201);
      }
      if (path.endsWith('/tasks') && method === 'GET')
        return json({
          items: [parent()],
          total: 1,
          pageInfo: { nextCursor: null, hasMore: false },
        });
      if (path.endsWith('/iterations/velocity'))
        return json({
          unit: 'tasks',
          basis: 'latest_close_snapshot_per_iteration',
          items: [
            {
              iterationId: fixtureIterationId,
              code: 'FLOW-I-1',
              name: '迭代一',
              closeSeq: 2,
              closedAt: '2026-10-31T00:00:00Z',
              completedCount: 5,
            },
          ],
        });
      return route.fallback();
    });
    await login(page);
    await page.goto(`${prefix}/tasks/${fixtureTaskId}`);
    await expect(
      page
        .getByRole('dialog', { name: '任务详情', exact: true })
        .getByRole('button', { name: '父任务', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: '设置标签', exact: true }).click();
    const labels = page.getByRole('dialog', { name: '设置项目标签' });
    await labels.getByRole('checkbox', { name: '前端' }).check();
    await labels.getByRole('button', { name: '保存标签' }).click();
    await expect(labels).toHaveCount(0);
    await expect(page.getByLabel('事项标签')).toContainText('前端');
    expect(assigned).toBe(true);
    await page.getByRole('tab', { name: /子任务/ }).click();
    await expect(page.getByRole('link', { name: /独立子任务/ })).toBeVisible();
    await expect(page.getByText('父任务直接记录 0.50h')).toBeVisible();
    await page.getByText('父任务直接记录 0.50h').scrollIntoViewIfNeeded();
    await page.screenshot({
      path: test.info().outputPath(`labels-subtasks-${width}.png`),
      fullPage: true,
    });
    await page.getByRole('button', { name: '新建子任务', exact: true }).click();
    const create = page.getByRole('dialog', { name: '新建子任务' });
    await create.getByLabel('标题', { exact: true }).fill('浏览器创建的子任务');
    await create.getByRole('button', { name: '创建任务', exact: true }).click();
    await expect(
      page.getByRole('button', { name: '浏览器创建的子任务', exact: true }),
    ).toBeVisible();
    expect(created).toBe(true);
    expect(creation).toMatchObject({ parentTaskId: fixtureTaskId });
    await page.getByRole('tab', { name: /子任务/ }).click();
    await expect(page.getByRole('link', { name: '返回父任务' })).toHaveAttribute(
      'href',
      new RegExp(`taskId=${fixtureTaskId}`),
    );
    await expect(page.getByRole('button', { name: '新建子任务', exact: true })).toHaveCount(0);
    await page.goto(`${prefix}/tasks`);
    await page.getByRole('button', { name: '按标签筛选' }).click();
    const filtered = page.waitForRequest(
      (r) =>
        new URL(r.url()).pathname.endsWith('/tasks') &&
        new URL(r.url()).searchParams.get('labelId') === labelId,
    );
    await page.getByRole('menuitemradio', { name: '前端' }).click();
    await filtered;
    await expect(page).toHaveURL(new RegExp(`labelId=${labelId}`));
    await page.goto(`${prefix}/iterations`);
    await page.getByRole('button', { name: '迭代速度', exact: true }).click();
    const chart = page.getByRole('img', { name: '迭代速度图：每迭代完成任务数' });
    await expect(chart).toBeVisible();
    await chart.scrollIntoViewIfNeeded();
    await expect(page.getByRole('table', { name: '迭代速度快照' })).toContainText('5');
    await page.screenshot({
      path: test.info().outputPath(`velocity-${width}.png`),
      fullPage: true,
    });
    expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(
      true,
    );
  });

  test(`weekly report and risk advice real chunked transport with Mock business data at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page);
    let active: ServerResponse | undefined;
    let cancelled = 0;
    const emit = (data: unknown) => active?.write(`data: ${JSON.stringify(data)}\n\n`);
    const server = createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', 'http://127.0.0.1:5173');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'authorization,content-type,idempotency-key');
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }
      req.resume();
      req.on('end', () => {
        active = res;
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
        emit({ type: 'started', requestId });
        emit({
          type: 'preview',
          progress:
            req.url === '/report'
              ? { summary: '周报逐步输出', progress: '已完成输入校验', risks: '', nextSteps: '' }
              : {
                  riskExplanation: '风险逐步解释',
                  actions: ['先澄清阻塞'],
                  schedulingBasis: '',
                  questions: [],
                },
        });
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Fixture address missing');
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      const json = (data: unknown) =>
        route.fulfill({ contentType: 'application/json', body: JSON.stringify(envelope(data)) });
      if (path.endsWith('/weekly-report-requests/stream'))
        return route.continue({ url: `http://127.0.0.1:${address.port}/report` });
      if (path.endsWith('/risk-advice-requests/stream'))
        return route.continue({ url: `http://127.0.0.1:${address.port}/risk` });
      if (path.endsWith('/cancel')) {
        cancelled++;
        return json({ requestId, status: 'invalid' });
      }
      if (path.includes('/weekly-report-requests/by-key/'))
        return json({ requestId, status: 'invalid' });
      if (path.endsWith('/ai/availability'))
        return json({
          features: [
            { feature: 'weekly_report', available: true, reason: null },
            { feature: 'risk_advice', available: true, reason: null },
          ],
        });
      if (path.endsWith('/my-time/policy'))
        return json({
          today: '2026-10-31',
          timezone: 'Asia/Shanghai',
          stepHours: '0.50',
          dailyMaxHours: '24.00',
          editWindowDays: 7,
          canManage: false,
          projectArchived: false,
        });
      if (path.endsWith('/weekly-reports'))
        return json({ items: [], total: 0, pageInfo: { nextCursor: null, hasMore: false } });
      if (path.endsWith('/risks'))
        return json({
          projectId: project,
          dataAsOf: '2026-10-31T00:00:00Z',
          timezone: 'Asia/Shanghai',
          thresholds: {
            overloadTaskCount: 5,
            overloadHours: '40.00',
            dueSoonDays: 7,
            completionThreshold: '0.8000',
            overtimeMultiplier: '1.20',
          },
          items: [
            {
              type: 'blocked',
              subject: { id: fixtureTaskId, type: 'task', title: '待澄清任务' },
              assignee: person,
              dueDate: null,
              blockedReason: '等待确认',
              taskCount: null,
              unestimatedTaskCount: null,
              estimateHours: null,
              actualHours: null,
              deviationHours: null,
            },
          ],
          total: 1,
          counts: {
            overdue: 0,
            blocked: 1,
            overload: 0,
            requirement_without_tasks: 0,
            project_due: 0,
            overtime: 0,
          },
          pageInfo: { nextCursor: null, hasMore: false },
        });
      return route.fallback();
    });
    try {
      await login(page);
      await page.goto(`${prefix}/reports`);
      await page.getByRole('button', { name: '生成周报', exact: true }).first().click();
      const report = page.getByRole('dialog', { name: '生成项目周报' });
      await report.getByRole('button', { name: '生成周报', exact: true }).click();
      await expect(report.getByText(/周报逐步输出/)).toBeVisible();
      await expect(report.getByText('临时预览 · 完整校验后才保存正式周报')).toBeVisible();
      await page.screenshot({
        path: test.info().outputPath(`report-stream-${width}.png`),
        fullPage: true,
      });
      await report.getByRole('button', { name: '停止生成', exact: true }).click();
      await report.getByRole('button', { name: '回查原请求' }).click();
      await expect(report.getByText('原请求已结束，可重新发起生成。')).toBeVisible();
      await report.getByRole('button', { name: '生成周报', exact: true }).click();
      await expect(report.getByText(/周报逐步输出/)).toBeVisible();
      emit({
        type: 'completed',
        result: { requestId: null, status: 'empty', message: '所选区间暂无进展' },
      });
      active?.end();
      await expect(report.getByText('所选区间暂无进展')).toBeVisible();
      await report.locator('form').getByRole('button', { name: '关闭', exact: true }).click();
      await page.goto(`${prefix}/risks`);
      await page.getByRole('button', { name: 'AI 建议', exact: true }).click();
      const advice = page.getByRole('dialog', { name: 'AI 处置建议' });
      await expect(advice.getByText(/风险逐步解释/)).toBeVisible();
      await page.screenshot({
        path: test.info().outputPath(`risk-stream-${width}.png`),
        fullPage: true,
      });
      emit({
        type: 'completed',
        result: {
          requestId,
          status: 'success',
          advice: {
            riskExplanation: '校验后的正式解释',
            priority: 'P1',
            actions: ['人工联系负责人'],
            schedulingBasis: '由负责人确认后排期',
            questions: [],
          },
          basedOn: {
            dataAsOf: '2026-10-31T00:00:00Z',
            requestedDataAsOf: '2026-10-31T00:00:00Z',
            riskType: 'blocked',
            subjectId: fixtureTaskId,
            subjectVersion: 0,
            projectVersion: 0,
            settingsVersion: 0,
            timeAggregationSent: false,
            refreshRecommended: true,
          },
        },
      });
      active?.end();
      await expect(advice.getByText('校验后的正式解释')).toBeVisible();
      await expect(advice.getByText(/风险逐步解释/)).toHaveCount(0);
      await expect(advice.getByText('人工联系负责人')).toBeVisible();
      expect(cancelled).toBe(1);
      expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(
        true,
      );
    } finally {
      active?.destroy();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
}
