import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import * as api from './api';
import { ProjectOverviewPage } from './project-overview-page';
import { dashboard, projectA, projectB, tenantA } from './project-fixtures.test-support';
import type { ProjectDashboard } from './schemas';

vi.mock('./api');
beforeEach(() => {
  vi.mocked(api.getProjectDashboard).mockReset().mockResolvedValue(dashboard());
});

function Location() {
  const navigate = useNavigate();
  return (
    <>
      <button onClick={() => void navigate(-1)}>测试返回</button>
      <output aria-label="当前地址">
        {useLocation().pathname}
        {useLocation().search}
      </output>
    </>
  );
}
function harness(search = '') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/organizations/${tenantA}/projects/${projectA}${search}`]}>
        <Link to={`/organizations/${tenantA}/projects/${projectB}`}>切换测试项目</Link>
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
function membersPage(offset: number, total = 31): ProjectDashboard {
  const items = Array.from({ length: Math.min(15, Math.max(total - offset, 0)) }, (_, index) => ({
    userId: `00000000-0000-4000-8000-${String(offset + index + 100).padStart(12, '0')}`,
    displayName: `成员${offset + index + 1}`,
    taskCount: offset + index + 1,
    unestimatedTaskCount: 0,
    estimateHours: '12.50',
  }));
  return dashboard({
    load: { basis: 'current_project_unfinished_tasks', items, offset, total, limit: 15 },
  });
}

describe('project overview', () => {
  it('restores the URL scope, resolves me for drilldowns, and resets scope and member pagination together', async () => {
    const iteration = projectB,
      userId = '00000000-0000-4000-8000-000000000003';
    vi.mocked(api.getProjectDashboard).mockResolvedValue(
      dashboard({
        scope: {
          iteration: { id: iteration, name: '交付迭代' },
          unplanned: false,
          assignee: { id: userId, displayName: '林沐' },
          unassigned: false,
        },
      }),
    );
    harness(`?iteration=${iteration}&assignee=me&period=month&loadOffset=15&source=review`);
    const status = await screen.findByRole('region', { name: '任务状态分布' });
    expect(api.getProjectDashboard).toHaveBeenLastCalledWith(
      tenantA,
      projectA,
      { offset: 15, limit: 15, period: 'month', iteration, assignee: 'me' },
      expect.any(AbortSignal),
    );
    expect(within(status).getByRole('link', { name: /^查看阻塞任务/ })).toHaveAttribute(
      'href',
      `/organizations/${tenantA}/projects/${projectA}/tasks?iteration=${iteration}&assignee=${userId}&status=blocked`,
    );
    expect(
      within(screen.getByRole('region', { name: '规则风险' })).getByRole('link', {
        name: /全部风险/,
      }),
    ).toHaveAttribute(
      'href',
      `/organizations/${tenantA}/projects/${projectA}/risks?iteration=${iteration}&assignee=${userId}`,
    );
    expect(screen.queryByRole('link', { name: '查看工时明细' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^重置$/ }));
    await waitFor(() =>
      expect(api.getProjectDashboard).toHaveBeenLastCalledWith(
        tenantA,
        projectA,
        { offset: 0, limit: 15 },
        expect.any(AbortSignal),
      ),
    );
    expect(screen.getByLabelText('当前地址')).toHaveTextContent('?source=review');
  });
  it('applies presets immediately and clears pagination without retaining old-scope statistics', async () => {
    const user = userEvent.setup();
    harness('?loadOffset=15');
    await screen.findByRole('region', { name: '项目统计' });
    let resolveNext: (value: ProjectDashboard) => void = () => {};
    vi.mocked(api.getProjectDashboard).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveNext = resolve;
        }),
    );
    await user.click(screen.getByRole('button', { name: '时间范围' }));
    await user.click(await screen.findByRole('menuitemradio', { name: '本月' }));
    expect(screen.queryByRole('region', { name: '项目统计' })).not.toBeInTheDocument();
    expect(screen.getByRole('status', { name: '正在加载项目概览' })).toBeInTheDocument();
    expect(screen.getByLabelText('当前地址')).toHaveTextContent('?period=month');
    act(() => resolveNext(dashboard()));
    await screen.findByRole('region', { name: '项目统计' });
    fireEvent.click(screen.getByRole('button', { name: '仅看我的' }));
    await waitFor(() =>
      expect(api.getProjectDashboard).toHaveBeenLastCalledWith(
        tenantA,
        projectA,
        { offset: 0, limit: 15, period: 'month', assignee: 'me' },
        expect.any(AbortSignal),
      ),
    );
  });
  it('requires a valid custom range before applying it and preserves unrelated URL parameters', async () => {
    harness('?period=custom&startDate=2026-10-01&endDate=2026-10-20&source=review');
    await screen.findByRole('region', { name: '项目统计' });
    fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: '2026-09-30' } });
    fireEvent.click(screen.getByRole('button', { name: '应用时间' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('最多 366 天');
    expect(api.getProjectDashboard).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: '2026-10-25' } });
    fireEvent.click(screen.getByRole('button', { name: '应用时间' }));
    await waitFor(() =>
      expect(api.getProjectDashboard).toHaveBeenLastCalledWith(
        tenantA,
        projectA,
        { offset: 0, limit: 15, period: 'custom', startDate: '2026-10-01', endDate: '2026-10-25' },
        expect.any(AbortSignal),
      ),
    );
    expect(screen.getByLabelText('当前地址')).toHaveTextContent('source=review');
  });
  it('keeps server completion, all five status counts, weekly and cumulative scopes', async () => {
    vi.mocked(api.getProjectDashboard).mockResolvedValue(
      dashboard({
        statusDistribution: {
          todo: 14000,
          in_progress: 0,
          blocked: 2,
          done: 6000,
          cancelled: 1000,
        },
        completion: { done: 6000, effective: 20002, cancelled: 1000, rate: '0.3000' },
      }),
    );
    harness();
    const summary = await screen.findByRole('region', { name: '项目统计' });
    expect(within(summary).getByRole('button', { name: /任务完成率/ })).toHaveAccessibleName(
      /任务完成率.*\b30\s*%/,
    );
    expect(within(summary).getByText('已完成 6,000 / 有效 20,002')).toBeInTheDocument();
    const chart = screen.getByRole('group', {
      name: /待办 14,000 项，进行中 0 项，阻塞 2 项，已完成 6,000 项，已取消 1,000 项/,
    });
    expect(chart).toBeInTheDocument();
    expect(screen.getByText('共 21,002 个任务')).toBeInTheDocument();
    expect(screen.getByText(/总工时 = 任务工时/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('查看所选任务累计投入与偏差'));
    expect(screen.getByText(/整个生命周期投入，不受时间范围限制/)).toBeInTheDocument();
    expect(screen.getByText('不适用')).toBeInTheDocument();
  });
  it('opens all five status lists including zero counts and returns to the original member page', async () => {
    vi.mocked(api.getProjectDashboard).mockResolvedValue(
      dashboard({
        statusDistribution: { todo: 4, in_progress: 0, blocked: 1, done: 3, cancelled: 2 },
      }),
    );
    harness('?loadOffset=15&source=review');
    const status = await screen.findByRole('region', { name: '任务状态分布' });
    const base = `/organizations/${tenantA}/projects/${projectA}/tasks`;
    for (const [label, value] of Object.entries({
      待办: 'todo',
      进行中: 'in_progress',
      阻塞: 'blocked',
      已完成: 'done',
      已取消: 'cancelled',
    })) {
      expect(
        within(status).getByRole('link', { name: new RegExp(`^查看${label}任务`) }),
      ).toHaveAttribute('href', `${base}?status=${value}`);
    }
    fireEvent.click(within(status).getByRole('link', { name: /^查看阻塞任务/ }));
    expect(screen.getByLabelText('当前地址')).toHaveTextContent(`${base}?status=blocked`);
    fireEvent.click(screen.getByRole('button', { name: '测试返回' }));
    await screen.findByRole('region', { name: '成员负载' });
    expect(screen.getByLabelText('当前地址')).toHaveTextContent('loadOffset=15&source=review');
  });
  it('labels member navigation as all tasks and preserves the unassigned filter', async () => {
    harness();
    const load = await screen.findByRole('region', { name: '成员负载' });
    const base = `/organizations/${tenantA}/projects/${projectA}/tasks`;
    expect(within(load).getByRole('link', { name: '查看林沐的全部任务' })).toHaveAttribute(
      'href',
      `${base}?assignee=00000000-0000-4000-8000-000000000003`,
    );
    expect(within(load).getByRole('link', { name: '查看未分配的全部任务' })).toHaveAttribute(
      'href',
      `${base}?assignee=unassigned`,
    );
    expect(within(load).getAllByText('全部任务')).toHaveLength(2);
  });
  it('routes risk subjects by type and recent updates to their real details', async () => {
    const risk = dashboard().risks.preview[0];
    if (!risk) throw new Error('Missing fixture');
    vi.mocked(api.getProjectDashboard).mockResolvedValue(
      dashboard({
        risks: {
          total: 4,
          counts: { overdue: 1 },
          preview: [
            risk,
            {
              ...risk,
              type: 'requirement_without_tasks',
              subject: { id: projectB, title: '没有任务的需求', type: 'requirement' },
            },
            {
              ...risk,
              type: 'overload',
              subject: { id: projectB, title: '林沐任务过载', type: 'user' },
            },
            {
              ...risk,
              type: 'project_due',
              subject: { id: projectA, title: '项目到期', type: 'project' },
            },
          ],
        },
        recent: [
          {
            type: 'requirement',
            id: projectB,
            title: '近期需求',
            status: 'draft',
            updatedAt: '2026-10-29T01:00:00Z',
          },
        ],
      }),
    );
    harness();
    const risks = await screen.findByRole('region', { name: '规则风险' });
    const base = `/organizations/${tenantA}/projects/${projectA}`;
    expect(within(risks).getByRole('link', { name: '完善登录校验' })).toHaveAttribute(
      'href',
      `${base}?taskId=00000000-0000-4000-8000-000000000011&taskProjectId=${projectA}`,
    );
    expect(within(risks).getByRole('link', { name: '没有任务的需求' })).toHaveAttribute(
      'href',
      `${base}/requirements/${projectB}`,
    );
    expect(within(risks).getByRole('link', { name: '林沐任务过载' })).toHaveAttribute(
      'href',
      `${base}/risks?type=overload`,
    );
    expect(within(risks).getByRole('link', { name: '项目到期' })).toHaveAttribute(
      'href',
      `${base}/risks?type=project_due`,
    );
    expect(within(risks).getByRole('link', { name: '逾期任务' })).toHaveAttribute(
      'href',
      `${base}/risks?type=overdue`,
    );
    expect(
      within(screen.getByRole('region', { name: '最近更新' })).getByRole('link', {
        name: '近期需求',
      }),
    ).toHaveAttribute('href', `${base}/requirements/${projectB}`);
  });
  it('keeps the week start and caps the time drilldown at the snapshot tenant date', async () => {
    vi.mocked(api.getProjectDashboard).mockResolvedValue(
      dashboard({ dataAsOf: '2026-10-28T16:30:00Z' }),
    );
    harness();
    const time = await screen.findByRole('region', { name: '区间工时' });
    expect(within(time).getByRole('link', { name: '查看工时明细' })).toHaveAttribute(
      'href',
      `/organizations/${tenantA}/projects/${projectA}/time?startDate=2026-10-26&endDate=2026-10-29`,
    );
  });
  it('rebuilds drilldown links for the selected project', async () => {
    vi.mocked(api.getProjectDashboard).mockImplementation((_tid, pid) =>
      Promise.resolve(dashboard({ projectId: pid })),
    );
    harness();
    await screen.findByRole('region', { name: '任务状态分布' });
    fireEvent.click(screen.getByRole('link', { name: '切换测试项目' }));
    const status = await screen.findByRole('region', { name: '任务状态分布' });
    expect(within(status).getByRole('link', { name: /^查看待办任务/ })).toHaveAttribute(
      'href',
      `/organizations/${tenantA}/projects/${projectB}/tasks?status=todo`,
    );
  });
  it('paginates beyond 100 members, preserves other URL parameters and loads the requested page', async () => {
    vi.mocked(api.getProjectDashboard).mockImplementation((_tenantId, _projectId, page) =>
      Promise.resolve(membersPage(page.offset, 121)),
    );
    harness('?loadOffset=90&source=review');
    await screen.findByText('成员91');
    expect(screen.getByText('显示 91–105 / 121 人')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '下一页成员' }));
    await screen.findByText('成员106');
    expect(screen.getByLabelText('当前地址')).toHaveTextContent('loadOffset=105&source=review');
    expect(api.getProjectDashboard).toHaveBeenLastCalledWith(
      tenantA,
      projectA,
      { offset: 105, limit: 15 },
      expect.any(AbortSignal),
    );
    fireEvent.click(screen.getByRole('button', { name: '下一页成员' }));
    await screen.findByText('成员121');
    expect(screen.getByRole('button', { name: '下一页成员' })).toBeDisabled();
    expect(screen.queryByText('成员106', { exact: true })).not.toBeInTheDocument();
  });
  it('does not retain paginated members or late responses when switching projects', async () => {
    let resolveOldPage: ((value: ProjectDashboard) => void) | undefined;
    vi.mocked(api.getProjectDashboard).mockImplementation((_tenantId, projectId, page) => {
      if (projectId === projectB)
        return Promise.resolve(
          dashboard({
            projectId: projectB,
            load: {
              ...membersPage(0, 1).load,
              items: [
                {
                  userId: 'member-new',
                  displayName: '新项目成员',
                  taskCount: 1,
                  unestimatedTaskCount: 0,
                  estimateHours: '1',
                },
              ],
            },
          }),
        );
      if (page.offset === 15)
        return new Promise((resolve) => {
          resolveOldPage = resolve;
        });
      return Promise.resolve(membersPage(0));
    });
    harness();
    await screen.findByText('成员1');
    fireEvent.click(screen.getByRole('button', { name: '下一页成员' }));
    await screen.findByText('正在加载成员…');
    expect(screen.getByRole('button', { name: '下一页成员' })).toBeDisabled();
    fireEvent.click(screen.getByRole('link', { name: '切换测试项目' }));
    await screen.findByText('新项目成员');
    await act(() => Promise.resolve(resolveOldPage?.(membersPage(15))));
    expect(screen.queryByText('成员1', { exact: true })).not.toBeInTheDocument();
    expect(screen.queryByText('成员16', { exact: true })).not.toBeInTheDocument();
    expect(screen.getByLabelText('当前地址')).not.toHaveTextContent('loadOffset');
  });
  it('removes previous content when a page request loses access', async () => {
    vi.mocked(api.getProjectDashboard).mockImplementation((_tenantId, _projectId, page) => {
      if (page.offset > 0)
        return Promise.reject(new ApiError(403, serverErrorCodes.FORBIDDEN, 'Denied'));
      return Promise.resolve(membersPage(0));
    });
    harness();
    await screen.findByText('成员1');
    fireEvent.click(screen.getByRole('button', { name: '下一页成员' }));
    await screen.findByText('暂时无法访问这些项目');
    expect(screen.queryByRole('region', { name: '成员负载' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: '项目统计' })).not.toBeInTheDocument();
  });
  it('renders an empty project without invented chart bars and recovers from an out-of-range member page', async () => {
    const empty = dashboard({
      statusDistribution: {},
      completion: { done: 0, effective: 0, cancelled: 0, rate: '0' },
      load: {
        basis: 'current_project_unfinished_tasks',
        items: [],
        offset: 0,
        limit: 15,
        total: 0,
      },
      risks: { total: 0, counts: {}, preview: [] },
      recent: [],
    });
    vi.mocked(api.getProjectDashboard).mockResolvedValue(empty);
    const view = harness('?loadOffset=NaN');
    const summary = await screen.findByRole('region', { name: '项目统计' });
    expect(within(summary).getByRole('button', { name: /任务完成率/ })).toHaveAccessibleName(
      /任务完成率.*\b0\s*%/,
    );
    expect(screen.queryByRole('group', { name: /待办.*项，进行中/ })).not.toBeInTheDocument();
    expect(screen.getByText('当前没有未完成任务，成员负载为空。')).toBeInTheDocument();
    view.unmount();
    vi.mocked(api.getProjectDashboard).mockImplementation((_tenantId, _projectId, page) =>
      Promise.resolve(membersPage(page.offset, 2)),
    );
    harness('?loadOffset=90');
    await screen.findByText('这一页已没有成员负载，请返回上一页查看。');
    fireEvent.click(screen.getByRole('button', { name: '上一页成员' }));
    await screen.findByText('成员1');
    await waitFor(() =>
      expect(screen.getByLabelText('当前地址')).not.toHaveTextContent('loadOffset'),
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
