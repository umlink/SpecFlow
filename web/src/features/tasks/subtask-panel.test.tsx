import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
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
    getTotalSize: () => 40 + count * 44,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        size: 44,
        start: 40 + index * 44,
        end: 40 + (index + 1) * 44,
      })),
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
it('lists child tasks in the shared table without rollups or guidance', async () => {
  harness();
  const table = within(screen.getByRole('table', { name: '子任务列表' }));
  expect(await table.findByRole('link', { name: '子项' })).toBeInTheDocument();
  expect(screen.queryByText(/子任务实际|父任务直接记录|最多 100/)).not.toBeInTheDocument();
  expect(screen.queryByText(/共 \d+ 条|已全部加载/)).not.toBeInTheDocument();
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
  await screen.findByRole('link', { name: '子项' });
  expect(screen.queryByRole('button', { name: '新建子任务' })).not.toBeInTheDocument();
});
