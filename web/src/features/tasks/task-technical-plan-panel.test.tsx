import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { ApiError } from '@/lib/api/client';
import { TaskTechnicalPlanPanel } from './task-technical-plan-panel';
import { saveTechnicalPlan, taskPlanQuery } from './technical-plans.api';
import { projectA, taskA, tenantA } from './task-fixtures.test-support';
vi.mock('@/components/business/markdown-editor', () => ({
  MarkdownEditor: ({ value, onChange }: { value: string; onChange: (s: string) => void }) => (
    <textarea aria-label="技术方案正文" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock('./technical-plans.api', async (load) => {
  const actual = await load<typeof import('./technical-plans.api')>();
  return { ...actual, taskPlanQuery: vi.fn(actual.taskPlanQuery), saveTechnicalPlan: vi.fn() };
});
const plan = {
  taskId: taskA,
  taskVersion: 3,
  contextHash: 'a'.repeat(64),
  bodyMd: '# 原方案',
  status: 'ready' as const,
  revision: 1,
  updatedAt: '2026-11-10T00:00:00Z',
  updatedBy: null,
};
beforeEach(async () => {
  const actual =
    await vi.importActual<typeof import('./technical-plans.api')>('./technical-plans.api');
  vi.mocked(taskPlanQuery).mockImplementation((t, p, id) => ({
    ...actual.taskPlanQuery(t, p, id),
    queryFn: () => Promise.resolve(plan),
  }));
  vi.mocked(saveTechnicalPlan).mockReset();
});
function mount(readOnly = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <RouterProvider
        router={createMemoryRouter([
          {
            path: '/',
            element: (
              <TaskTechnicalPlanPanel
                tenantId={tenantA}
                projectId={projectA}
                taskId={taskA}
                readOnly={readOnly}
              />
            ),
          },
        ])}
      />
    </QueryClientProvider>,
  );
}
describe('single Markdown technical plan', () => {
  it('keeps the editing version and Markdown when a save conflicts', async () => {
    vi.mocked(saveTechnicalPlan).mockRejectedValue(new ApiError(409, 1007, 'Conflict'));
    mount();
    fireEvent.click(await screen.findByRole('button', { name: '编辑方案' }));
    fireEvent.change(screen.getByLabelText('技术方案正文'), { target: { value: '# 本人草稿' } });
    fireEvent.click(screen.getByRole('button', { name: '保存方案' }));
    await screen.findByText(/草稿已保留/);
    expect(screen.getByLabelText('技术方案正文')).toHaveValue('# 本人草稿');
    expect(saveTechnicalPlan).toHaveBeenCalledWith(
      tenantA,
      projectA,
      taskA,
      { bodyMd: '# 本人草稿', version: 3, contextHash: plan.contextHash },
      expect.any(String),
    );
    expect(screen.queryByLabelText('方案摘要')).not.toBeInTheDocument();
  });
  it('shows Markdown without editing controls in requirement read mode', async () => {
    mount(true);
    await screen.findByText('原方案');
    expect(screen.queryByRole('button', { name: '编辑方案' })).not.toBeInTheDocument();
  });
});
