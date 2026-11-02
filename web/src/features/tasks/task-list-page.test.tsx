import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import * as api from './api';
import { TaskListPage } from './task-list-page';
import { iterationA, memberA, projectA, taskSummary, tenantA } from './task-fixtures.test-support';

vi.mock('./api');
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 52,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        size: 52,
        start: index * 52,
      })),
    measureElement: () => undefined,
    scrollToIndex: () => undefined,
  }),
}));
vi.mock('@/features/projects', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/projects')>();
  return {
    ...actual,
    useProjectAccess: () => ({
      canManage: true,
      canWrite: true,
      userId: '00000000-0000-4000-8000-000000000003',
    }),
    projectCandidatesQuery: (tenantId: string, projectId: string, q: string, enabled: boolean) => ({
      queryKey: ['candidates', tenantId, projectId, q],
      queryFn: () =>
        Promise.resolve({
          items: [
            {
              id: '00000000-0000-4000-8000-000000000050',
              userId: memberA,
              displayName: '林沐',
              role: 'member',
              status: 'active',
              joinedAt: '2026-09-02T00:00:00Z',
            },
          ],
          total: 1,
          offset: 0,
          limit: 100,
        }),
      enabled,
      staleTime: 15000,
    }),
  };
});
vi.mock('@/features/iterations', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/iterations')>();
  return {
    ...actual,
    projectIterationsQuery: () => ({
      queryKey: ['iterations', tenantA, projectA],
      queryFn: () =>
        Promise.resolve({
          items: [
            {
              id: iterationA,
              code: 'FLOW-I-1',
              name: '迭代一',
              status: 'active',
              plannedStartDate: '2026-10-01',
              plannedEndDate: '2026-10-31',
              actualStartedAt: '2026-10-02T00:00:00Z',
              actualEndedAt: null,
              version: 0,
              currentExecution: {
                startedAt: '2026-10-02T00:00:00Z',
                endedAt: null,
                closeSeq: null,
              },
              requirementCount: 2,
              taskCount: 5,
            },
          ],
          total: 1,
          offset: 0,
          limit: 100,
        }),
      staleTime: 15000,
    }),
  };
});
beforeEach(() => {
  vi.mocked(api.listTasks)
    .mockReset()
    .mockResolvedValue({
      items: [taskSummary()],
      total: 1,
      pageInfo: { nextCursor: null, hasMore: false },
    });
});
function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{location.pathname + location.search}</p>;
}
function harness(entry: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route
            path="/organizations/:tenantId/projects/:projectId/tasks"
            element={<TaskListPage />}
          />
          <Route
            path="/organizations/:tenantId/projects/:projectId/tasks/:taskId"
            element={<p>任务详情</p>}
          />
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
describe('task list page', () => {
  it('renders rows with iteration names and navigates to the detail on click', async () => {
    harness(`/organizations/${tenantA}/projects/${projectA}/tasks`);
    await screen.findByText('实现登录表单校验');
    expect(screen.getByText('迭代一')).toBeInTheDocument();
    expect(screen.getByText(/共 1 条任务/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '打开任务 实现登录表单校验' }));
    expect(await screen.findByText('任务详情')).toBeInTheDocument();
  });
  it('expresses the code filter on the URL and re-queries', async () => {
    harness(`/organizations/${tenantA}/projects/${projectA}/tasks`);
    await screen.findByText('实现登录表单校验');
    fireEvent.change(screen.getByLabelText('按业务编码查询'), { target: { value: 'FLOW-T-1' } });
    fireEvent.click(screen.getByRole('button', { name: /查询/ }));
    await screen.findByText('实现登录表单校验');
    expect(api.listTasks).toHaveBeenLastCalledWith(
      tenantA,
      projectA,
      { code: 'FLOW-T-1' },
      null,
      30,
      expect.any(AbortSignal),
    );
  });
  it('shows a permission notice when the server denies access', async () => {
    vi.mocked(api.listTasks).mockRejectedValue(
      new ApiError(403, serverErrorCodes.FORBIDDEN, 'Denied'),
    );
    harness(`/organizations/${tenantA}/projects/${projectA}/tasks`);
    await screen.findByText('暂时无法访问这些项目');
  });
});
