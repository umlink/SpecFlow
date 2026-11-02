import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import * as api from './api';
import { WorkbenchPage } from './workbench-page';
import type { WorkbenchOverview } from './schemas';
import {
  fixtureTask,
  fixtureWorkbench,
  fixtureWorkbenchDefects,
  fixtureWorkbenchOverview,
  fixtureWorkbenchRecent,
  fixtureWorkbenchRecentRequirements,
  fixtureWorkbenchRecentTasks,
  fixtureWorkbenchRequirements,
  project,
  tenantA,
  tenantB,
} from './workbench-fixtures.test-support';
vi.mock('./api');
beforeEach(() => {
  vi.mocked(api.getWorkbench).mockReset().mockResolvedValue(fixtureWorkbench());
  vi.mocked(api.getWorkbenchOverview).mockReset().mockResolvedValue(fixtureWorkbenchOverview());
  vi.mocked(api.getWorkbenchRequirements)
    .mockReset()
    .mockResolvedValue(fixtureWorkbenchRequirements());
  vi.mocked(api.getWorkbenchDefects).mockReset().mockResolvedValue(fixtureWorkbenchDefects());
  vi.mocked(api.getWorkbenchRecent).mockReset().mockResolvedValue(fixtureWorkbenchRecent());
  vi.mocked(api.getWorkbenchRecentTasks)
    .mockReset()
    .mockResolvedValue(fixtureWorkbenchRecentTasks());
  vi.mocked(api.getWorkbenchRecentRequirements)
    .mockReset()
    .mockResolvedValue(fixtureWorkbenchRecentRequirements());
  vi.mocked(api.getMyTasks)
    .mockReset()
    .mockResolvedValue({
      items: [fixtureTask('远期任务')],
      total: 99,
      pageInfo: { hasMore: true, nextCursor: 'second-page' },
    });
  vi.mocked(api.getWorkItemDetail).mockReset();
});
function TaskLocationProbe() {
  const location = useLocation();
  return <p data-testid="task-location">{location.pathname + location.search}</p>;
}
function harness(tenantId = tenantA, entry = '/?wbGroup=today') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const page = (id: string) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <WorkbenchPage tenantId={id} userName="测试成员" />
        <TaskLocationProbe />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(page(tenantId));
  return { client, ...view, switchTenant: (id: string) => view.rerender(page(id)) };
}
describe('workbench presentation and scope isolation', () => {
  it('renders a completed module while the overview request is still pending', async () => {
    let resolveOverview: (value: WorkbenchOverview) => void = () => {
      throw new Error('Uninitialized deferred');
    };
    vi.mocked(api.getWorkbenchOverview).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveOverview = resolve;
        }),
    );
    harness();
    await waitFor(() => expect(api.getWorkbenchRequirements).toHaveBeenCalledOnce());
    expect(await screen.findByRole('heading', { name: '我的需求' })).toBeInTheDocument();
    await act(async () => {
      resolveOverview(fixtureWorkbenchOverview());
      await Promise.resolve();
    });
    await screen.findByText('今日待办');
  });
  it('keeps available recent items visible when one recent branch fails', async () => {
    const task = fixtureTask('最近更新的任务');
    vi.mocked(api.getWorkbenchRecentTasks).mockResolvedValue({
      timezone: 'Asia/Shanghai',
      recent: [
        {
          type: 'task',
          id: task.id,
          code: task.code,
          project: task.project,
          title: task.title,
          status: task.status,
          updatedAt: task.updatedAt,
        },
      ],
    });
    vi.mocked(api.getWorkbenchRecentRequirements).mockRejectedValue(
      new ApiError(403, serverErrorCodes.FORBIDDEN, 'Denied'),
    );
    harness();
    await screen.findByText('最近更新的任务');
    await waitFor(() => expect(screen.getByText('暂时无法访问这些内容')).toBeInTheDocument());
  });
  it('opens an available item when the overview request fails', async () => {
    vi.mocked(api.getWorkbenchOverview).mockRejectedValue(
      new ApiError(503, serverErrorCodes.DEPENDENCY_UNAVAILABLE, 'Unavailable'),
    );
    vi.mocked(api.getWorkbenchRequirements).mockResolvedValue({
      total: 1,
      selectionBasis: 'current_assignee',
      items: [
        {
          id: '01900000-0000-7000-8000-000000000010',
          code: 'FLOW-R-1',
          project,
          title: '可打开的需求',
          status: 'confirmed',
          updatedAt: '2026-10-29T01:00:00.000Z',
        },
      ],
    });
    harness();
    fireEvent.click(await screen.findByRole('button', { name: /可打开的需求/ }));
    await waitFor(() => expect(api.getWorkItemDetail).toHaveBeenCalled());
  });
  it('defaults to overdue once and keeps the chosen group after refresh', async () => {
    const { client } = harness(tenantA, '/');
    await screen.findByText('逾期修复');
    fireEvent.click(screen.getByRole('tab', { name: /今天/ }));
    await screen.findByText('今日待办');
    await act(() =>
      client.invalidateQueries({ queryKey: ['tenant', tenantA, 'workbench', 'overview'] }),
    );
    expect(screen.getByRole('tab', { name: /今天/ })).toHaveAttribute('aria-selected', 'true');
  });
  it('uses precise server totals, switches real groups and loads the full far-future list only on its entry', async () => {
    harness();
    await screen.findByText('今日待办');
    expect(screen.getByRole('tab', { name: /今天.*42/ })).toBeInTheDocument();
    expect(api.getMyTasks).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('tab', { name: /已逾期.*7/ }));
    await screen.findByText('逾期修复');
    expect(screen.queryByText('今日待办')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '查看全部' }));
    await screen.findByText('远期任务');
    expect(api.getMyTasks).toHaveBeenCalledWith(tenantA, null, 20, expect.any(AbortSignal));
    expect(screen.getByText('本页 1 项 · 共 99 项')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    await waitFor(() =>
      expect(api.getMyTasks).toHaveBeenCalledWith(
        tenantA,
        'second-page',
        20,
        expect.any(AbortSignal),
      ),
    );
    fireEvent.click(await screen.findByRole('button', { name: '返回首屏' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '返回首屏' })).toBeDisabled());
  });
  it('honors direct all-task URLs and never reuses a cursor belonging to another tenant', async () => {
    harness(tenantB, `/?view=all&wbScope=${tenantA}&wbCursor=old-tenant-cursor&wbLimit=100`);
    await screen.findByText('远期任务');
    expect(api.getMyTasks).toHaveBeenCalledWith(tenantB, null, 100, expect.any(AbortSignal));
  });
  it('replaces cached content with a permission failure on refetch', async () => {
    harness();
    await screen.findByText('今日待办');
    vi.mocked(api.getWorkbenchOverview).mockRejectedValue(
      new ApiError(403, serverErrorCodes.FORBIDDEN, 'Denied'),
    );
    fireEvent.click(screen.getByRole('button', { name: '刷新工作台' }));
    await screen.findByText('暂时无法访问这些内容');
    expect(screen.queryByText('今日待办')).not.toBeInTheDocument();
    expect(screen.queryByText('当前没有未完成任务')).not.toBeInTheDocument();
  });
  it('renders an actual empty group without manufacturing a successful task list', async () => {
    const data = fixtureWorkbench();
    data.groups.today = { count: 0, items: [] };
    vi.mocked(api.getWorkbenchOverview).mockResolvedValue({
      today: data.today,
      timezone: data.timezone,
      allTasksTotal: data.allTasksTotal,
      groups: data.groups,
    });
    harness();
    await screen.findByText('今天暂无任务');
    expect(screen.getByRole('tab', { name: /今天.*0/ })).toBeInTheDocument();
    expect(screen.queryByText('今日待办')).not.toBeInTheDocument();
    expect(api.getMyTasks).not.toHaveBeenCalled();
  });
  it('keeps delayed responses from a previous tenant out of the new page', async () => {
    let resolveOld: (value: WorkbenchOverview) => void = () => {
      throw new Error('Uninitialized deferred');
    };
    vi.mocked(api.getWorkbenchOverview)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveOld = resolve;
          }),
      )
      .mockResolvedValueOnce(fixtureWorkbenchOverview('新组织任务'));
    const view = harness();
    await waitFor(() => expect(api.getWorkbenchOverview).toHaveBeenCalledOnce());
    view.switchTenant(tenantB);
    await screen.findByText('新组织任务');
    await act(async () => {
      resolveOld(fixtureWorkbenchOverview('旧组织秘密'));
      await Promise.resolve();
    });
    expect(screen.queryByText('旧组织秘密')).not.toBeInTheDocument();
  });
  it('opens tasks directly in the shared dialog URL without loading the summary sheet', async () => {
    harness(tenantA, `/organizations/${tenantA}/workbench?wbGroup=today`);
    await screen.findByText('今日待办');
    fireEvent.click(screen.getByRole('button', { name: /今日待办/ }));
    await waitFor(() => expect(screen.getByTestId('task-location')).toHaveTextContent('taskId='));
    expect(screen.getByTestId('task-location')).toHaveTextContent(`taskProjectId=${project.id}`);
    expect(api.getWorkItemDetail).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
