import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import * as api from './api';
import { ProjectOverviewPage } from './project-overview-page';
import { overview, projectA, projectB, tenantA } from './project-fixtures.test-support';
import type { ProjectOverview } from './schemas';
vi.mock('./api');
vi.mock('@/components/common/date-picker', () => ({
  DatePicker: ({
    ariaLabel,
    value,
    onChange,
  }: {
    ariaLabel: string;
    value: string | null;
    onChange: (value: string | null) => void;
  }) => (
    <input
      type="date"
      aria-label={ariaLabel}
      value={value ?? ''}
      onChange={(event) => onChange(event.target.value || null)}
    />
  ),
}));
beforeEach(() => {
  vi.mocked(api.getProjectOverview).mockReset().mockResolvedValue(overview());
  vi.mocked(api.getProjectOverviewWorkload).mockReset().mockResolvedValue(overview().load);
  vi.mocked(api.getProjectOverviewDelays)
    .mockReset()
    .mockResolvedValue({ ...overview().iterations, dateRange: null });
  vi.mocked(api.getProjectOverviewTasks)
    .mockReset()
    .mockImplementation((_tid, _pid, kind) => Promise.resolve(overview()[kind]));
});
function Location() {
  const location = useLocation();
  return (
    <output aria-label="当前地址">
      {location.pathname}
      {location.search}
    </output>
  );
}
function harness(search = '') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter
        initialEntries={['/organizations/' + tenantA + '/projects/' + projectA + search]}
      >
        <Link to={'/organizations/' + tenantA + '/projects/' + projectB}>切换测试项目</Link>
        <Location />
        <Routes>
          <Route
            path="/organizations/:tenantId/projects/:projectId"
            element={<ProjectOverviewPage />}
          />
          <Route path="*" element={<p>下钻目标页</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const first = { offset: 0, limit: 10 };
function members(offset: number, total = 121): ProjectOverview['load'] {
  return {
    items: Array.from({ length: Math.min(10, Math.max(0, total - offset)) }, (_, i) => ({
      userId: 'member-' + (i + offset),
      displayName: '成员' + (i + offset + 1),
      activeMember: true,
      taskCount: 1,
      inProgress: 0,
      blocked: 0,
      overdue: 0,
    })),
    total,
    offset,
    limit: 10,
  };
}
describe('independent overview modules', () => {
  it('recovers a temporary read capacity rejection without retrying other modules', async () => {
    vi.mocked(api.getProjectOverviewWorkload).mockRejectedValueOnce(
      new ApiError(429, serverErrorCodes.RATE_LIMITED, 'busy'),
    );
    harness();
    await screen.findByRole('link', { name: '查看林沐的全部任务' }, { timeout: 3000 });
    expect(api.getProjectOverviewWorkload).toHaveBeenCalledTimes(2);
    expect(api.getProjectOverview).toHaveBeenCalledTimes(1);
    expect(api.getProjectOverviewDelays).toHaveBeenCalledTimes(1);
    expect(api.getProjectOverviewTasks).toHaveBeenCalledTimes(2);
  });
  it('shows the requested information, zero workload, cumulative hours and no removed features', async () => {
    harness();
    const summary = await screen.findByRole('region', { name: '项目统计' });
    for (const name of ['需求总量', '迭代数', '任务数', '参与成员', '累计投入工时'])
      expect(within(summary).getByText(name)).toBeInTheDocument();
    expect(within(summary).getByText('28.5')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: '查看陈汐的全部任务' })).toHaveTextContent('0');
    expect(await screen.findByText('25%')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /FLOW-T-1 完善登录校验/ })).toHaveLength(2);
    for (const name of ['最近更新', '每日工时', '规则风险', '任务状态分布'])
      expect(screen.queryByRole('region', { name })).not.toBeInTheDocument();
  });
  it('restores URL scope and pages, sending only relevant parameters to each API', async () => {
    harness(
      '?iteration=' +
        projectB +
        '&assignee=me&period=month&loadOffset=10&iterationOffset=20&blockedOffset=30&overdueOffset=40&source=review',
    );
    await screen.findByRole('region', { name: '项目统计' });
    const scope = { iteration: projectB, assignee: 'me' };
    expect(api.getProjectOverview).toHaveBeenLastCalledWith(
      tenantA,
      projectA,
      scope,
      expect.any(AbortSignal),
    );
    expect(api.getProjectOverviewWorkload).toHaveBeenLastCalledWith(
      tenantA,
      projectA,
      scope,
      { offset: 10, limit: 10 },
      expect.any(AbortSignal),
    );
    expect(api.getProjectOverviewDelays).toHaveBeenLastCalledWith(
      tenantA,
      projectA,
      { ...scope, period: 'month' },
      { offset: 20, limit: 10 },
      expect.any(AbortSignal),
    );
    expect(api.getProjectOverviewTasks).toHaveBeenCalledWith(
      tenantA,
      projectA,
      'blocked',
      scope,
      { offset: 30, limit: 10 },
      expect.any(AbortSignal),
    );
    expect(api.getProjectOverviewTasks).toHaveBeenCalledWith(
      tenantA,
      projectA,
      'overdue',
      scope,
      { offset: 40, limit: 10 },
      expect.any(AbortSignal),
    );
    fireEvent.click(screen.getByRole('button', { name: /^重置$/ }));
    await waitFor(() =>
      expect(api.getProjectOverview).toHaveBeenLastCalledWith(
        tenantA,
        projectA,
        {},
        expect.any(AbortSignal),
      ),
    );
    expect(screen.getByLabelText('当前地址')).toHaveTextContent('?source=review');
  });
  it('changes only the delay request when selecting dates and preserves other pages', async () => {
    const user = userEvent.setup();
    harness('?loadOffset=10&blockedOffset=20&iterationOffset=10');
    await screen.findByText('25%');
    let resolveNext: (
      data: Awaited<ReturnType<typeof api.getProjectOverviewDelays>>,
    ) => void = () => {};
    vi.mocked(api.getProjectOverviewDelays).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveNext = resolve;
        }),
    );
    await user.click(screen.getByRole('button', { name: '时间范围' }));
    await user.click(await screen.findByRole('menuitemradio', { name: '本月' }));
    expect(screen.getByRole('region', { name: '项目统计' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '任务延期率 · 按迭代加载中' })).toBeInTheDocument();
    expect(screen.getByLabelText('当前地址')).toHaveTextContent(
      'loadOffset=10&blockedOffset=20&period=month',
    );
    expect(api.getProjectOverview).toHaveBeenCalledTimes(1);
    expect(api.getProjectOverviewWorkload).toHaveBeenCalledTimes(1);
    expect(api.getProjectOverviewTasks).toHaveBeenCalledTimes(2);
    act(() =>
      resolveNext({
        ...overview().iterations,
        dateRange: { startDate: '2026-10-01', endDate: '2026-10-29' },
      }),
    );
    await screen.findByText('本月：2026-10-01至2026-10-29');
    await screen.findByText('25%');
  });
  it('uses a checkbox for me and restores all owners when unchecked', async () => {
    harness();
    await screen.findByText('25%');
    fireEvent.click(screen.getByRole('checkbox', { name: '仅看我的' }));
    await waitFor(() =>
      expect(api.getProjectOverview).toHaveBeenLastCalledWith(
        tenantA,
        projectA,
        { assignee: 'me' },
        expect.any(AbortSignal),
      ),
    );
    expect(screen.getByRole('checkbox', { name: '仅看我的' })).toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: '仅看我的' }));
    await waitFor(() =>
      expect(api.getProjectOverview).toHaveBeenLastCalledWith(
        tenantA,
        projectA,
        {},
        expect.any(AbortSignal),
      ),
    );
    expect(screen.getByRole('checkbox', { name: '仅看我的' })).not.toBeChecked();
  });
  it('validates custom dates before refetching only the delay module', async () => {
    const user = userEvent.setup();
    harness('?period=custom&startDate=2026-10-01&endDate=2026-10-20');
    await screen.findByText('25%');
    const trigger = screen.getByRole('button', { name: '时间范围' });
    expect(trigger).toHaveTextContent('自定义：2026-10-01至2026-10-20');
    const openRange = async () => {
      await user.click(trigger);
      await user.click(await screen.findByRole('menuitemradio', { name: '自定义' }));
      return within(await screen.findByRole('dialog', { name: '自定义统计区间' }));
    };
    const cancelled = await openRange();
    fireEvent.change(cancelled.getByLabelText('结束日期'), { target: { value: '2026-10-24' } });
    await user.click(cancelled.getByRole('button', { name: '取消' }));
    expect(trigger).toHaveTextContent('自定义：2026-10-01至2026-10-20');
    expect(api.getProjectOverviewDelays).toHaveBeenCalledTimes(1);
    const dialog = await openRange();
    fireEvent.change(dialog.getByLabelText('开始日期'), { target: { value: '2025-10-01' } });
    await user.click(dialog.getByRole('button', { name: '确认' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('最多 366 天');
    expect(api.getProjectOverviewDelays).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(dialog.getByLabelText('开始日期')).toHaveValue('2025-10-01');
    fireEvent.change(dialog.getByLabelText('开始日期'), { target: { value: '2026-10-01' } });
    fireEvent.change(dialog.getByLabelText('结束日期'), { target: { value: '2026-10-25' } });
    await user.click(dialog.getByRole('button', { name: '确认' }));
    await waitFor(() =>
      expect(api.getProjectOverviewDelays).toHaveBeenLastCalledWith(
        tenantA,
        projectA,
        { period: 'custom', startDate: '2026-10-01', endDate: '2026-10-25' },
        first,
        expect.any(AbortSignal),
      ),
    );
    expect(api.getProjectOverview).toHaveBeenCalledTimes(1);
    expect(api.getProjectOverviewWorkload).toHaveBeenCalledTimes(1);
  });
  it('paginates members beyond 100 without refetching other modules', async () => {
    vi.mocked(api.getProjectOverviewWorkload).mockImplementation((_tid, _pid, _scope, page) =>
      Promise.resolve(members(page.offset)),
    );
    harness('?loadOffset=90&source=review');
    await screen.findByText('成员91');
    fireEvent.click(screen.getByRole('button', { name: '下一页成员' }));
    await screen.findByText('成员101');
    fireEvent.click(screen.getByRole('button', { name: '下一页成员' }));
    await screen.findByText('成员111');
    fireEvent.click(screen.getByRole('button', { name: '下一页成员' }));
    await screen.findByText('成员121');
    expect(screen.getByRole('button', { name: '下一页成员' })).toBeDisabled();
    expect(api.getProjectOverview).toHaveBeenCalledTimes(1);
    expect(api.getProjectOverviewDelays).toHaveBeenCalledTimes(1);
    expect(api.getProjectOverviewTasks).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText('当前地址')).toHaveTextContent('loadOffset=120&source=review');
  });
  it('recovers an out-of-range member page', async () => {
    vi.mocked(api.getProjectOverviewWorkload).mockImplementation((_tid, _pid, _scope, page) =>
      Promise.resolve(members(page.offset, 2)),
    );
    harness('?loadOffset=990&source=review');
    await screen.findByText('这一页已没有成员，请返回上一页查看。');
    fireEvent.click(screen.getByRole('button', { name: '上一页成员' }));
    await screen.findByText('成员1');
    expect(screen.getByLabelText('当前地址')).toHaveTextContent('?source=review');
  });
  it('keeps other statistics visible and reuses the page refresh after a module fails', async () => {
    vi.mocked(api.getProjectOverviewDelays).mockRejectedValueOnce(
      new ApiError(400, serverErrorCodes.FIELD_VALIDATION, 'bad date'),
    );
    harness();
    const message = await screen.findByRole('alertdialog', {
      name: '任务延期率 · 按迭代加载失败',
    });
    expect(within(message).getAllByRole('button')).toHaveLength(1);
    fireEvent.click(within(message).getByRole('button', { name: '知道了' }));
    expect(await screen.findByRole('region', { name: '项目统计' })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: '刷新概览' }));
    await screen.findByText('25%');
    expect(api.getProjectOverview).toHaveBeenCalledTimes(2);
  });
  it('shows one feedback dialog for concurrent failures after a page refresh', async () => {
    harness();
    await screen.findByText('25%');
    const failure = new ApiError(400, serverErrorCodes.FIELD_VALIDATION, 'bad range');
    vi.mocked(api.getProjectOverviewDelays).mockRejectedValueOnce(failure);
    vi.mocked(api.getProjectOverviewWorkload).mockRejectedValueOnce(failure);
    fireEvent.click(screen.getByRole('button', { name: '刷新概览' }));
    const feedback = await screen.findByRole('alertdialog', { name: '概览部分内容加载失败' });
    expect(feedback).toHaveTextContent('成员负载');
    expect(feedback).toHaveTextContent('任务延期率');
    fireEvent.click(within(feedback).getByRole('button', { name: '知道了' }));
    expect(await screen.findByRole('region', { name: '项目统计' })).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });
  it('hides all restricted data if a single module loses access', async () => {
    vi.mocked(api.getProjectOverviewWorkload).mockImplementation((_tid, _pid, _scope, page) =>
      page.offset
        ? Promise.reject(new ApiError(403, serverErrorCodes.FORBIDDEN, 'Denied'))
        : Promise.resolve(members(0)),
    );
    harness();
    await screen.findByText('成员1');
    fireEvent.click(screen.getByRole('button', { name: '下一页成员' }));
    await screen.findByText('暂时无法访问这些项目');
    expect(screen.queryByRole('region', { name: '项目统计' })).not.toBeInTheDocument();
  });
  it('does not apply a late old-project response to the new project', async () => {
    let resolveOld: ((value: ProjectOverview['load']) => void) | undefined;
    vi.mocked(api.getProjectOverviewWorkload).mockImplementation((_tid, pid, _scope, page) => {
      if (pid === projectB)
        return Promise.resolve({
          ...members(0, 1),
          items: [
            {
              ...members(0, 1).items[0],
              userId: 'new',
              displayName: '新项目成员',
              activeMember: true,
              taskCount: 0,
              inProgress: 0,
              blocked: 0,
              overdue: 0,
            },
          ],
        });
      if (page.offset)
        return new Promise((resolve) => {
          resolveOld = resolve;
        });
      return Promise.resolve(members(0));
    });
    harness();
    await screen.findByText('成员1');
    fireEvent.click(screen.getByRole('button', { name: '下一页成员' }));
    fireEvent.click(screen.getByRole('link', { name: '切换测试项目' }));
    await screen.findByText('新项目成员');
    await act(() => Promise.resolve(resolveOld?.(members(10))));
    expect(screen.queryByText('成员11')).not.toBeInTheDocument();
  });
  it('preserves task modal scope and marks missing completion history', async () => {
    const data = overview();
    vi.mocked(api.getProjectOverviewDelays).mockResolvedValue({
      ...data.iterations,
      items: data.iterations.items.map((item) => ({ ...item, unknown: 1, delayRate: null })),
      dateRange: null,
    });
    harness('?assignee=me&blockedOffset=10');
    const user = userEvent.setup();
    const iteration = await screen.findByRole('link', { name: '交付迭代：延期率暂无法计算' });
    await user.hover(iteration);
    expect(await screen.findByText('1 项缺少完成日期，暂无法计算')).toBeVisible();
    expect(
      within(screen.getByRole('region', { name: '阻塞任务列表' })).getByRole('link', {
        name: /FLOW-T-1/,
      }),
    ).toHaveAttribute(
      'href',
      '/organizations/' +
        tenantA +
        '/projects/' +
        projectA +
        '?assignee=me&blockedOffset=10&taskId=00000000-0000-4000-8000-000000000011&taskProjectId=' +
        projectA,
    );
  });
});
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => 40 + count * 64,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        size: 64,
        start: 40 + index * 64,
        end: 40 + (index + 1) * 64,
      })),
  }),
}));
