import type { Page } from '@playwright/test';
import { z } from 'zod';
export const tenantA = '00000000-0000-4000-8000-000000000001';
export const tenantB = '00000000-0000-4000-8000-000000000002';
const projectId = '00000000-0000-4000-8000-000000000010';
const taskId = '00000000-0000-4000-8000-000000000011';
const user = {
  id: '00000000-0000-4000-8000-000000000003',
  email: 'member@example.test',
  username: 'member',
  displayName: '林沐',
  platformRole: 'none',
};
const tenants = [tenantA, tenantB].map((id) => ({
  id,
  name: id === tenantA ? '星河研发团队' : '青屿工作室',
  status: 'active',
  membershipStatus: 'active',
  role: 'member',
}));
export async function mockApi(
  page: Page,
  options: { noTenants?: boolean; authenticated?: boolean } = {},
) {
  const state = {
    authenticated: options.authenticated ?? false,
    workbenchStatus: 200,
    refreshCalls: 0,
    loginCalls: 0,
    switchCalls: 0,
  };
  const tokens = new Map<string, string | null>();
  let seq = 0;
  const memberships = options.noTenants ? [] : tenants;
  const token = (tenantId: string | null) => {
    const value = 'fixture-token-' + ++seq;
    tokens.set(value, tenantId);
    return value;
  };
  await page.route('**/api/**', async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname;
    if (!path.startsWith('/api/')) return route.continue();
    const fulfill = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const problem = (status: number, code: string) =>
      fulfill(
        {
          status,
          code,
          type: 'about:blank',
          title: 'Request failed',
          detail: 'The request was rejected.',
          requestId: 'browser-fixture',
        },
        status,
      );
    const auth = (scope: string | null) => ({
      accessToken: token(scope),
      expiresIn: 900,
      user,
      tenants: memberships,
    });
    if (path === '/api/auth/csrf') return fulfill({ csrfToken: 'browser-csrf' });
    if (path === '/api/auth/login') {
      state.loginCalls++;
      const raw: unknown = request.postDataJSON();
      const body = z.object({ identifier: z.string(), password: z.string() }).parse(raw);
      if (body.password !== 'correct-password') return problem(401, 'AUTH_REQUIRED');
      state.authenticated = true;
      return fulfill(auth(null));
    }
    if (path === '/api/auth/refresh') {
      state.refreshCalls++;
      if (!state.authenticated) return problem(401, 'AUTH_REQUIRED');
      const raw: unknown = request.postDataJSON();
      const body = z.object({ tenantId: z.uuid().optional() }).parse(raw);
      return fulfill(auth(body.tenantId ?? null));
    }
    if (path === '/api/auth/logout') {
      state.authenticated = false;
      return route.fulfill({ status: 204 });
    }
    const authorization = request.headers()['authorization']?.replace(/^Bearer /, '');
    if (!authorization || !tokens.has(authorization) || !state.authenticated)
      return problem(401, 'AUTH_REQUIRED');
    if (path === '/api/me') return fulfill(user);
    if (path === '/api/me/tenants') return fulfill(memberships);
    if (path === '/api/auth/switch-tenant') {
      state.switchCalls++;
      const raw: unknown = request.postDataJSON();
      const body = z.object({ tenantId: z.uuid() }).parse(raw);
      return memberships.some((t) => t.id === body.tenantId)
        ? fulfill({ accessToken: token(body.tenantId), expiresIn: 900 })
        : problem(403, 'FORBIDDEN');
    }
    const scope = /^\/api\/tenants\/([^/]+)/.exec(path)?.[1];
    if (scope !== tokens.get(authorization)) return problem(403, 'FORBIDDEN');
    const project = { id: projectId, name: scope === tenantA ? '协作平台' : '青屿独有项目' };
    const prefix = scope === tenantA ? '星河' : '青屿独有';
    const task = {
      id: taskId,
      project,
      title: prefix + ' · 今日待办',
      status: 'todo',
      priority: 'P2',
      dueDate: '2026-10-29',
      updatedAt: '2026-10-29T01:00:00Z',
    };
    if (path.endsWith('/workbench')) {
      if (state.workbenchStatus !== 200)
        return problem(
          state.workbenchStatus,
          state.workbenchStatus === 403 ? 'FORBIDDEN' : 'DEPENDENCY_UNAVAILABLE',
        );
      return fulfill({
        today: '2026-10-29',
        timezone: 'Asia/Shanghai',
        allTasksTotal: 21,
        groups: {
          overdue: { count: 2, items: [] },
          today: { count: 7, items: [task] },
          next7Days: { count: 3, items: [] },
          noDueDate: { count: 1, items: [] },
        },
        requirements: {
          total: 1,
          selectionBasis: 'current_assignee',
          items: [
            {
              id: '00000000-0000-4000-8000-000000000012',
              project,
              title: prefix + ' · 验收需求',
              status: 'confirmed',
              updatedAt: task.updatedAt,
            },
          ],
        },
        recent: [],
      });
    }
    if (path.endsWith('/my-tasks')) {
      const second = url.searchParams.has('cursor');
      return fulfill({
        items: [{ ...task, title: prefix + (second ? ' · 下一页任务' : ' · 远期任务') }],
        total: 21,
        pageInfo: { hasMore: !second, nextCursor: second ? null : 'fixture-next' },
      });
    }
    if (path.endsWith('/tasks/' + taskId))
      return fulfill({
        ...task,
        projectId,
        descriptionMd: '这是只读的任务说明。',
        requirementId: null,
        iterationId: null,
        estimateHours: '4.00',
        blockedReason: null,
        assignee: { id: user.id, displayName: user.displayName },
        createdBy: { id: user.id, displayName: user.displayName },
        createdAt: task.updatedAt,
        version: 0,
        hasCloseSnapshot: false,
      });
    return problem(404, 'NOT_FOUND');
  });
  return state;
}
