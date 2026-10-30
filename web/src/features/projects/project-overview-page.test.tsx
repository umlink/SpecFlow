import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router';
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
  return (
    <output aria-label="当前地址">
      {useLocation().pathname}
      {useLocation().search}
    </output>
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
    const chart = screen.getByRole('img', {
      name: /待办 14,000 项，进行中 0 项，阻塞 2 项，已完成 6,000 项，已取消 1,000 项/,
    });
    expect(chart).toBeInTheDocument();
    expect(screen.getByText('共 21,002 个任务')).toBeInTheDocument();
    expect(screen.getByText('非独占统计，不同任务段不可相加。')).toBeInTheDocument();
    expect(screen.getByText('不受本周区间限制')).toBeInTheDocument();
    expect(screen.getByText('不适用')).toBeInTheDocument();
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
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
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
