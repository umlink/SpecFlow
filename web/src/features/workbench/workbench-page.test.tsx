import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import * as api from './api';
import { WorkbenchPage } from './workbench-page';
import type { WorkbenchOverview, WorkbenchRequirements } from './schemas';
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
// jsdom has no viewport geometry; render the loaded rows while testing real table interactions.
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
beforeEach(() => {
  localStorage.removeItem('krflow:workbench-tasks:columns');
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
    .mockImplementation((_tenantId, _cursor, _limit, group) => {
      const workbench = fixtureWorkbench();
      if (group) {
        const { items, count } = workbench.groups[group];
        return Promise.resolve({
          items,
          total: count,
          pageInfo: { hasMore: false, nextCursor: null },
        });
      }
      return Promise.resolve({
        items: [fixtureTask('远期任务')],
        total: workbench.allTasksTotal,
        pageInfo: { hasMore: true, nextCursor: 'second-page' },
      });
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
function assignedRequirement(): WorkbenchRequirements {
  return {
    total: 1,
    selectionBasis: 'current_assignee',
    items: [
      {
        id: '01900000-0000-7000-8000-000000000010',
        code: 'FLOW-R-1',
        project,
        title: '负责的产品需求',
        status: 'confirmed',
        updatedAt: '2026-11-04T00:00:00.000Z',
      },
    ],
  };
}
describe('workbench presentation and scope isolation', () => {
  it('switches independent modules through icon tabs and hides requirements without data', async () => {
    const { client } = harness();
    await screen.findByText('今日待办');
    const tabs = within(screen.getByRole('tablist', { name: '工作台模块' }));
    expect(tabs.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      '我的任务',
      '我的缺陷',
      '最近动态',
    ]);
    vi.mocked(api.getWorkbenchRequirements).mockResolvedValue(assignedRequirement());
    await act(() =>
      client.invalidateQueries({ queryKey: ['tenant', tenantA, 'workbench', 'requirements'] }),
    );
    await screen.findByRole('tab', { name: '我的需求' });
    expect(tabs.getAllByRole('tab').every((tab) => tab.querySelector('svg'))).toBe(true);
    fireEvent.click(tabs.getByRole('tab', { name: '我的需求' }));
    await screen.findByRole('table', { name: '我的需求列表' });
    await screen.findByText('负责的产品需求');
    expect(screen.queryByText('今日待办')).not.toBeInTheDocument();
    vi.mocked(api.getWorkbenchRequirements).mockResolvedValue(fixtureWorkbenchRequirements());
    await act(() =>
      client.invalidateQueries({ queryKey: ['tenant', tenantA, 'workbench', 'requirements'] }),
    );
    await screen.findByText('今日待办');
    expect(tabs.queryByRole('tab', { name: '我的需求' })).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId('task-location')).not.toHaveTextContent('wbSection='),
    );
    expect(api.getWorkbenchDefects).not.toHaveBeenCalled();
    expect(api.getWorkbenchRecentTasks).not.toHaveBeenCalled();
    fireEvent.click(tabs.getByRole('tab', { name: '我的缺陷' }));
    await screen.findByRole('table', { name: '我的缺陷列表' });
    await screen.findByText(/待我回归/);
    expect(screen.queryByText('今日待办')).not.toBeInTheDocument();
    fireEvent.click(tabs.getByRole('tab', { name: '最近动态' }));
    await screen.findByRole('table', { name: '最近动态列表' });
    await screen.findByText('还没有最近动态');
    expect(screen.getByTestId('task-location')).toHaveTextContent('wbSection=recent');
  });
  it('keeps requirements failures visible for retry instead of treating them as empty data', async () => {
    vi.mocked(api.getWorkbenchRequirements).mockRejectedValue(
      new ApiError(403, serverErrorCodes.FORBIDDEN, 'Denied'),
    );
    harness();
    fireEvent.click(await screen.findByRole('tab', { name: '我的需求' }));
    expect(await screen.findByText('暂时无法访问这些内容')).toBeInTheDocument();
  });
  it('deduplicates defects across attention groups and keeps the detail link', async () => {
    const item = {
      id: '01900000-0000-7000-8000-000000000020',
      code: 'FLOW-D-1',
      project,
      title: '重复分组的缺陷',
      status: 'reported' as const,
      severity: 'high',
      updatedAt: '2026-11-04T00:00:00.000Z',
    };
    vi.mocked(api.getWorkbenchDefects).mockResolvedValue({
      ...fixtureWorkbenchDefects(),
      assigned: { count: 1, items: [item] },
      reported: { count: 1, items: [item] },
    });
    harness();
    fireEvent.click(screen.getByRole('tab', { name: '我的缺陷' }));
    const table = await screen.findByRole('table', { name: '我的缺陷列表' });
    const detail = await within(table).findByRole('link', { name: item.title });
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    expect(within(table).getByText('我负责的、我提交的')).toBeInTheDocument();
    expect(detail).toHaveAttribute(
      'href',
      `/organizations/${tenantA}/projects/${project.id}/defects?defectId=${item.id}&defectProjectId=${project.id}`,
    );
  });
  it('changes page size through the table, clears the old cursor and keeps controls for empty results', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getMyTasks).mockResolvedValue({
      items: [],
      total: 0,
      pageInfo: { hasMore: false, nextCursor: null },
    });
    harness(tenantA, `/?view=all&wbScope=${tenantA}&wbCursor=second-page&wbLimit=20`);
    await screen.findByText('当前没有未完成任务');
    expect(screen.queryByRole('button', { name: '显示列' })).not.toBeInTheDocument();
    const pageSize = screen.getByRole('button', { name: '全部未完成任务列表每页数量' });
    await waitFor(() => expect(pageSize).toBeEnabled());
    await user.click(pageSize);
    await user.click(await screen.findByRole('menuitemradio', { name: '每页 30 项' }));
    await waitFor(() =>
      expect(api.getMyTasks).toHaveBeenLastCalledWith(
        tenantA,
        null,
        30,
        null,
        expect.any(AbortSignal),
      ),
    );
    expect(screen.getByTestId('task-location')).toHaveTextContent('wbLimit=30');
    expect(screen.getByTestId('task-location')).not.toHaveTextContent('wbCursor=');
    expect(screen.getByRole('button', { name: '返回首屏' })).toBeDisabled();
  });
  it('uses bordered shared tables and preserves column preferences across task views', async () => {
    harness();
    const table = await screen.findByRole('table', { name: '今天任务列表' });
    expect(screen.queryByRole('heading', { name: '今天任务列表' })).not.toBeInTheDocument();
    const headers = within(table).getAllByRole('columnheader');
    expect(headers.map((header) => header.textContent)).toEqual([
      '编码',
      '任务',
      '项目',
      '状态',
      '优先级',
      '截止日期',
    ]);
    expect(headers[1]).toHaveClass('border-r');
    expect(await within(table).findByText('真实契约测试项目')).toBeInTheDocument();
    expect(screen.queryByText('已全部加载')).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('separator', { name: '调整项目列宽' }), {
      key: 'ArrowRight',
    });
    fireEvent.click(screen.getByRole('tab', { name: /已逾期/ }));
    await screen.findByRole('table', { name: '已逾期任务列表' });
    expect(screen.queryByRole('heading', { name: '已逾期任务列表' })).not.toBeInTheDocument();
    expect(screen.getByRole('separator', { name: '调整项目列宽' })).toHaveAttribute(
      'aria-valuenow',
      '196',
    );
    fireEvent.click(screen.getByRole('tab', { name: /^全部/ }));
    const all = await screen.findByRole('table', { name: '全部未完成任务列表' });
    expect(screen.queryByRole('heading', { name: '全部未完成任务列表' })).not.toBeInTheDocument();
    expect(within(all).getAllByRole('columnheader')[1]).toHaveClass('border-r');
    expect(screen.getByRole('separator', { name: '调整项目列宽' })).toHaveAttribute(
      'aria-valuenow',
      '196',
    );
    expect(await screen.findByRole('button', { name: '下一页' })).toBeEnabled();
    expect(screen.queryByText('已全部加载')).not.toBeInTheDocument();
  });
  it('renders a completed module while the overview request is still pending', async () => {
    vi.mocked(api.getWorkbenchRequirements).mockResolvedValue(assignedRequirement());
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
    const loadingTable = screen.getByRole('table', { name: '任务列表' });
    expect(loadingTable).toHaveAttribute('aria-busy', 'true');
    expect(within(loadingTable).getByText('截止日期')).toBeInTheDocument();
    await waitFor(() => expect(api.getWorkbenchRequirements).toHaveBeenCalledOnce());
    fireEvent.click(await screen.findByRole('tab', { name: '我的需求' }));
    const requirements = await screen.findByRole('table', { name: '我的需求列表' });
    expect(await within(requirements).findByText('负责的产品需求')).toBeInTheDocument();
    await act(async () => {
      resolveOverview(fixtureWorkbenchOverview());
      await Promise.resolve();
    });
    fireEvent.click(screen.getByRole('tab', { name: '我的任务' }));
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
    fireEvent.click(screen.getByRole('tab', { name: '最近动态' }));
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
    fireEvent.click(await screen.findByRole('tab', { name: '我的需求' }));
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
    expect(api.getMyTasks).toHaveBeenCalledExactlyOnceWith(
      tenantA,
      null,
      15,
      'today',
      expect.any(AbortSignal),
    );
    fireEvent.click(screen.getByRole('tab', { name: /已逾期.*7/ }));
    await screen.findByText('逾期修复');
    expect(screen.queryByText('今日待办')).not.toBeInTheDocument();
    expect(api.getMyTasks).toHaveBeenLastCalledWith(
      tenantA,
      null,
      15,
      'overdue',
      expect.any(AbortSignal),
    );
    fireEvent.click(screen.getByRole('tab', { name: /^全部/ }));
    await screen.findByText('远期任务');
    expect(api.getMyTasks).toHaveBeenLastCalledWith(
      tenantA,
      null,
      20,
      null,
      expect.any(AbortSignal),
    );
    expect(screen.getByText('本页 1 项 · 共 99 项')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    await waitFor(() =>
      expect(api.getMyTasks).toHaveBeenCalledWith(
        tenantA,
        'second-page',
        20,
        null,
        expect.any(AbortSignal),
      ),
    );
    fireEvent.click(await screen.findByRole('button', { name: '返回首屏' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '返回首屏' })).toBeDisabled());
  });
  it('honors direct all-task URLs and never reuses a cursor belonging to another tenant', async () => {
    harness(tenantB, `/?view=all&wbScope=${tenantA}&wbCursor=old-tenant-cursor&wbLimit=100`);
    await screen.findByText('远期任务');
    expect(api.getMyTasks).toHaveBeenCalledWith(tenantB, null, 100, null, expect.any(AbortSignal));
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
    vi.mocked(api.getMyTasks).mockResolvedValueOnce({
      items: [fixtureTask('新组织任务')],
      total: 42,
      pageInfo: { hasMore: false, nextCursor: null },
    });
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
