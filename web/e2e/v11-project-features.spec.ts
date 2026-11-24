import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { z } from 'zod';
import { mockApi, tenantA, fixtureTaskId } from './support/api-fixture.js';

const project = '00000000-0000-4000-8000-000000000010';
const child = '00000000-0000-4000-8000-000000000082';
const labelId = '00000000-0000-4000-8000-000000000083';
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
  test(`labels, one-level children and iteration list with Mock data at ${width}px`, async ({
    page,
  }) => {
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
          items: [task(child, created ? '浏览器创建的子任务' : '独立子任务', fixtureTaskId)],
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
    await expect(page.getByText('父任务直接记录 0.50h')).toHaveCount(0);
    await page.getByRole('table', { name: '子任务列表', exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({
      path: test.info().outputPath(`labels-subtasks-${width}.png`),
      fullPage: true,
    });
    await page.getByRole('button', { name: '新建子任务', exact: true }).click();
    const create = page.getByRole('dialog', { name: '新建子任务' });
    await create.getByLabel('标题', { exact: true }).fill('浏览器创建的子任务');
    await create.getByRole('button', { name: '创建任务', exact: true }).click();
    await expect(create).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`taskId=${fixtureTaskId}`));
    const createdChild = page.getByRole('link', { name: '浏览器创建的子任务', exact: true });
    await expect(createdChild).toBeVisible();
    expect(created).toBe(true);
    expect(creation).toMatchObject({ parentTaskId: fixtureTaskId });
    await createdChild.click();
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
    await expect(page.getByRole('table', { name: '迭代表格' })).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath(`iteration-list-${width}.png`),
      fullPage: true,
    });
    expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(
      true,
    );
  });
}
