import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { listTasks } from '@/features/tasks';
import { taskSummary, tenantA, projectA } from '@/features/tasks/task-fixtures.test-support';
import { getRequirementTaskSummary } from './api';
import { RequirementTasksCard } from './requirement-tasks-card';
vi.mock('@/features/tasks', () => ({ listTasks: vi.fn() }));
vi.mock('./api');
const id = '00000000-0000-4000-8000-000000000040';
beforeEach(() => {
  vi.mocked(getRequirementTaskSummary).mockResolvedValue({
    counts: { todo: 200, in_progress: 179, blocked: 1, done: 120, cancelled: 20 },
    dataAsOf: '2026-10-31T00:00:00Z',
  });
  vi.mocked(listTasks)
    .mockReset()
    .mockResolvedValue({
      items: [taskSummary({ requirementId: id })],
      total: 520,
      pageInfo: { nextCursor: 'more', hasMore: true },
    });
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
describe('requirement execution reference', () => {
  it('uses full server counts and a distinct bounded preview, with scoped navigation', async () => {
    mount();
    await screen.findByText('有效 500 项');
    expect(screen.getByText('已完成 120 项 · 24%')).toBeInTheDocument();
    expect(screen.getByText('已取消 20 项')).toBeInTheDocument();
    expect(listTasks).toHaveBeenCalledWith(
      tenantA,
      projectA,
      { requirementId: id },
      null,
      8,
      expect.any(AbortSignal),
    );
    expect(screen.getByRole('link', { name: /查看全部关联任务/ })).toHaveAttribute(
      'href',
      expect.stringContaining(`requirementId=${id}`),
    );
    expect(screen.getByRole('link', { name: /实现登录表单校验/ })).toHaveAttribute(
      'href',
      expect.stringContaining('returnTo='),
    );
  });
  it('does not load hidden content', () => {
    mount(false);
    expect(listTasks).not.toHaveBeenCalled();
  });
  it('does not disguise a denied preview as an empty requirement', async () => {
    vi.mocked(listTasks).mockRejectedValue(new Error('denied'));
    mount();
    await screen.findByText('关联任务加载失败', {}, { timeout: 4000 });
    expect(screen.queryByText('还没有关联任务')).not.toBeInTheDocument();
  });
});
