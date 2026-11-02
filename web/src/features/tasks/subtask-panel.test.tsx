import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import * as api from './api';
import { SubtaskPanel } from './subtask-panel';
import {
  taskDetailFixture,
  taskSummary,
  tenantA,
  projectA,
  taskA,
} from './task-fixtures.test-support';
vi.mock('./api');
vi.mock('./task-create-dialog', () => ({ CreateTaskDialog: () => <button>新建子任务</button> }));
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 44,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({ index, size: 44, start: index * 44 })),
  }),
}));
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.listChildTasks).mockResolvedValue({
    items: [taskSummary({ title: '子项', parentTaskId: taskA })],
    total: 2,
    completed: 1,
    cancelled: 1,
    estimateHours: '2.00',
    actualHours: '3.75',
    cancelledActualHours: '1.25',
    parentActualHours: '0.50',
  });
});
function harness(parent = taskDetailFixture(), archived = false) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}
    >
      <MemoryRouter>
        <SubtaskPanel tenantId={tenantA} projectId={projectA} parent={parent} archived={archived} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
it('shows independent child progress and separates parent and cancelled hours', async () => {
  harness();
  await screen.findByText(/完成 1 \/ 1 项/);
  expect(screen.getByText('子任务实际 3.75h（含取消任务 1.25h）')).toBeInTheDocument();
  expect(screen.getByText('父任务直接记录 0.50h')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /子项/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '新建子任务' })).toBeInTheDocument();
});
it('links a child back to its parent without querying grandchildren', () => {
  harness(taskDetailFixture({ parentTaskId: taskA }));
  expect(screen.getByRole('link', { name: '返回父任务' })).toHaveAttribute(
    'href',
    `/organizations/${tenantA}/projects/${projectA}/tasks?taskId=${taskA}&taskProjectId=${projectA}`,
  );
  expect(api.listChildTasks).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: '新建子任务' })).not.toBeInTheDocument();
});
it('does not offer child creation for archived or terminal parents', async () => {
  harness(taskDetailFixture({ status: 'done' }), true);
  await screen.findByText(/完成 1 \/ 1 项/);
  expect(screen.queryByRole('button', { name: '新建子任务' })).not.toBeInTheDocument();
});
