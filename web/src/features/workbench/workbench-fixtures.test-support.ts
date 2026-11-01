import type { MyTask, Workbench } from './schemas';
export const tenantA = '01900000-0000-7000-8000-000000000001';
export const tenantB = '01900000-0000-7000-8000-000000000002';
export const project = { id: '01900000-0000-7000-8000-000000000003', name: '真实契约测试项目' };
export function fixtureTask(title = '今日待办'): MyTask {
  return {
    id: '01900000-0000-7000-8000-000000000004',
    code: 'FLOW-T-1',
    project,
    title,
    status: 'todo',
    priority: 'P2',
    dueDate: '2026-10-29',
    updatedAt: '2026-10-29T01:00:00.000Z',
  };
}
export function fixtureWorkbench(title = '今日待办'): Workbench {
  return {
    today: '2026-10-29',
    timezone: 'Asia/Shanghai',
    allTasksTotal: 99,
    groups: {
      overdue: {
        count: 7,
        items: [
          {
            ...fixtureTask('逾期修复'),
            id: '01900000-0000-7000-8000-000000000005',
            dueDate: '2026-10-28',
          },
        ],
      },
      today: { count: 42, items: [fixtureTask(title)] },
      next7Days: { count: 9, items: [] },
      noDueDate: { count: 3, items: [] },
    },
    requirements: { total: 0, selectionBasis: 'current_assignee', items: [] },
    recent: [],
    defects: {
      assigned: { count: 0, items: [] },
      reported: { count: 0, items: [] },
      readyForRetest: { count: 0, items: [] },
      reopened: { count: 0, items: [] },
    },
  };
}
