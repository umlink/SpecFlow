import type { Page } from '@playwright/test';
import { z } from 'zod';
import { overview, overviewModule } from './project-overview-fixture.js';
const documentMap = z.record(
  z.string(),
  z.object({ version: z.literal(1), content: z.record(z.string(), z.unknown()) }),
);

// Keep in sync with src/lib/api/error-codes.ts; E2E transpiles without the app aliases.
const codes = {
  AUTH_REQUIRED: 1001,
  FORBIDDEN: 1003,
  NOT_FOUND: 1004,
  STATE_CONFLICT: 1008,
  VERSION_CONFLICT: 1007,
  CONFIRMATION_REQUIRED: 1010,
  DEPENDENCY_UNAVAILABLE: 1016,
} as const;

export const tenantA = '00000000-0000-4000-8000-000000000001';
export const tenantB = '00000000-0000-4000-8000-000000000002';
const projectId = '00000000-0000-4000-8000-000000000010';
const archivedProjectId = '00000000-0000-4000-8000-000000000013';
const taskId = '00000000-0000-4000-8000-000000000011';
const requirementId = '00000000-0000-4000-8000-000000000012';
const iterationId = '00000000-0000-4000-8000-000000000014';
export const fixtureIterationId = iterationId;
export const fixtureTaskId = taskId;
type FixtureProject = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  startDate: string | null;
  endDate: string | null;
  status: 'active' | 'archived';
  leader: { id: string; displayName: string };
  version: number;
};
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
  version: 0,
}));
const projectShape = (id: string, name: string, status: 'active' | 'archived') => ({
  canManage: true,
  id,
  key: id === projectId ? 'FLOW' : 'ARCH',
  name,
  description: '统一研发协作与交付节奏。',
  startDate: '2026-09-01',
  endDate: '2026-12-31',
  status,
  leader: { id: user.id, displayName: user.displayName },
  version: 0,
});
const requirementShape = (state: {
  requirementStatus: string;
  requirementTitle: string;
  requirementPriority?: string;
  requirementAssigneeId?: string | null;
  requirementVersion: number;
}) => ({
  id: requirementId,
  code: 'FLOW-R-1',
  projectId,
  title: state.requirementTitle,
  priority: state.requirementPriority ?? 'P1',
  status: state.requirementStatus,
  assignee:
    state.requirementAssigneeId === null
      ? null
      : { id: state.requirementAssigneeId ?? user.id, displayName: user.displayName },
  iterationId,
  hasCloseSnapshot: false,
  version: state.requirementVersion,
  createdBy: { id: user.id, displayName: user.displayName },
  createdAt: '2026-10-28T08:00:00Z',
  updatedAt: '2026-10-29T02:00:00Z',
});
const requirementDetailShape = (state: {
  requirementStatus: string;
  requirementTitle: string;
  requirementPriority?: string;
  requirementAssigneeId?: string | null;
  requirementVersion: number;
  requirementDocuments?: z.infer<typeof documentMap>;
  requirementDescription: string | null;
  requirementAcceptance: string | null;
}) => ({
  ...requirementShape(state),
  descriptionMd: state.requirementDescription,
  documents: state.requirementDocuments,
  acceptanceCriteriaMd: state.requirementAcceptance,
});
const taskShape = (state: {
  taskStatus: string;
  taskTitle: string;
  taskBlockedReason: string | null;
}) => ({
  id: taskId,
  code: 'FLOW-T-1',
  projectId,
  title: state.taskTitle,
  priority: 'P1',
  status: state.taskStatus,
  assignee: { id: user.id, displayName: user.displayName },
  iterationId,
  hasCloseSnapshot: false,
  version: 0,
  createdBy: { id: user.id, displayName: user.displayName },
  createdAt: '2026-10-28T08:00:00Z',
  updatedAt: '2026-10-29T02:00:00Z',
  requirementId: null,
  estimateHours: '4',
  dueDate: '2026-11-05',
});
const taskDetailShape = (state: {
  taskStatus: string;
  taskTitle: string;
  taskBlockedReason: string | null;
}) => ({
  ...taskShape(state),
  descriptionMd: '这是只读的任务说明。',
  blockedReason: state.taskBlockedReason,
});
const iterationSummary = (state: { iterationStatus: string }) =>
  state.iterationStatus === 'planned'
    ? null
    : {
        taskCount: 2,
        completedCount: 1,
        cancelledCount: 0,
        remainingCount: 1,
        unestimatedCount: 0,
        requirementCount: 1,
        completedRequirementCount: 0,
        cancelledRequirementCount: 0,
        remainingRequirementCount: 1,
        requirementCompletionRate: '0.0000',
        estimateHours: '8.00',
        actualHours: '3.50',
        cancelledActualHours: '0.00',
        timeBasis: 'task_work_date_range',
        dateRange: { startDate: '2026-10-02', endDate: '2026-10-29' },
        statsAsOf: '2026-10-29T02:00:00Z',
        nonExclusive: true,
        timezone: 'Asia/Shanghai',
      };
const iterationDetailShape = (state: {
  iterationStatus: string;
  iterationName: string;
  version: number;
}) => ({
  id: iterationId,
  code: 'FLOW-I-1',
  name: state.iterationName,
  goalMd: '完成统一登录体验第一阶段。',
  status: state.iterationStatus,
  plannedStartDate: '2026-10-01',
  plannedEndDate: '2026-10-31',
  actualStartedAt: state.iterationStatus === 'planned' ? null : '2026-10-02T00:00:00Z',
  actualEndedAt: state.iterationStatus === 'completed' ? '2026-10-29T03:00:00Z' : null,
  version: state.version,
  currentExecution:
    state.iterationStatus === 'planned'
      ? null
      : {
          startedAt: '2026-10-02T00:00:00Z',
          endedAt: state.iterationStatus === 'completed' ? '2026-10-29T03:00:00Z' : null,
          closeSeq: state.iterationStatus === 'completed' ? 1 : null,
        },
  requirementCount: 1,
  taskCount: 2,
  summary: iterationSummary(state),
});
const burndownShape = () => ({
  unit: 'tasks',
  historyInsufficient: false,
  plannedOverdue: false,
  points: [
    { date: '2026-10-02', remaining: 2 },
    { date: '2026-10-05', remaining: 1 },
  ],
  idealPoints: [
    { date: '2026-10-02', remaining: 2 },
    { date: '2026-10-31', remaining: 0 },
  ],
});
export async function mockApi(
  page: Page,
  options: {
    noTenants?: boolean;
    role?: 'member' | 'admin' | 'owner';
    authenticated?: boolean;
    iterationStatus?: 'planned' | 'active' | 'completed';
  } = {},
) {
  const state = {
    authenticated: options.authenticated ?? false,
    workbenchStatus: 200,
    refreshCalls: 0,
    loginCalls: 0,
    switchCalls: 0,
    projectCreates: 0,
    iterationStatus: (options.iterationStatus ?? 'active') as string,
    iterationName: '迭代一',
    iterationGoal: '完成统一登录体验第一阶段。' as string | null,
    iterationVersion: 0,
    requirementStatus: 'confirmed' as string,
    requirementTitle: '统一登录体验',
    requirementPriority: 'P1',
    requirementAssigneeId: user.id as string | null,
    requirementVersion: 0,
    requirementDescription: '统一登录体验的第一阶段目标。' as string | null,
    requirementDocuments: {} as z.infer<typeof documentMap>,
    requirementAcceptance: null as string | null,
    taskStatus: 'todo' as string,
    taskTitle: '实现登录表单校验',
    taskBlockedReason: null as string | null,
    taskHistory: [] as { fromStatus: string | null; toStatus: string; createdAt: string }[],
    comments: [] as { id: string; bodyMd: string; createdAt: string }[],
  };
  const tokens = new Map<string, string | null>();
  let seq = 0;
  const memberships = options.noTenants
    ? []
    : tenants.map((tenant) => ({ ...tenant, role: options.role ?? tenant.role }));
  const token = (tenantId: string | null) => {
    const value = 'fixture-token-' + ++seq;
    tokens.set(value, tenantId);
    return value;
  };
  const created: FixtureProject[] = [];
  const iterationDetailNow = () => ({
    ...iterationDetailShape({
      iterationStatus: state.iterationStatus,
      iterationName: state.iterationName,
      version: state.iterationVersion,
    }),
    goalMd: state.iterationGoal,
  });
  await page.route('**/api/**', async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname;
    if (!path.startsWith('/api/')) return route.continue();
    const fulfill = (data: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          data,
          message: 'OK',
          success: true,
          requestId: 'browser-fixture',
        }),
      });
    const problem = (status: number, code: number) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify({
          code,
          data: null,
          message: 'The request was rejected.',
          success: false,
          requestId: 'browser-fixture',
        }),
      });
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
      if (body.password !== 'correct-password') return problem(401, codes.AUTH_REQUIRED);
      state.authenticated = true;
      return fulfill(auth(null));
    }
    if (path === '/api/auth/refresh') {
      state.refreshCalls++;
      if (!state.authenticated) return problem(401, codes.AUTH_REQUIRED);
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
      return problem(401, codes.AUTH_REQUIRED);
    if (path === '/api/me') return fulfill(user);
    if (path === '/api/me/tenants') return fulfill(memberships);
    if (path === '/api/auth/switch-tenant') {
      state.switchCalls++;
      const raw: unknown = request.postDataJSON();
      const body = z.object({ tenantId: z.uuid() }).parse(raw);
      return memberships.some((t) => t.id === body.tenantId)
        ? fulfill({ accessToken: token(body.tenantId), expiresIn: 900 })
        : problem(403, codes.FORBIDDEN);
    }
    const scope = /^\/api\/tenants\/([^/]+)/.exec(path)?.[1];
    if (scope !== tokens.get(authorization)) return problem(403, codes.FORBIDDEN);
    const project = { id: projectId, name: scope === tenantA ? '协作平台' : '青屿独有项目' };
    const prefix = scope === tenantA ? '星河' : '青屿独有';
    const task = {
      id: taskId,
      code: 'FLOW-T-1',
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
          state.workbenchStatus === 403 ? codes.FORBIDDEN : codes.DEPENDENCY_UNAVAILABLE,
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
              id: requirementId,
              code: 'FLOW-R-1',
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
    const projectTasksMatch = /\/projects\/[^/]+\/tasks$/.exec(path);
    if (projectTasksMatch && request.method() === 'GET')
      return fulfill({
        items: [taskShape(state)],
        total: 1,
        pageInfo: { nextCursor: null, hasMore: false },
      });
    if (projectTasksMatch && request.method() === 'POST') {
      const raw: unknown = request.postDataJSON();
      const body = z.object({ title: z.string() }).parse(raw);
      state.taskTitle = body.title;
      state.taskStatus = 'todo';
      state.taskBlockedReason = null;
      state.taskHistory = [];
      return fulfill(taskDetailShape(state), 201);
    }
    if (/\/tasks\/[^/]+$/.test(path) && request.method() === 'GET')
      return fulfill(taskDetailShape(state));
    if (/\/tasks\/[^/]+$/.test(path) && request.method() === 'PATCH') {
      const raw: unknown = request.postDataJSON();
      const body = z
        .object({
          version: z.number(),
          title: z.string().optional(),
          descriptionMd: z.string().nullable().optional(),
          estimateHours: z.string().nullable().optional(),
          dueDate: z.string().nullable().optional(),
        })
        .parse(raw);
      if (body.title) state.taskTitle = body.title;
      return fulfill({ ...taskDetailShape(state), version: body.version + 1 });
    }
    if (/\/tasks\/[^/]+$/.test(path) && request.method() === 'DELETE')
      return route.fulfill({ status: 204 });
    if (/\/tasks\/[^/]+\/transition$/.test(path) && request.method() === 'POST') {
      const raw: unknown = request.postDataJSON();
      const body = z
        .object({
          version: z.number(),
          to: z.enum(['todo', 'in_progress', 'blocked', 'done']),
          blockedReason: z.string().optional(),
        })
        .parse(raw);
      if (body.to === 'blocked' && !body.blockedReason) return problem(400, codes.STATE_CONFLICT);
      state.taskHistory.unshift({
        fromStatus: state.taskStatus,
        toStatus: body.to,
        createdAt: '2026-10-29T03:00:00Z',
      });
      state.taskStatus = body.to;
      state.taskBlockedReason =
        body.to === 'blocked' ? (body.blockedReason ?? null) : state.taskBlockedReason;
      return fulfill({ ...taskDetailShape(state), version: body.version + 1 });
    }
    if (/\/tasks\/[^/]+\/cancel$/.test(path) && request.method() === 'POST') {
      const raw: unknown = request.postDataJSON();
      const body = z.object({ version: z.number(), confirm: z.literal(true) }).parse(raw);
      state.taskHistory.unshift({
        fromStatus: state.taskStatus,
        toStatus: 'cancelled',
        createdAt: '2026-10-29T03:00:00Z',
      });
      state.taskStatus = 'cancelled';
      return fulfill({ ...taskDetailShape(state), version: body.version + 1 });
    }
    if (/\/tasks\/[^/]+\/reopen$/.test(path) && request.method() === 'POST') {
      const raw: unknown = request.postDataJSON();
      const body = z.object({ version: z.number(), confirm: z.literal(true) }).parse(raw);
      state.taskHistory.unshift({
        fromStatus: state.taskStatus,
        toStatus: 'todo',
        createdAt: '2026-10-29T03:00:00Z',
      });
      state.taskStatus = 'todo';
      state.taskBlockedReason = null;
      return fulfill({ ...taskDetailShape(state), version: body.version + 1 });
    }
    if (/\/tasks\/[^/]+\/history$/.test(path) && request.method() === 'GET')
      return fulfill({
        items: [
          {
            id: '00000000-0000-4000-8000-000000000017',
            fromStatus: null,
            toStatus: 'todo',
            actor: { id: user.id, displayName: user.displayName },
            createdAt: '2026-10-28T08:00:00Z',
          },
          ...state.taskHistory.map((event, index) => ({
            id: '00000000-0000-4000-8000-0000000000' + String(18 + index).padStart(2, '0'),
            fromStatus: event.fromStatus,
            toStatus: event.toStatus,
            actor: { id: user.id, displayName: user.displayName },
            createdAt: event.createdAt,
          })),
        ],
        total: state.taskHistory.length + 1,
        pageInfo: { nextCursor: null, hasMore: false },
      });
    if (/\/projects$/.test(path)) {
      const status = url.searchParams.get('status') === 'archived' ? 'archived' : 'active';
      const items =
        status === 'archived'
          ? [projectShape(archivedProjectId, '历史项目', 'archived')]
          : [
              projectShape(projectId, project.name, 'active'),
              ...created.filter((item) => item.status === 'active'),
            ];
      if (request.method() === 'POST') {
        state.projectCreates++;
        const raw: unknown = request.postDataJSON();
        const body = z
          .object({
            key: z.string(),
            name: z.string(),
            description: z.string().nullable().optional(),
            startDate: z.string().nullable().optional(),
            endDate: z.string().nullable().optional(),
          })
          .parse(raw);
        if ([...items].some((item) => item.key === body.key))
          return problem(409, codes.STATE_CONFLICT);
        const next = {
          ...projectShape(
            '00000000-0000-4000-8000-' + String(20 + state.projectCreates).padStart(12, '0'),
            body.name,
            'active',
          ),
          key: body.key,
          description: body.description ?? null,
          startDate: body.startDate ?? null,
          endDate: body.endDate ?? null,
        };
        created.push(next);
        return fulfill(next, 201);
      }
      return fulfill({
        items,
        total: items.length,
        offset: Number(url.searchParams.get('offset') ?? 0),
        limit: Number(url.searchParams.get('limit') ?? 20),
      });
    }
    const overviewMatch =
      /\/projects\/([^/]+)\/overview(?:\/(workload|iteration-delays|blocked-tasks|overdue-tasks))?$/.exec(
        path,
      );
    if (overviewMatch) {
      const data = overview();
      const id = overviewMatch[1] ?? projectId;
      const known = created.find((item) => item.id === id);
      return fulfill(
        overviewModule(
          {
            ...data,
            projectId: id,
            project: { ...data.project, id, name: known?.name ?? project.name },
          },
          overviewMatch[2],
        ),
      );
    }
    const dashboardMatch = /\/projects\/([^/]+)\/dashboard$/.exec(path);
    if (dashboardMatch)
      return fulfill({
        projectId: dashboardMatch[1],
        dataAsOf: '2026-10-29T02:00:00Z',
        timezone: 'Asia/Shanghai',
        scope: { iteration: null, unplanned: false, assignee: null, unassigned: false },
        timeTrend: [{ date: '2026-10-29', hours: '19.50' }],
        statusDistribution: { todo: 4, in_progress: 2, blocked: 1, done: 3, cancelled: 2 },
        completion: { done: 3, effective: 10, cancelled: 2, rate: '0.3000' },
        load: {
          basis: 'current_project_unfinished_tasks',
          items: [
            {
              userId: user.id,
              displayName: user.displayName,
              taskCount: 4,
              unestimatedTaskCount: 1,
              estimateHours: '12.00',
            },
          ],
          total: 1,
          offset: 0,
          limit: 20,
        },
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
            id: taskId,
            title: '完善登录校验',
            status: 'in_progress',
            updatedAt: '2026-10-29T01:00:00Z',
          },
        ],
        risks: {
          total: 2,
          counts: {
            overdue: 1,
            blocked: 1,
            overload: 0,
            requirement_without_tasks: 0,
            project_due: 0,
            overtime: 0,
          },
          preview: [
            {
              type: 'overdue',
              subject: { id: taskId, title: '完善登录校验', type: 'task' },
              assignee: { id: user.id, displayName: user.displayName },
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
      });
    const projectMatch = /\/projects\/([^/]+)$/.exec(path);
    if (projectMatch && request.method() === 'GET') {
      const id = projectMatch[1];
      if (id === archivedProjectId)
        return fulfill(projectShape(archivedProjectId, '历史项目', 'archived'));
      const known =
        id === projectId
          ? projectShape(projectId, project.name, 'active')
          : created.find((item) => item.id === id);
      return known ? fulfill(known) : problem(404, codes.NOT_FOUND);
    }
    if (/\/iterations$/.test(path) && request.method() === 'GET')
      return fulfill({
        items: [
          {
            id: iterationId,
            code: 'FLOW-I-1',
            name: state.iterationName,
            status: state.iterationStatus,
            plannedStartDate: '2026-10-01',
            plannedEndDate: '2026-10-31',
            actualStartedAt: state.iterationStatus === 'planned' ? null : '2026-10-02T00:00:00Z',
            actualEndedAt: null,
            version: state.iterationVersion,
            currentExecution:
              state.iterationStatus === 'planned'
                ? null
                : { startedAt: '2026-10-02T00:00:00Z', endedAt: null, closeSeq: null },
            requirementCount: 1,
            taskCount: 2,
          },
        ],
        total: 1,
        offset: 0,
        limit: 100,
      });
    if (/\/iterations$/.test(path) && request.method() === 'POST') {
      const raw: unknown = request.postDataJSON();
      const body = z
        .object({ name: z.string(), plannedStartDate: z.string(), plannedEndDate: z.string() })
        .parse(raw);
      state.iterationName = body.name;
      state.iterationStatus = 'planned';
      return fulfill(iterationDetailNow(), 201);
    }
    if (/\/iterations\/[^/]+\/close-preview$/.test(path) && request.method() === 'GET')
      return fulfill({
        version: state.iterationVersion,
        summaryHash: 'f'.repeat(64),
        summary: {
          taskCount: 2,
          completedCount: 1,
          cancelledCount: 0,
          remainingCount: 1,
          unestimatedCount: 0,
          requirementCount: 1,
          completedRequirementCount: 0,
          cancelledRequirementCount: 0,
          remainingRequirementCount: 1,
          requirementCompletionRate: '0.0000',
          estimateHours: '8.00',
          actualHours: '3.50',
          cancelledActualHours: '0.00',
          timeBasis: 'task_work_date_range',
          dateRange: { startDate: '2026-10-02', endDate: '2026-10-29' },
          statsAsOf: '2026-10-29T02:00:00Z',
          nonExclusive: true,
          timezone: 'Asia/Shanghai',
        },
      });
    if (/\/iterations\/[^/]+\/burndown$/.test(path) && request.method() === 'GET')
      return fulfill(burndownShape());
    if (/\/iterations\/[^/]+\/closes\/[^/]+$/.test(path) && request.method() === 'GET')
      return fulfill({
        id: '00000000-0000-4000-8000-000000000080',
        closeSeq: 1,
        executionStartedAt: '2026-10-02T00:00:00Z',
        executionEndedAt: '2026-10-29T03:00:00Z',
        completedCount: 1,
        cancelledCount: 0,
        remainingCount: 1,
        requirementCount: 1,
        completedRequirementCount: 0,
        cancelledRequirementCount: 0,
        remainingRequirementCount: 1,
        estimateHours: '8.00',
        actualHours: '3.50',
        snapshot: {
          schemaVersion: 1,
          iteration: {
            id: iterationId,
            name: state.iterationName,
            plannedStartDate: '2026-10-01',
            plannedEndDate: '2026-10-31',
          },
          summary: iterationSummary({ iterationStatus: 'completed' }),
          tasks: [
            {
              id: taskId,
              title: '实现登录表单校验',
              status: 'done',
              version: 0,
              estimateHours: '4.00',
              actualHours: '3.50',
            },
          ],
          requirements: [
            {
              id: requirementId,
              title: '统一登录体验',
              status: 'in_progress',
              version: 0,
            },
          ],
          burndown: burndownShape(),
        },
      });
    if (/\/iterations\/[^/]+\/closes$/.test(path) && request.method() === 'GET')
      return fulfill({
        items:
          state.iterationStatus === 'completed'
            ? [
                {
                  id: '00000000-0000-4000-8000-000000000080',
                  closeSeq: 1,
                  executionStartedAt: '2026-10-02T00:00:00Z',
                  executionEndedAt: '2026-10-29T03:00:00Z',
                  completedCount: 1,
                  cancelledCount: 0,
                  remainingCount: 1,
                  requirementCount: 1,
                  completedRequirementCount: 0,
                  cancelledRequirementCount: 0,
                  remainingRequirementCount: 1,
                  estimateHours: '8.00',
                  actualHours: '3.50',
                },
              ]
            : [],
        total: state.iterationStatus === 'completed' ? 1 : 0,
        offset: 0,
        limit: 20,
      });
    if (/\/iterations\/[^/]+\/start$/.test(path) && request.method() === 'POST') {
      const raw: unknown = request.postDataJSON();
      const body = z.object({ version: z.number() }).parse(raw);
      state.iterationStatus = 'active';
      state.iterationVersion = body.version + 1;
      return fulfill({ ...iterationDetailNow(), summary: undefined });
    }
    if (/\/iterations\/[^/]+\/close$/.test(path) && request.method() === 'POST') {
      const raw: unknown = request.postDataJSON();
      const body = z
        .object({ version: z.number(), summaryHash: z.string(), confirmCarryOver: z.literal(true) })
        .parse(raw);
      if (body.summaryHash !== 'f'.repeat(64)) return problem(409, codes.STATE_CONFLICT);
      state.iterationStatus = 'completed';
      state.iterationVersion = body.version + 1;
      return fulfill({
        ...iterationDetailNow(),
        summary: undefined,
        closeSnapshotId: '00000000-0000-4000-8000-000000000080',
      });
    }
    if (/\/iterations\/[^/]+\/reopen$/.test(path) && request.method() === 'POST') {
      const raw: unknown = request.postDataJSON();
      const body = z.object({ version: z.number() }).parse(raw);
      state.iterationStatus = 'active';
      state.iterationVersion = body.version + 1;
      return fulfill({ ...iterationDetailNow(), summary: undefined });
    }
    if (/\/iterations\/[^/]+$/.test(path) && request.method() === 'GET')
      return fulfill(iterationDetailNow());
    if (/\/iterations\/[^/]+$/.test(path) && request.method() === 'PATCH') {
      const raw: unknown = request.postDataJSON();
      const body = z
        .object({
          version: z.number(),
          name: z.string().optional(),
          goalMd: z.string().nullable().optional(),
          plannedStartDate: z.string().optional(),
          plannedEndDate: z.string().optional(),
        })
        .parse(raw);
      if (body.name) state.iterationName = body.name;
      if (body.goalMd !== undefined) state.iterationGoal = body.goalMd;
      state.iterationVersion = body.version + 1;
      return fulfill({ ...iterationDetailNow(), summary: undefined });
    }
    if (/\/iterations\/[^/]+$/.test(path) && request.method() === 'DELETE')
      return route.fulfill({ status: 204 });
    if (/\/member-candidates$/.test(path) && request.method() === 'GET')
      return fulfill({
        items: [
          {
            id: '00000000-0000-4000-8000-000000000015',
            userId: user.id,
            displayName: user.displayName,
            role: 'leader',
            status: 'active',
            joinedAt: '2026-09-01T00:00:00Z',
          },
        ],
        total: 1,
        offset: 0,
        limit: 100,
      });
    const requirementMatch = /\/projects\/([^/]+)\/requirements$/.exec(path);
    if (requirementMatch) {
      if (request.method() === 'GET')
        return fulfill({
          items: [requirementShape(state)],
          total: 1,
          pageInfo: { nextCursor: null, hasMore: false },
        });
      if (request.method() === 'POST') {
        const raw: unknown = request.postDataJSON();
        const body = z
          .object({
            title: z.string(),
            documents: documentMap.optional(),
            descriptionMd: z.string().nullable().optional(),
            acceptanceCriteriaMd: z.string().nullable().optional(),
          })
          .parse(raw);
        state.requirementTitle = body.title;
        state.requirementStatus = 'draft';
        state.requirementVersion = 0;
        state.requirementDescription = body.descriptionMd ?? null;
        state.requirementDocuments = body.documents ?? {};
        state.requirementAcceptance = body.acceptanceCriteriaMd ?? null;
        return fulfill(requirementDetailShape(state), 201);
      }
    }
    if (/\/requirements\/[^/]+$/.test(path)) {
      if (request.method() === 'GET') return fulfill(requirementDetailShape(state));
      if (request.method() === 'PATCH') {
        const raw: unknown = request.postDataJSON();
        const body = z
          .object({
            title: z.string().optional(),
            assigneeId: z.string().nullable().optional(),
            priority: z.enum(['P0', 'P1', 'P2', 'P3']).optional(),
            documents: documentMap.optional(),
            descriptionMd: z.string().nullable().optional(),
            acceptanceCriteriaMd: z.string().nullable().optional(),
            version: z.number(),
          })
          .parse(raw);
        if (body.version !== state.requirementVersion) return problem(409, codes.VERSION_CONFLICT);
        if (body.assigneeId !== undefined) state.requirementAssigneeId = body.assigneeId;
        if (body.priority) state.requirementPriority = body.priority;
        if (body.documents)
          state.requirementDocuments = { ...state.requirementDocuments, ...body.documents };
        if (body.title) state.requirementTitle = body.title;
        if (body.descriptionMd !== undefined) state.requirementDescription = body.descriptionMd;
        if (body.acceptanceCriteriaMd !== undefined)
          state.requirementAcceptance = body.acceptanceCriteriaMd;
        state.requirementVersion = body.version + 1;
        return fulfill({ ...requirementDetailShape(state), version: body.version + 1 });
      }
    }
    if (/\/requirements\/[^/]+\/history$/.test(path) && request.method() === 'GET')
      return fulfill({
        items: [
          {
            id: '00000000-0000-4000-8000-000000000016',
            fromStatus: null,
            toStatus: 'draft',
            actor: { id: user.id, displayName: user.displayName },
            createdAt: '2026-10-28T08:00:00Z',
          },
        ],
        total: 1,
        pageInfo: { nextCursor: null, hasMore: false },
      });
    if (/\/requirements\/[^/]+\/transition$/.test(path) && request.method() === 'POST') {
      const raw: unknown = request.postDataJSON();
      const body = z
        .object({
          version: z.number(),
          to: z.enum(['draft', 'confirmed', 'in_progress', 'done']),
          confirmCompletion: z.boolean().optional(),
        })
        .parse(raw);
      if (body.to === 'done' && !body.confirmCompletion)
        return problem(409, codes.CONFIRMATION_REQUIRED);
      state.requirementStatus = body.to;
      return fulfill({ ...requirementDetailShape(state), version: body.version + 1 });
    }
    if (/\/comments$/.test(path) && request.method() === 'GET') {
      const documentType = url.searchParams.get('documentType') ?? 'requirement';
      const documentId = url.searchParams.get('documentId') ?? requirementId;
      return fulfill({
        items: state.comments.map((comment) => ({
          id: comment.id,
          projectId,
          documentType,
          documentId,
          author: { id: user.id, displayName: user.displayName },
          bodyMd: comment.bodyMd,
          mentions: [],
          attachments: { mountIds: [] },
          version: 0,
          createdAt: comment.createdAt,
          updatedAt: comment.createdAt,
        })),
        total: state.comments.length,
        pageInfo: { nextCursor: null, hasMore: false },
      });
    }
    if (/\/comments$/.test(path) && request.method() === 'POST') {
      const raw: unknown = request.postDataJSON();
      const body = z
        .object({
          documentType: z.enum(['requirement', 'task']),
          documentId: z.uuid(),
          bodyMd: z.string(),
        })
        .parse(raw);
      const comment = {
        id:
          '00000000-0000-4000-8000-0000000000' +
          String(60 + state.comments.length).padStart(2, '0'),
        bodyMd: body.bodyMd,
        createdAt: '2026-10-29T03:00:00Z',
      };
      state.comments.unshift(comment);
      return fulfill(
        {
          id: comment.id,
          projectId,
          documentType: body.documentType,
          documentId: body.documentId,
          author: { id: user.id, displayName: user.displayName },
          bodyMd: body.bodyMd,
          mentions: [],
          attachments: { mountIds: [] },
          version: 0,
          createdAt: comment.createdAt,
          updatedAt: comment.createdAt,
        },
        201,
      );
    }
    if (/\/attachments$/.test(path) && request.method() === 'GET') return fulfill({ items: [] });
    return problem(404, codes.NOT_FOUND);
  });
  return state;
}
