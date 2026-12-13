import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/client';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import * as api from './api';
import { listRequirements } from '@/features/requirements/api';
import { requirementSummary } from '@/features/requirements/requirement-fixtures.test-support';
import * as workItems from '@/features/work-items/api';
import { IterationDetailPage } from './iteration-detail-page';
import { paths } from '@/lib/paths';
import {
  releasePreviewFixture,
  iterationA,
  iterationDetailFixture,
  projectA,
  tenantA,
} from './iteration-fixtures.test-support';
import { project as projectShape } from '@/features/projects/project-fixtures.test-support';

vi.mock('./api');
vi.mock('@/features/requirements/api');
vi.mock('@/features/work-items/api');
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => 40 + count * 44,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        size: 44,
        start: 40 + index * 44,
        end: 40 + (index + 1) * 44,
      })),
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
    projectQuery: () => ({
      queryKey: ['project', tenantA, projectA],
      queryFn: () => Promise.resolve(projectShape()),
      staleTime: 15000,
    }),
  };
});
beforeEach(() => {
  sessionStorage.clear();
  vi.mocked(listRequirements)
    .mockReset()
    .mockResolvedValue({
      items: [],
      total: 0,
      pageInfo: { hasMore: false, nextCursor: null },
    });
  vi.mocked(api.getIteration).mockReset().mockResolvedValue(iterationDetailFixture());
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
  const router = createMemoryRouter(
    [
      {
        path: '/organizations/:tenantId/projects/:projectId/iterations/:iterationId',
        element: <IterationDetailPage />,
      },
      {
        path: '/organizations/:tenantId/projects/:projectId/requirements/:requirementId',
        element: <h1>需求详情</h1>,
      },
    ],
    { initialEntries: [paths.iteration(tenantA, projectA, iterationA)] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}
describe('iteration detail page', () => {
  it('shows a scoped requirements preview with detail and filtered list links', async () => {
    const first = requirementSummary({ iterationId: iterationA });
    const remaining = Array.from({ length: 5 }, (_, index) =>
      requirementSummary({
        id: `00000000-0000-4000-8000-00000000005${index}`,
        code: `FLOW-R-${index + 2}`,
        title: `迭代需求 ${index + 2}`,
        iterationId: iterationA,
      }),
    );
    vi.mocked(listRequirements).mockResolvedValue({
      items: [first, ...remaining],
      total: 6,
      pageInfo: { hasMore: false, nextCursor: null },
    });
    const router = harness();

    const table = await screen.findByRole('table', { name: '关联需求' });
    expect(within(table).getAllByRole('row')).toHaveLength(6);
    expect(within(table).queryByText('迭代需求 6')).not.toBeInTheDocument();
    expect(within(table).getByText(first.code)).toBeInTheDocument();
    expect(within(table).getAllByText('已确认')).toHaveLength(5);
    expect(within(table).getAllByLabelText('P1 高')).toHaveLength(5);
    expect(within(table).getAllByText('林沐')).toHaveLength(5);
    expect(screen.getByRole('link', { name: '查看全部' })).toHaveAttribute(
      'href',
      `${paths.requirements(tenantA, projectA)}?iteration=${iterationA}`,
    );
    expect(listRequirements).toHaveBeenCalledWith(
      tenantA,
      projectA,
      { iterationId: iterationA },
      null,
      30,
      expect.any(AbortSignal),
    );
    fireEvent.click(within(table).getByRole('button', { name: `打开需求 ${first.title}` }));
    expect(await screen.findByRole('heading', { name: '需求详情' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(paths.requirement(tenantA, projectA, first.id));
    expect(new URLSearchParams(router.state.location.search).get('returnTo')).toBe(
      paths.iteration(tenantA, projectA, iterationA),
    );
  });

  it('reports a requirements load error and keeps retry available', async () => {
    vi.mocked(listRequirements).mockRejectedValueOnce(new Error('offline'));
    harness();
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('关联需求加载失败');
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(screen.queryByText('暂无关联需求。')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重新加载关联需求' }));
    expect(await screen.findByText('暂无关联需求。')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '查看全部' })).not.toBeInTheDocument();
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
  it('renders summary cards without loading burndown for an active iteration', async () => {
    harness();
    await screen.findByText('迭代一');
    expect(screen.getByText('需求完成')).toBeInTheDocument();
    expect(screen.getByText('1/2')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByText('按日期累计，非独占，不可跨执行段/迭代相加。')).toBeInTheDocument();
    expect(screen.queryByText('燃尽图', { exact: true })).not.toBeInTheDocument();
    expect(api.getIterationBurndown).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '进入测试中' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '进入开发中' })).not.toBeInTheDocument();
  });
  it('keeps planned actions mounted while editing and resumes them after cancel', async () => {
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
    const start = screen.getByRole('button', { name: '进入开发中' });
    const remove = screen.getByRole('button', { name: '删除迭代' });
    expect(remove).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: '编辑迭代目标' }));
    expect(screen.getByRole('button', { name: '进入开发中' })).toBe(start);
    expect(screen.getByRole('button', { name: '删除迭代' })).toBe(remove);
    expect(start).toBeDisabled();
    expect(remove).toBeDisabled();
    fireEvent.click(start);
    expect(api.transitionIteration).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '取消编辑' }));
    expect(start).toBeEnabled();
    expect(remove).toBeDisabled();
    fireEvent.click(start);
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
  it('edits the dates in the planned range and keeps actual execution visible', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 9, 1, 12));
    try {
      vi.mocked(api.updateIterationFields).mockResolvedValue(
        iterationDetailFixture({ version: 1 }),
      );
      harness();
      await screen.findByText('迭代一');
      const actualExecution = screen.getByText('实际执行', { exact: true });
      fireEvent.click(screen.getByRole('button', { name: '编辑计划日期' }));
      expect(screen.getByText('实际执行', { exact: true })).toBe(actualExecution);
      const start = screen.getByRole('button', { name: '计划开始' });
      expect(start).toHaveTextContent('2026-10-01');
      expect(screen.getByRole('button', { name: '计划结束' })).toHaveTextContent('2026-10-31');
      fireEvent.click(start);
      fireEvent.click(await screen.findByRole('button', { name: /2026年10月2日/ }));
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
    } finally {
      vi.useRealTimers();
    }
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

it('keeps a timed-out release request while the user reviews history', async () => {
  vi.mocked(api.getIteration).mockResolvedValue(
    iterationDetailFixture({ status: 'pending_release' }),
  );
  vi.mocked(api.previewIterationRelease).mockResolvedValue(releasePreviewFixture());
  vi.mocked(api.transitionIteration)
    .mockImplementationOnce(() => {
      expect(sessionStorage.length).toBe(1);
      return Promise.reject(new ApiError(408, 408, 'Timeout'));
    })
    .mockResolvedValueOnce(iterationDetailFixture({ status: 'published', version: 1 }));
  harness();
  fireEvent.click(await screen.findByRole('button', { name: '标记已发布' }));
  await screen.findByText('FLOW-T-1 · 尚未完成');
  fireEvent.change(screen.getByLabelText('风险说明（必填）'), { target: { value: '已检查' } });
  fireEvent.click(screen.getByRole('button', { name: '确认已发布' }));
  fireEvent.click(await screen.findByRole('button', { name: '知道了' }));
  fireEvent.click(screen.getByRole('button', { name: '返回核对阶段记录' }));
  fireEvent.click(await screen.findByRole('button', { name: '核对原阶段提交' }));
  fireEvent.click(await screen.findByRole('button', { name: '重试原提交' }));
  await waitFor(() => expect(api.transitionIteration).toHaveBeenCalledTimes(2));
  const calls = vi.mocked(api.transitionIteration).mock.calls;
  expect(calls[1]).toEqual(calls[0]);
});

it('reviews a timed-out ordinary advance without resubmitting it', async () => {
  vi.mocked(api.getIteration).mockResolvedValue(iterationDetailFixture({ status: 'not_started' }));
  vi.mocked(api.transitionIteration).mockRejectedValueOnce(new ApiError(408, 408, 'Timeout'));
  harness();
  fireEvent.click(await screen.findByRole('button', { name: '进入开发中' }));
  await screen.findByText('阶段提交结果待确认，请刷新核对当前阶段和操作记录。');
  vi.mocked(api.getIteration).mockResolvedValue(
    iterationDetailFixture({ status: 'in_development', version: 1 }),
  );
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  fireEvent.click(screen.getByRole('button', { name: '刷新核对阶段记录' }));
  expect(await screen.findByRole('button', { name: '进入测试中' })).toBeEnabled();
  expect(api.listIterationHistory).toHaveBeenCalledTimes(2);
  expect(api.transitionIteration).toHaveBeenCalledTimes(1);
});

it('drops a hidden note when the refreshed release preview has no risks', async () => {
  vi.mocked(api.getIteration).mockResolvedValue(
    iterationDetailFixture({ status: 'pending_release' }),
  );
  vi.mocked(api.previewIterationRelease)
    .mockReset()
    .mockResolvedValueOnce(releasePreviewFixture())
    .mockResolvedValue({
      version: 1,
      riskHash: 'b'.repeat(64),
      risks: { tasks: [], testCases: [], defects: [] },
    });
  vi.mocked(api.transitionIteration)
    .mockRejectedValueOnce(new ApiError(409, 1011, 'Context changed'))
    .mockResolvedValueOnce(iterationDetailFixture({ status: 'published', version: 2 }));
  harness();
  fireEvent.click(await screen.findByRole('button', { name: '标记已发布' }));
  fireEvent.change(await screen.findByLabelText('风险说明（必填）'), {
    target: { value: '旧说明' },
  });
  fireEvent.click(screen.getByRole('button', { name: '确认已发布' }));
  fireEvent.click(await screen.findByRole('button', { name: '知道了' }));
  await waitFor(() => expect(screen.queryByLabelText('风险说明（必填）')).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: '确认已发布' }));
  await waitFor(() => expect(api.transitionIteration).toHaveBeenCalledTimes(2));
  expect(vi.mocked(api.transitionIteration).mock.calls[1]?.[3]).toEqual({
    version: 1,
    to: 'published',
    riskHash: 'b'.repeat(64),
  });
});
