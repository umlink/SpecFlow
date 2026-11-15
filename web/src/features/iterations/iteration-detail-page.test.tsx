import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import * as api from './api';
import * as workItems from '@/features/work-items/api';
import { IterationDetailPage } from './iteration-detail-page';
import {
  burndownFixture,
  closePreviewFixture,
  closeRecordFixture,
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
  vi.mocked(api.getIterationBurndown).mockResolvedValue(burndownFixture());
  vi.mocked(api.listIterationCloses).mockResolvedValue({
    items: [],
    total: 0,
    offset: 0,
    limit: 20,
  });
  vi.mocked(workItems.listAttachments).mockResolvedValue({ items: [] });
  vi.mocked(api.startIteration).mockReset();
  vi.mocked(api.closeIteration).mockReset();
  vi.mocked(api.reopenIteration).mockReset();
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
  it('renders summary cards and burndown for an active iteration', async () => {
    harness();
    await screen.findByText('迭代一');
    expect(screen.getByText('需求完成')).toBeInTheDocument();
    expect(screen.getByText('1/2')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByText('按日期累计，非独占，不可跨执行段/迭代相加。')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '任务数燃尽图：实际剩余与理想线' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '完成迭代' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '开始迭代' })).not.toBeInTheDocument();
  });
  it('starts a planned iteration and disables deletion while tasks remain', async () => {
    vi.mocked(api.getIteration).mockResolvedValue(
      iterationDetailFixture({
        status: 'planned',
        actualStartedAt: null,
        currentExecution: null,
        summary: null,
      }),
    );
    vi.mocked(api.startIteration).mockResolvedValue(
      iterationDetailFixture({ status: 'active', version: 1 }),
    );
    harness();
    await screen.findByText('迭代一');
    const remove = screen.getByRole('button', { name: '删除迭代' });
    expect(remove).toBeDisabled();
    expect(remove).toHaveAttribute('title', '迭代内仍有需求或任务；请先移出，再删除该迭代。');
    fireEvent.click(screen.getByRole('button', { name: '开始迭代' }));
    await waitFor(() => {
      expect(api.startIteration).toHaveBeenCalledWith(
        tenantA,
        projectA,
        iterationA,
        0,
        expect.any(String),
      );
    });
  });
  it('confirms close with the previewed summary hash', async () => {
    vi.mocked(api.previewIterationClose).mockResolvedValue(closePreviewFixture());
    vi.mocked(api.closeIteration).mockResolvedValue(
      iterationDetailFixture({
        status: 'completed',
        actualEndedAt: '2026-10-29T03:00:00Z',
        version: 1,
      }),
    );
    harness();
    await screen.findByText('迭代一');
    fireEvent.click(screen.getByRole('button', { name: '完成迭代' }));
    await screen.findByText('完成迭代', { selector: '[data-slot=dialog-title]' });
    const taskLine = await screen.findByText(
      (_, element) =>
        element?.tagName === 'P' && (element.textContent ?? '').includes('任务：完成'),
    );
    expect(taskLine).toHaveTextContent('结转 2');
    fireEvent.click(screen.getByRole('button', { name: '确认完成迭代' }));
    await waitFor(() => {
      expect(api.closeIteration).toHaveBeenCalledWith(
        tenantA,
        projectA,
        iterationA,
        { version: 0, summaryHash: 'a'.repeat(64) },
        expect.any(String),
      );
    });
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
  it('offers reopen and read-only notice for a completed iteration', async () => {
    vi.mocked(api.getIteration).mockResolvedValue(
      iterationDetailFixture({
        status: 'completed',
        actualEndedAt: '2026-10-29T03:00:00Z',
        currentExecution: {
          startedAt: '2026-10-02T00:00:00Z',
          endedAt: '2026-10-29T03:00:00Z',
          closeSeq: 1,
        },
      }),
    );
    vi.mocked(api.listIterationCloses).mockResolvedValue({
      items: [],
      total: 0,
      offset: 0,
      limit: 20,
    });
    harness();
    await screen.findByText('迭代已完成');
    expect(screen.queryByRole('button', { name: '编辑名称与目标' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重开迭代' })).toBeInTheDocument();
    expect(screen.getByText('暂无关闭记录。')).toBeInTheDocument();
  });
  it('shows the snapshot dialog from the close history', async () => {
    vi.mocked(api.getIteration).mockResolvedValue(
      iterationDetailFixture({
        status: 'completed',
        currentExecution: {
          startedAt: '2026-10-02T00:00:00Z',
          endedAt: '2026-10-29T03:00:00Z',
          closeSeq: 1,
        },
      }),
    );
    vi.mocked(api.listIterationCloses).mockResolvedValue({
      items: [closeRecordFixture()],
      total: 1,
      offset: 0,
      limit: 20,
    });
    vi.mocked(api.getIterationClose).mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000080',
      closeSeq: 1,
      executionStartedAt: '2026-10-02T00:00:00Z',
      executionEndedAt: '2026-10-29T03:00:00Z',
      completedCount: 2,
      cancelledCount: 1,
      remainingCount: 2,
      requirementCount: 2,
      completedRequirementCount: 1,
      cancelledRequirementCount: 0,
      remainingRequirementCount: 1,
      estimateHours: '16.00',
      actualHours: '9.50',
      snapshot: {
        schemaVersion: 1,
        iteration: {
          id: iterationA,
          name: '迭代一',
          plannedStartDate: '2026-10-01',
          plannedEndDate: '2026-10-31',
        },
        summary: {
          taskCount: 5,
          completedCount: 2,
          cancelledCount: 1,
          remainingCount: 2,
          unestimatedCount: 1,
          requirementCount: 2,
          completedRequirementCount: 1,
          cancelledRequirementCount: 0,
          remainingRequirementCount: 1,
          requirementCompletionRate: '0.5000',
          estimateHours: '16.00',
          actualHours: '9.50',
          cancelledActualHours: '1.00',
          timeBasis: 'task_work_date_range',
          dateRange: { startDate: '2026-10-02', endDate: '2026-10-29' },
          statsAsOf: '2026-10-29T02:00:00Z',
          nonExclusive: true,
          timezone: 'Asia/Shanghai',
        },
        tasks: [
          {
            id: '00000000-0000-4000-8000-000000000011',
            title: '实现登录表单校验',
            status: 'done',
            version: 0,
            estimateHours: '4.00',
            actualHours: '3.50',
          },
        ],
        requirements: [
          {
            id: '00000000-0000-4000-8000-000000000012',
            title: '统一登录体验',
            status: 'in_progress',
            version: 0,
          },
        ],
        burndown: burndownFixture(),
      },
    });
    harness();
    await screen.findByText('迭代一');
    fireEvent.click(screen.getByRole('button', { name: /第 1 次关闭/ }));
    await screen.findByText('关闭快照（第 1 次）');
    expect(api.getIterationClose).toHaveBeenCalledWith(
      tenantA,
      projectA,
      iterationA,
      1,
      expect.any(AbortSignal),
    );
    expect(screen.getByText('实现登录表单校验')).toBeInTheDocument();
    expect(screen.getByText('统一登录体验')).toBeInTheDocument();
    expect(screen.getByText(/后续移出、重开或补记工时均不回写。/)).toBeInTheDocument();
  });
});

it('locks a pending start command so repeated clicks cannot dispatch twice', async () => {
  vi.mocked(api.getIteration).mockResolvedValue(iterationDetailFixture({ status: 'planned' }));
  vi.mocked(api.startIteration).mockImplementation(() => new Promise(() => {}));
  harness();
  const start = await screen.findByRole('button', { name: '开始迭代' });
  fireEvent.click(start);
  fireEvent.click(start);
  expect(api.startIteration).toHaveBeenCalledTimes(1);
  expect(start).toBeDisabled();
});

it('loads the next close-history page using its offset', async () => {
  vi.mocked(api.listIterationCloses)
    .mockReset()
    .mockResolvedValueOnce({
      items: [closeRecordFixture({ closeSeq: 1 })],
      total: 2,
      offset: 0,
      limit: 1,
    })
    .mockResolvedValue({
      items: [closeRecordFixture({ id: '00000000-0000-4000-8000-000000000088', closeSeq: 2 })],
      total: 2,
      offset: 1,
      limit: 1,
    });
  harness();
  fireEvent.click(await screen.findByRole('button', { name: '加载更多关闭记录' }));
  expect(await screen.findByRole('button', { name: /第 2 次关闭/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /第 1 次关闭/ })).toBeInTheDocument();
  expect(api.listIterationCloses).toHaveBeenLastCalledWith(
    tenantA,
    projectA,
    iterationA,
    expect.any(AbortSignal),
    1,
  );
});
