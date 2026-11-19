import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/client';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import * as api from './api';
import * as workItems from '@/features/work-items/api';
import { IterationDetailPage } from './iteration-detail-page';
import {
  burndownFixture,
  releasePreviewFixture,
  iterationA,
  iterationDetailFixture,
  projectA,
  tenantA,
} from './iteration-fixtures.test-support';
import { project as projectShape } from '@/features/projects/project-fixtures.test-support';

vi.mock('./api');
vi.mock('@/features/work-items/api');
vi.mock('@/features/projects', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/projects')>();
  return {
    ...actual,
    useProjectAccess: () => ({
      canManage: true,
      canWrite: true,
      userId: '00000000-0000-4000-8000-000000000003',
    }),
    projectQuery: () => ({
      queryKey: ['project', tenantA, projectA],
      queryFn: () => Promise.resolve(projectShape()),
      staleTime: 15000,
    }),
  };
});
beforeEach(() => {
  vi.mocked(api.getIteration).mockReset().mockResolvedValue(iterationDetailFixture());
  vi.mocked(api.getIterationBurndown).mockReset().mockResolvedValue(burndownFixture());
  vi.mocked(api.listIterationHistory).mockReset().mockResolvedValue({
    items: [],
    total: 0,
  });
  vi.mocked(workItems.listAttachments).mockResolvedValue({ items: [] });
  vi.mocked(api.transitionIteration).mockReset();
  vi.mocked(api.updateIteration).mockReset();
  vi.mocked(api.updateIterationFields).mockReset();
});
function harness() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <RouterProvider
        router={createMemoryRouter(
          [
            {
              path: '/organizations/:tenantId/projects/:projectId/iterations/:iterationId',
              element: <IterationDetailPage />,
            },
          ],
          {
            initialEntries: [
              `/organizations/${tenantA}/projects/${projectA}/iterations/${iterationA}`,
            ],
          },
        )}
      />
    </QueryClientProvider>,
  );
}
describe('iteration detail page', () => {
  it('dismisses a burndown failure without changing the saved iteration and retries only the read', async () => {
    vi.mocked(api.getIterationBurndown)
      .mockRejectedValueOnce(new ApiError(400, 1005, '读取失败'))
      .mockResolvedValue(burndownFixture());
    harness();
    const feedback = await screen.findByRole('alertdialog');
    expect(feedback).toHaveTextContent('燃尽数据加载失败');
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(screen.getByText('迭代一')).toBeInTheDocument();
    expect(api.transitionIteration).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '重新加载燃尽数据' }));
    await screen.findByRole('img', { name: '任务数燃尽图：实际剩余与理想线' });
    expect(api.getIterationBurndown).toHaveBeenCalledTimes(2);
  });
  it('keeps loaded history after a next-page failure and leaves its retry reachable', async () => {
    const record = {
      id: iterationA,
      from: 'not_started' as const,
      to: 'in_development' as const,
      actor: { id: iterationA, displayName: '阶段记录执行人' },
      reasonMd: null,
      risks: null,
      createdAt: '2026-11-01T00:00:00Z',
    };
    vi.mocked(api.listIterationHistory).mockImplementation((_t, _p, _i, _signal, offset) =>
      offset === 0
        ? Promise.resolve({ items: [record], total: 2 })
        : Promise.reject(new ApiError(400, 1005, '追加失败')),
    );
    harness();
    await screen.findByText(/阶段记录执行人/);
    fireEvent.click(screen.getByRole('button', { name: '加载更多记录' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('更多阶段记录加载失败');
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(screen.getByText(/阶段记录执行人/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '加载更多记录' })).toBeEnabled();
    expect(api.transitionIteration).not.toHaveBeenCalled();
  });
  it('renders summary cards and burndown for an active iteration', async () => {
    harness();
    await screen.findByText('迭代一');
    expect(screen.getByText('需求完成')).toBeInTheDocument();
    expect(screen.getByText('1/2')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByText('按日期累计，非独占，不可跨执行段/迭代相加。')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '任务数燃尽图：实际剩余与理想线' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '进入测试中' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '进入开发中' })).not.toBeInTheDocument();
  });
  it('starts a planned iteration and disables deletion while tasks remain', async () => {
    vi.mocked(api.getIteration).mockResolvedValue(
      iterationDetailFixture({
        status: 'not_started',
        actualStartedAt: null,
        currentExecution: null,
        summary: null,
      }),
    );
    vi.mocked(api.transitionIteration).mockResolvedValue(
      iterationDetailFixture({ status: 'in_development', version: 1 }),
    );
    harness();
    await screen.findByText('迭代一');
    const remove = screen.getByRole('button', { name: '删除迭代' });
    expect(remove).toBeDisabled();
    expect(remove).toHaveAttribute('title', '迭代内仍有需求或任务；请先移出，再删除该迭代。');
    fireEvent.click(screen.getByRole('button', { name: '进入开发中' }));
    await waitFor(() => {
      expect(api.transitionIteration).toHaveBeenCalledWith(
        tenantA,
        projectA,
        iterationA,
        { version: 0, to: 'in_development' },
        expect.any(String),
      );
    });
  });
  it('requires a release-risk note and sends the exact preview hash on confirmation', async () => {
    vi.mocked(api.getIteration).mockResolvedValue(
      iterationDetailFixture({ status: 'pending_release' }),
    );
    vi.mocked(api.previewIterationRelease).mockResolvedValue(releasePreviewFixture());
    vi.mocked(api.transitionIteration).mockResolvedValue(
      iterationDetailFixture({ status: 'published', version: 1 }),
    );
    harness();
    fireEvent.click(await screen.findByRole('button', { name: '标记已发布' }));
    await screen.findByText('FLOW-T-1 · 尚未完成');
    const confirm = screen.getByRole('button', { name: '确认已发布' });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText('风险说明（必填）'), {
      target: { value: '已知风险可接受' },
    });
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(api.transitionIteration).toHaveBeenCalledWith(
        tenantA,
        projectA,
        iterationA,
        {
          version: 0,
          to: 'published',
          riskHash: 'a'.repeat(64),
          confirmRisk: true,
          reasonMd: '已知风险可接受',
        },
        expect.any(String),
      ),
    );
  });
  it('edits the title inline with the version for optimistic locking', async () => {
    vi.mocked(api.updateIterationFields).mockResolvedValue(iterationDetailFixture({ version: 1 }));
    harness();
    await screen.findByText('迭代一');
    fireEvent.click(screen.getByRole('button', { name: '编辑迭代名称' }));
    const input = screen.getByLabelText('迭代名称');
    fireEvent.change(input, { target: { value: '迭代一（调整）' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => {
      expect(api.updateIterationFields).toHaveBeenCalledWith(
        tenantA,
        projectA,
        iterationA,
        { name: '迭代一（调整）' },
        0,
      );
    });
  });
  it('saves planned dates without touching the title or goal', async () => {
    vi.mocked(api.updateIterationFields).mockResolvedValue(iterationDetailFixture({ version: 1 }));
    harness();
    await screen.findByText('迭代一');
    fireEvent.click(screen.getByRole('button', { name: '编辑计划日期' }));
    fireEvent.change(screen.getByLabelText('计划开始'), { target: { value: '2026-10-02' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => {
      expect(api.updateIterationFields).toHaveBeenCalledWith(
        tenantA,
        projectA,
        iterationA,
        { plannedStartDate: '2026-10-02', plannedEndDate: '2026-10-31' },
        0,
      );
    });
  });
  it('displays a published iteration without forward or rollback actions', async () => {
    vi.mocked(api.getIteration).mockResolvedValue(iterationDetailFixture({ status: 'published' }));
    harness();
    await screen.findByText('迭代已发布');
    expect(screen.queryByRole('button', { name: '标记已发布' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '回退迭代阶段' })).not.toBeInTheDocument();
  });
});

it('locks a pending start command so repeated clicks cannot dispatch twice', async () => {
  vi.mocked(api.getIteration).mockResolvedValue(iterationDetailFixture({ status: 'not_started' }));
  vi.mocked(api.transitionIteration).mockImplementation(() => new Promise(() => {}));
  harness();
  const start = await screen.findByRole('button', { name: '进入开发中' });
  fireEvent.click(start);
  fireEvent.click(start);
  expect(api.transitionIteration).toHaveBeenCalledTimes(1);
  expect(start).toBeDisabled();
});
