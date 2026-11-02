import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { z } from 'zod';
import { mockApi, tenantA } from './support/api-fixture.js';
const project = '00000000-0000-4000-8000-000000000010';
const prefix = `/organizations/${tenantA}/projects/${project}`;
const states = ['todo', 'in_progress', 'blocked', 'done'] as const;
const person = { id: '00000000-0000-4000-8000-000000000003', displayName: '林沐' };
const bodySchema = z.object({
  version: z.number(),
  to: z.enum(['todo', 'in_progress', 'blocked', 'done']).optional(),
  blockedReason: z.string().optional(),
  title: z.string().optional(),
  descriptionMd: z.string().nullable().optional(),
});
async function fixture(page: Page, count: number, preload = false) {
  await mockApi(page);
  const rows = Array.from({ length: count }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(i + 100).padStart(12, '0')}`,
    code: `FLOW-T-${i + 1}`,
    title: i === 0 ? '确认登录输入边界' : `任务 ${i + 1} · 保持清晰可验收的交付范围`,
    projectId: project,
    parentTaskId: null,
    labels: [],
    status: states[i % 4] as string,
    priority: 'P1',
    assignee: i % 2 ? person : null,
    requirementId: null,
    iterationId: null,
    version: 0,
    estimateHours: '2.00',
    dueDate: '2026-11-05',
    createdBy: person,
    createdAt: '2026-10-31T00:00:00Z',
    updatedAt: '2026-10-31T00:00:00Z',
    hasCloseSnapshot: false,
    descriptionMd: '独立推进，不自动修改需求状态。',
    blockedReason: null as string | null,
  }));
  const state = {
    rows,
    writeCalls: 0,
    conflict: false,
    deny: false,
    archived: false,
    failNextPage: false,
    listCalls: [] as {
      status: string | null;
      cursor: string | null;
      limit: number;
      priority: string | null;
    }[],
  };
  await page.route('**/api/**', async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname,
      method = req.method();
    const json = (data: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          data,
          message: 'OK',
          success: true,
          requestId: 'board-fixture',
        }),
      });
    const fail = (status: number, code: number) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify({
          code,
          data: null,
          message: 'Task changed',
          success: false,
          requestId: 'board-fixture',
        }),
      });
    if (path.endsWith(`/projects/${project}`) && state.archived)
      return json({
        id: project,
        key: 'FLOW',
        name: '协作平台',
        description: '只读项目',
        status: 'archived',
        startDate: null,
        endDate: null,
        leader: person,
        version: 0,
      });
    if (path.endsWith('/my-time/policy'))
      return json({
        today: '2026-10-31',
        timezone: 'Asia/Shanghai',
        stepHours: '0.50',
        dailyMaxHours: '24.00',
        editWindowDays: 7,
        canManage: false,
        projectArchived: state.archived,
      });
    if (path.endsWith('/time-entries'))
      return json({ items: [], total: 0, pageInfo: { hasMore: false, nextCursor: null } });
    if (path.endsWith('/labels')) return json({ items: [], total: 0, canManage: false });
    if (path.endsWith('/children'))
      return json({
        items: [],
        total: 0,
        completed: 0,
        cancelled: 0,
        estimateHours: '0.00',
        actualHours: '0.00',
        cancelledActualHours: '0.00',
        parentActualHours: '0.00',
      });
    if (path.endsWith('/tasks') && method === 'GET') {
      if (state.deny) return fail(403, 1003);
      const status = url.searchParams.get('status'),
        cursor = url.searchParams.get('cursor'),
        limit = Number(url.searchParams.get('limit') ?? 30),
        priority = url.searchParams.get('priority');
      state.listCalls.push({ status, cursor, limit, priority });
      if (cursor && state.failNextPage) return fail(400, 1005);
      const filtered = rows.filter(
        (r) =>
          (!status || r.status === status) &&
          (!priority || r.priority === priority) &&
          (!url.searchParams.has('unassigned') || !r.assignee),
      );
      const offset = Number(cursor ?? 0),
        next = offset + limit;
      return json({
        items: preload ? filtered : filtered.slice(offset, next),
        total: filtered.length,
        pageInfo: {
          hasMore: !preload && next < filtered.length,
          nextCursor: !preload && next < filtered.length ? String(next) : null,
        },
      });
    }
    const match = /\/tasks\/([^/]+)(?:\/(transition|cancel|reopen))?$/.exec(path);
    if (match) {
      const row = rows.find((r) => r.id === match[1]);
      if (!row) return fail(404, 1004);
      if (method === 'GET') return state.deny ? fail(404, 1004) : json(row);
      if (method === 'POST' || method === 'PATCH') {
        state.writeCalls++;
        const body = bodySchema.parse(req.postDataJSON() as unknown);
        if (state.archived) return fail(409, 1201);
        if (state.conflict) {
          state.conflict = false;
          row.version++;
          return fail(409, 1007);
        }
        if (body.version !== row.version) return fail(409, 1007);
        if (match[2] === 'transition') {
          if (['done', 'cancelled'].includes(row.status)) return fail(409, 1008);
          if (body.to === 'blocked' && !body.blockedReason) return fail(400, 1005);
          row.status = body.to ?? row.status;
          row.blockedReason = body.blockedReason ?? row.blockedReason;
        }
        if (match[2] === 'cancel') row.status = 'cancelled';
        if (match[2] === 'reopen') row.status = 'todo';
        if (body.title) row.title = body.title;
        if (body.descriptionMd !== undefined) row.descriptionMd = body.descriptionMd ?? '';
        row.version++;
        return json(row);
      }
    }
    return route.fallback();
  });
  return state;
}
async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
  await page.getByLabel('密码', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.getByRole('button', { name: /星河研发团队/ }).click();
  await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();
}
for (const width of [1440, 1280, 1024]) {
  test(`board interactions and bounded rendering for 1000 Mock tasks at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const state = await fixture(page, 1000);
    await login(page);
    await page.goto(`${prefix}/tasks?view=board&priority=P1`);
    const todo = page.getByRole('region', { name: '待办列' }),
      progress = page.getByRole('region', { name: '进行中列' }),
      blocked = page.getByRole('region', { name: '阻塞列' });
    await expect(todo.getByRole('button', { name: '打开任务 确认登录输入边界' })).toBeVisible();
    expect(
      state.listCalls
        .filter((call) => call.status !== null)
        .slice(0, 4)
        .map((c) => c.status)
        .sort(),
    ).toEqual([...states].sort());
    expect(
      state.listCalls
        .filter((call) => call.status !== null)
        .every((c) => c.limit === 30 && c.priority === 'P1'),
    ).toBe(true);
    expect(await page.locator('[data-task-card]').count()).toBeLessThan(100);
    const handle = todo.getByRole('button', { name: '拖动任务 确认登录输入边界' });
    const source = await handle.boundingBox(),
      target = await progress.boundingBox();
    if (!source || !target) throw new Error('Missing drag target');
    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x + target.width / 2, target.y + 100, { steps: 15 });
    await page.mouse.up();
    await expect(progress.getByRole('button', { name: '打开任务 确认登录输入边界' })).toBeVisible();
    expect(state.writeCalls).toBe(1);
    await progress.getByRole('button', { name: '任务操作 确认登录输入边界' }).click();
    await page.getByRole('menuitem', { name: '移到阻塞…' }).click();
    const action = page.getByRole('dialog', { name: '填写阻塞原因' });
    await action.getByRole('button', { name: '确认阻塞' }).click();
    await expect(action.getByText('进入阻塞必须填写原因。')).toBeVisible();
    expect(state.writeCalls).toBe(1);
    await action.getByLabel('阻塞原因').fill('等待后端确认字段');
    state.conflict = true;
    await action.getByRole('button', { name: '确认阻塞' }).click();
    await expect(action.getByText(/任务已被他人更新/)).toBeVisible();
    await expect(action.getByLabel('阻塞原因')).toHaveValue('等待后端确认字段');
    await action.getByRole('button', { name: '加载最新任务' }).click();
    await expect(action.getByText(/已加载最新任务/)).toBeVisible();
    await action.getByRole('button', { name: '确认阻塞' }).click();
    await expect(action).toHaveCount(0);
    await blocked.getByRole('button', { name: '打开任务 确认登录输入边界' }).click();
    const detail = page.getByRole('dialog', { name: '任务详情', exact: true });
    await expect(
      detail.getByRole('heading', { name: '确认登录输入边界', exact: true }),
    ).toBeVisible();
    await expect(page).toHaveURL(/view=board.*taskId=/);
    await detail.getByRole('button', { name: '全屏查看' }).click();
    await expect(detail.getByRole('button', { name: '退出全屏' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(detail.getByRole('button', { name: '全屏查看' })).toBeVisible();
    await detail.getByLabel('评论内容').fill('未发布评论');
    await detail.getByRole('button', { name: '关闭', exact: true }).click();
    await page
      .getByRole('dialog', { name: '放弃未保存的修改？' })
      .getByRole('button', { name: '继续编辑' })
      .click();
    await expect(detail.getByLabel('评论内容')).toHaveValue('未发布评论');
    await detail.getByLabel('评论内容').fill('');
    await detail.getByLabel('估算工时（小时）').fill('3.00');
    await detail.getByRole('button', { name: '关闭', exact: true }).click();
    await page
      .getByRole('dialog', { name: '放弃未保存的修改？' })
      .getByRole('button', { name: '继续编辑' })
      .click();
    await detail.getByLabel('估算工时（小时）').fill('2.00');
    await detail.getByRole('button', { name: '编辑标题与描述' }).click();
    await detail.getByLabel('任务标题', { exact: true }).fill('未保存修改');
    await page.evaluate('window.history.back()');
    const discard = page.getByRole('dialog', { name: '放弃未保存的修改？' });
    await expect(discard).toBeVisible();
    await discard.getByRole('button', { name: '放弃并离开' }).click();
    await expect(detail).toHaveCount(0);
    await expect(page).toHaveURL(/view=board&priority=P1$/);
    await blocked.getByRole('button', { name: '任务操作 确认登录输入边界' }).click();
    await page.getByRole('menuitem', { name: '标记完成' }).click();
    await expect(page.getByText(/已更新为已完成/)).toBeVisible();
    const done = page.getByRole('region', { name: '已完成列' });
    await done.scrollIntoViewIfNeeded();
    await done.getByRole('button', { name: '任务操作 确认登录输入边界' }).click();
    await expect(page.getByRole('menuitem', { name: '移到进行中' })).toHaveCount(0);
    await page.getByRole('menuitem', { name: '重开到待办…' }).click();
    await page.getByRole('button', { name: '确认重开' }).click();
    await expect(page.getByText(/已更新为待办/)).toBeVisible();
    await todo.scrollIntoViewIfNeeded();
    await todo.getByRole('button', { name: '任务操作 确认登录输入边界' }).click();
    await page.getByRole('menuitem', { name: '取消任务…' }).click();
    await page.getByRole('button', { name: '确认取消' }).click();
    await expect(page.getByText(/已更新为已取消/)).toBeVisible();
    await page.getByRole('tab', { name: '列表', exact: true }).click();
    await expect(page).toHaveURL(/priority=P1$/);
    await page.getByRole('tab', { name: '看板', exact: true }).click();
    await expect(page).toHaveURL(/priority=P1&view=board$/);
    await page.screenshot({
      path: test.info().outputPath(`task-board-${width}.png`),
      fullPage: true,
    });
    expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(
      true,
    );
  });
  test(`10000 Mock tasks use independent pages, bounded DOM and restore detail scroll at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const state = await fixture(page, 10000);
    await login(page);
    await page.goto(`${prefix}/tasks?view=board`);
    const viewport = page.locator('[data-board-scroll="todo"]');
    await expect(page.getByLabel('待办总数')).toHaveText('2500');
    await expect(viewport.getByText('已加载 30 / 2500 项')).toBeAttached();
    await viewport.getByRole('button', { name: '打开任务 确认登录输入边界' }).focus();
    for (let index = 1; index <= 12; index++) {
      await page.keyboard.press('ArrowDown');
      await expect(
        viewport.getByRole('button', {
          name: `打开任务 任务 ${index * 4 + 1} · 保持清晰可验收的交付范围`,
        }),
      ).toBeFocused();
    }
    const next = page.waitForRequest(
      (r) =>
        new URL(r.url()).pathname.endsWith('/tasks') &&
        new URL(r.url()).searchParams.get('status') === 'todo' &&
        new URL(r.url()).searchParams.get('cursor') === '30',
    );
    await viewport.evaluate((el: { scrollTop: number; scrollHeight: number }) => {
      el.scrollTop = el.scrollHeight;
    });
    await next;
    await expect(viewport.getByText('已加载 60 / 2500 项')).toBeAttached();
    expect(state.listCalls.filter((c) => c.cursor).every((c) => c.status === 'todo')).toBe(true);
    expect(await page.locator('[data-task-card]').count()).toBeLessThan(100);
    const openName = await viewport
      .getByRole('button', { name: /打开任务/ })
      .first()
      .getAttribute('aria-label');
    if (!openName) throw new Error('Missing card label');
    const open = viewport.getByRole('button', { name: openName, exact: true });
    await open.scrollIntoViewIfNeeded();
    await viewport.evaluate(
      (el: {
        scrollTop: number;
        setAttribute(name: string, value: string): void;
        addEventListener(name: string, listener: () => void, options: { once: boolean }): void;
      }) => {
        el.addEventListener(
          'click',
          () => el.setAttribute('data-click-scroll', String(el.scrollTop)),
          { once: true },
        );
      },
    );
    await open.click();
    const offset = z.coerce.number().parse(await viewport.getAttribute('data-click-scroll'));
    const detail = page.getByRole('dialog', { name: '任务详情', exact: true });
    await expect(detail.getByRole('button', { name: '全屏查看' })).toBeVisible();
    await detail.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(detail).toHaveCount(0);
    await expect
      .poll(async () =>
        Math.abs((await viewport.evaluate((el: { scrollTop: number }) => el.scrollTop)) - offset),
      )
      .toBeLessThan(3);
    const metrics = {
      totalMockTasks: 10000,
      mountedCards: await page.locator('[data-task-card]').count(),
      requests: state.listCalls,
      viewport: width,
    };
    await test.info().attach('virtualization-metrics', {
      body: JSON.stringify(metrics, null, 2),
      contentType: 'application/json',
    });
    expect(state.listCalls.reduce((n, c) => n + c.limit, 0)).toBeLessThan(500);
    expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(
      true,
    );
  });
}
test('archived board is readonly and denied board does not keep task cards', async ({ page }) => {
  const state = await fixture(page, 20);
  state.archived = true;
  await login(page);
  await page.goto(`${prefix}/tasks?view=board`);
  await expect(page.getByText('项目已归档，看板只读。')).toBeVisible();
  await expect(page.getByRole('button', { name: '拖动任务 确认登录输入边界' })).toBeDisabled();
  state.deny = true;
  await page.getByRole('button', { name: '刷新看板' }).click();
  await expect(page.getByRole('button', { name: '打开任务 确认登录输入边界' })).toHaveCount(0);
});

// Deliberately preload oversized synthetic responses only in this rendering stress fixture.
// This isolates DOM/measurement behavior from normal 30-item API pagination.
for (const count of [1000, 10000]) {
  test(`virtual DOM stays bounded with ${count} preloaded synthetic tasks`, async ({ page }) => {
    const state = await fixture(page, count, true);
    await page.setViewportSize({ width: 1440, height: 900 });
    await login(page);
    await page.goto(`${prefix}/tasks?view=board`);
    const viewport = page.locator('[data-board-scroll="todo"]');
    await expect(viewport.getByText(`已加载 ${count / 4} / ${count / 4} 项`)).toBeAttached();
    expect(await page.locator('[data-task-card]').count()).toBeLessThan(100);
    await viewport.evaluate((el: { scrollTop: number; scrollHeight: number }) => {
      el.scrollTop = el.scrollHeight;
    });
    await expect(
      viewport.getByRole('button', {
        name: `打开任务 任务 ${count - 3} · 保持清晰可验收的交付范围`,
      }),
    ).toBeVisible();
    const metrics = {
      preloadedSyntheticTasks: count,
      mountedCards: await page.locator('[data-task-card]').count(),
      requests: state.listCalls.length,
      apiPageSize: 30,
      oversizedFixtureOnly: true,
    };
    expect(metrics.mountedCards).toBeLessThan(100);
    await test.info().attach('preloaded-virtualization-metrics', {
      body: JSON.stringify(metrics, null, 2),
      contentType: 'application/json',
    });
  });
}
