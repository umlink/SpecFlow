import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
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
  it('does not disguise denied plans as an empty requirement', async () => {
    loadPlans.mockRejectedValue(new Error('denied'));
    mount();
    await screen.findByText('关联任务加载失败', {}, { timeout: 4000 });
    expect(screen.queryByText('还没有关联任务')).not.toBeInTheDocument();
  });
});
