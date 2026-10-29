import type { TaskDetail, TaskSummary } from './schemas';

export const tenantA = '00000000-0000-4000-8000-000000000001';
export const projectA = '00000000-0000-4000-8000-000000000010';
export const iterationA = '00000000-0000-4000-8000-000000000030';
export const taskA = '00000000-0000-4000-8000-000000000080';
export const memberA = '00000000-0000-4000-8000-000000000003';
export const memberB = '00000000-0000-4000-8000-000000000004';

export const taskSummary = (overrides: Partial<TaskSummary> = {}): TaskSummary => ({
  id: taskA,
  code: 'FLOW-T-1',
  projectId: projectA,
  title: '实现登录表单校验',
  priority: 'P1',
  assignee: { id: memberA, displayName: '林沐' },
  iterationId: iterationA,
  hasCloseSnapshot: false,
  version: 0,
  createdBy: { id: memberA, displayName: '林沐' },
  createdAt: '2026-10-28T08:00:00Z',
  updatedAt: '2026-10-29T02:00:00Z',
  status: 'todo',
  requirementId: null,
  estimateHours: '4',
  dueDate: '2026-11-05',
  ...overrides,
});
export const taskDetailFixture = (overrides: Partial<TaskDetail> = {}): TaskDetail => ({
  ...taskSummary(),
  descriptionMd: '为登录表单添加客户端校验。',
  blockedReason: null,
  ...overrides,
});
