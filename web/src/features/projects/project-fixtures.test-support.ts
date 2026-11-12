import type {
  Project,
  ProjectDashboard,
  ProjectOverview,
  ProjectMember,
  ProjectMemberList,
} from './schemas.js';

export function overview(overrides: Partial<ProjectOverview> = {}): ProjectOverview {
  const info = project();
  const task = {
    id: '00000000-0000-4000-8000-000000000011',
    code: 'FLOW-T-1',
    title: '完善登录校验',
    status: 'blocked',
    priority: 'P1',
    assignee: info.leader,
    iteration: { id: projectB, name: '交付迭代' },
    dueDate: '2026-10-20',
    blockedReason: '等待接口联调',
  };
  return {
    projectId: projectA,
    dataAsOf: '2026-10-29T02:00:00Z',
    timezone: 'Asia/Shanghai',
    project: {
      id: info.id,
      key: info.key,
      name: info.name,
      status: info.status,
      description: info.description,
      leader: info.leader,
      startDate: info.startDate,
      endDate: info.endDate,
    },
    scope: { iteration: null, unplanned: false, assignee: null, unassigned: false },
    dateRange: null,
    totals: { requirements: 8, iterations: 2, tasks: 12, members: 2, cumulativeHours: '28.50' },
    load: {
      items: [
        {
          userId: info.leader.id,
          displayName: '林沐',
          activeMember: true,
          taskCount: 4,
          inProgress: 1,
          blocked: 1,
          overdue: 1,
        },
        {
          userId: memberId,
          displayName: '陈汐',
          activeMember: true,
          taskCount: 0,
          inProgress: 0,
          blocked: 0,
          overdue: 0,
        },
        {
          userId: null,
          displayName: '未分配',
          activeMember: false,
          taskCount: 1,
          inProgress: 0,
          blocked: 0,
          overdue: 0,
        },
      ],
      total: 3,
      offset: 0,
      limit: 10,
    },
    iterations: {
      items: [
        {
          id: projectB,
          name: '交付迭代',
          status: 'active',
          taskCount: 12,
          done: 7,
          due: 8,
          late: 2,
          unknown: 0,
          delayRate: '0.2500',
        },
      ],
      total: 1,
      offset: 0,
      limit: 10,
    },
    blocked: { items: [task], total: 1, offset: 0, limit: 10 },
    overdue: { items: [task], total: 1, offset: 0, limit: 10 },
    ...overrides,
  };
}

export const tenantA = '00000000-0000-4000-8000-000000000001';
export const tenantB = '00000000-0000-4000-8000-000000000002';
export const projectA = '00000000-0000-4000-8000-000000000010';
export const projectB = '00000000-0000-4000-8000-000000000020';
export const leaderId = '00000000-0000-4000-8000-000000000003';
export const memberId = '00000000-0000-4000-8000-000000000004';
export const member = (overrides: Partial<ProjectMember> = {}): ProjectMember => ({
  id: '00000000-0000-4000-8000-000000000005',
  userId: memberId,
  displayName: '陈汐',
  role: 'member',
  status: 'active',
  joinedAt: '2026-09-02T00:00:00Z',
  ...overrides,
});
export const memberList = (
  items: ProjectMember[],
  overrides: Partial<ProjectMemberList> = {},
): ProjectMemberList => ({ items, total: items.length, offset: 0, limit: 20, ...overrides });
export const project = (overrides: Partial<Project> = {}): Project => ({
  canManage: true,
  id: projectA,
  key: 'FLOW',
  name: '协作平台',
  description: '统一研发协作与交付节奏。',
  startDate: '2026-09-01',
  endDate: '2026-12-31',
  status: 'active',
  leader: { id: '00000000-0000-4000-8000-000000000003', displayName: '林沐' },
  version: 0,
  ...overrides,
});
export const dashboard = (overrides: Partial<ProjectDashboard> = {}): ProjectDashboard => ({
  projectId: projectA,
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
        userId: '00000000-0000-4000-8000-000000000003',
        displayName: '林沐',
        taskCount: 4,
        unestimatedTaskCount: 1,
        estimateHours: '12.00',
      },
      {
        userId: null,
        displayName: null,
        taskCount: 1,
        unestimatedTaskCount: 1,
        estimateHours: '0.00',
      },
    ],
    total: 2,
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
      id: '00000000-0000-4000-8000-000000000011',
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
  ...overrides,
});
