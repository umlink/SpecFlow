import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { requirementPlansQuery } from '@/features/tasks';
import { tenantA, projectA } from '@/features/tasks/task-fixtures.test-support';
import { getRequirementTaskSummary } from './api';
import { RequirementTasksCard } from './requirement-tasks-card';
vi.mock('@/features/tasks', async (load) => {
  const actual = await load<typeof import('@/features/tasks')>();
  return { ...actual, requirementPlansQuery: vi.fn(actual.requirementPlansQuery) };
});
vi.mock('./api');
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 44,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        size: 44,
        start: index * 44,
      })),
    measureElement: () => undefined,
    scrollToIndex: () => undefined,
  }),
}));
const id = '00000000-0000-4000-8000-000000000040';
const loadPlans = vi.fn();
beforeEach(async () => {
  vi.mocked(getRequirementTaskSummary).mockResolvedValue({
    counts: { todo: 200, in_progress: 179, blocked: 1, done: 120, cancelled: 20 },
    dataAsOf: '2026-10-31T00:00:00Z',
  });
  loadPlans.mockReset().mockResolvedValue({
    items: [],
    total: 520,
    missing: 400,
    pageInfo: { hasMore: false, nextCursor: null },
  });
  const actual = await vi.importActual<typeof import('@/features/tasks')>('@/features/tasks');
  vi.mocked(requirementPlansQuery).mockImplementation((tenant, project, requirement) => ({
    ...actual.requirementPlansQuery(tenant, project, requirement),
    queryFn: loadPlans,
  }));
});
function mount(enabled = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <RequirementTasksCard
          tenantId={tenantA}
          projectId={projectA}
          requirementId={id}
          enabled={enabled}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
describe('requirement task plan aggregation', () => {
  it('uses full task counts, scoped navigation and plan counts', async () => {
    mount();
    await screen.findByText('有效 500 项');
    expect(screen.getByText('已完成 120 项 · 24%')).toBeInTheDocument();
    expect(screen.getByText('已取消 20 项')).toBeInTheDocument();
    expect(screen.getByText(/方案未生成 400 项/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /查看全部关联任务/ })).toHaveAttribute(
      'href',
      expect.stringContaining(`requirementId=${id}`),
    );
  });
  it('does not load hidden content', () => {
    mount(false);
    expect(loadPlans).not.toHaveBeenCalled();
  });
  it.each([403, 404, 500])('masks cached tasks only after access loss (%s)', async (status) => {
    loadPlans
      .mockResolvedValueOnce({
        items: [
          {
            id: '00000000-0000-4000-8000-000000000041',
            code: 'TASK-1',
            title: '受限任务标题',
            status: 'todo',
            assignee: null,
            plan: { status: 'missing', revision: 0, updatedAt: null, updatedBy: null },
          },
        ],
        total: 2,
        missing: 2,
        pageInfo: { hasMore: true, nextCursor: 'next' },
      })
      .mockRejectedValue(new ApiError(status, serverErrorCodes.FORBIDDEN, '读取未完成'));
    mount();
    await screen.findByText('受限任务标题');
    fireEvent.click(screen.getByRole('button', { name: '加载更多任务方案' }));
    const feedback = await screen.findByRole(
      'alertdialog',
      { name: '关联任务加载失败' },
      { timeout: 4000 },
    );
    fireEvent.click(within(feedback).getByRole('button', { name: '知道了' }));
    if (status === 500) {
      expect(screen.getByText('受限任务标题')).toBeInTheDocument();
      expect(screen.getByText('有效 500 项')).toBeInTheDocument();
    } else {
      expect(screen.queryByText('受限任务标题')).not.toBeInTheDocument();
      expect(screen.queryByText('有效 500 项')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: '查看 TASK-1 技术方案' }),
      ).not.toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: '重新加载任务' })).toBeInTheDocument();
  });
  it('does not disguise denied plans as an empty requirement', async () => {
    loadPlans.mockRejectedValue(new Error('denied'));
    mount();
    await screen.findByText('关联任务加载失败', {}, { timeout: 4000 });
    expect(screen.queryByText('还没有关联任务')).not.toBeInTheDocument();
  });
});
