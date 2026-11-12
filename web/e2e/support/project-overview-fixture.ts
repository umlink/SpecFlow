import type { operations } from '../../src/lib/api/schema.js';
type ProjectOverview =
  operations['getProjectOverview']['responses'][200]['content']['application/json']['data'] & {
    load: operations['getProjectOverviewWorkload']['responses'][200]['content']['application/json']['data'];
    iterations: Omit<
      operations['getProjectOverviewDelays']['responses'][200]['content']['application/json']['data'],
      'dateRange'
    >;
    dateRange: operations['getProjectOverviewDelays']['responses'][200]['content']['application/json']['data']['dateRange'];
    blocked: operations['getProjectOverviewBlockedTasks']['responses'][200]['content']['application/json']['data'];
    overdue: operations['getProjectOverviewOverdueTasks']['responses'][200]['content']['application/json']['data'];
  };
export function overviewModule(data: ProjectOverview, kind: string | undefined) {
  if (kind === 'workload') return data.load;
  if (kind === 'iteration-delays') return { ...data.iterations, dateRange: data.dateRange };
  if (kind === 'blocked-tasks') return data.blocked;
  if (kind === 'overdue-tasks') return data.overdue;
  return {
    projectId: data.projectId,
    dataAsOf: data.dataAsOf,
    timezone: data.timezone,
    project: data.project,
    scope: data.scope,
    totals: data.totals,
  };
}
export const projectA = '00000000-0000-4000-8000-000000000010';
const projectB = '00000000-0000-4000-8000-000000000003';
const memberId = '00000000-0000-4000-8000-000000000004';
export function overview(overrides: Partial<ProjectOverview> = {}): ProjectOverview {
  const info = {
    id: projectA,
    key: 'FLOW',
    name: '协作平台',
    description: '统一研发协作与交付节奏。',
    status: 'active',
    leader: { id: '00000000-0000-4000-8000-000000000003', displayName: '林沐' },
    startDate: '2026-09-01',
    endDate: '2026-12-31',
  };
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
