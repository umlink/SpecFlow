import type { ProjectOverview } from '@/features/projects';
export type OverviewScenario = 'single' | 'team' | 'large' | 'empty';
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
export function overviewDemoData(
  scenario: OverviewScenario,
  offsets: Record<'loadOffset' | 'iterationOffset' | 'blockedOffset' | 'overdueOffset', number>,
): ProjectOverview {
  const total =
    scenario === 'empty' ? 0 : scenario === 'single' ? 1 : scenario === 'large' ? 45 : 15;
  const members = Array.from({ length: total }, (_, i) => ({
    userId: id(i + 100),
    displayName: i ? '项目成员' + (i + 1) : '演示负责人',
    activeMember: true,
    taskCount: i % 7,
    inProgress: i % 3,
    blocked: i % 2,
    overdue: 0,
  }));
  const iterations = Array.from({ length: total ? 4 : 0 }, (_, i) => ({
    id: id(i + 50),
    name: '交付迭代 ' + (i + 1),
    status: 'active',
    taskCount: 20,
    done: 12,
    due: 10,
    late: i,
    unknown: 0,
    delayRate: String(i / 10),
  }));
  const tasks = Array.from({ length: total ? 12 : 0 }, (_, i) => ({
    id: id(i + 200),
    code: 'WKT-T-' + (i + 1),
    title: '完善业务交互与边界校验 ' + (i + 1),
    status: 'blocked',
    priority: 'P1',
    assignee: { id: id(100), displayName: '演示负责人' },
    iteration: { id: id(50), name: '交付迭代 1' },
    dueDate: '2026-10-20',
    blockedReason: '等待接口联调与数据确认',
  }));
  const page = <T>(items: T[], offset: number) => ({
    items: items.slice(offset, offset + 10),
    offset,
    limit: 10,
    total: items.length,
  });
  return {
    projectId: id(1),
    dataAsOf: '2026-10-29T02:00:00Z',
    timezone: 'Asia/Shanghai',
    project: {
      id: id(1),
      key: 'WKTLINE',
      name: 'wktline专属团队',
      description: '统一研发协作，清晰呈现项目进展与待处理事项。',
      status: 'active',
      leader: { id: id(100), displayName: '演示负责人' },
      startDate: '2026-09-01',
      endDate: '2026-12-31',
    },
    scope: { iteration: null, unplanned: false, assignee: null, unassigned: false },
    dateRange: null,
    totals: {
      requirements: total ? 8 : 0,
      iterations: iterations.length,
      tasks: total ? 80 : 0,
      members: total,
      cumulativeHours: total ? '126.50' : '0',
    },
    load: page(members, offsets.loadOffset),
    iterations: page(iterations, offsets.iterationOffset),
    blocked: page(tasks, offsets.blockedOffset),
    overdue: page(tasks, offsets.overdueOffset),
  };
}
