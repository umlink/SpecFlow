import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import * as api from './api';
import { WorkbenchPage } from './workbench-page';
import type { Workbench } from './schemas';
import { fixtureTask, fixtureWorkbench, tenantA, tenantB } from './workbench-fixtures.test-support';
vi.mock('./api');
beforeEach(() => {
  vi.mocked(api.getWorkbench).mockReset().mockResolvedValue(fixtureWorkbench());
  vi.mocked(api.getMyTasks)
    .mockReset()
    .mockResolvedValue({
      items: [fixtureTask('远期任务')],
      total: 99,
      pageInfo: { hasMore: true, nextCursor: 'second-page' },
    });
  vi.mocked(api.getWorkItemDetail).mockReset();
});
function harness(tenantId = tenantA, entry = '/?wbGroup=today') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const page = (id: string) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <WorkbenchPage tenantId={id} userName="测试成员" />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(page(tenantId));
  return { client, ...view, switchTenant: (id: string) => view.rerender(page(id)) };
}
describe('workbench presentation and scope isolation', () => {
  it('defaults to overdue once and keeps the chosen group after refresh', async () => {
    const { client } = harness(tenantA, '/');
    await screen.findByText('逾期修复');
    fireEvent.click(screen.getByRole('tab', { name: /今天/ }));
    await screen.findByText('今日待办');
    await act(() => client.invalidateQueries({ queryKey: ['tenant', tenantA, 'workbench'] }));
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
    vi.mocked(api.getWorkbench).mockRejectedValue(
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
    vi.mocked(api.getWorkbench).mockResolvedValue(data);
    harness();
    await screen.findByText('今天暂无任务');
    expect(screen.getByRole('tab', { name: /今天.*0/ })).toBeInTheDocument();
    expect(screen.queryByText('今日待办')).not.toBeInTheDocument();
    expect(api.getMyTasks).not.toHaveBeenCalled();
  });
  it('keeps delayed responses from a previous tenant out of the new page', async () => {
    let resolveOld: (value: Workbench) => void = () => {
      throw new Error('Uninitialized deferred');
    };
    vi.mocked(api.getWorkbench)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveOld = resolve;
          }),
      )
      .mockResolvedValueOnce(fixtureWorkbench('新组织任务'));
    const view = harness();
    await waitFor(() => expect(api.getWorkbench).toHaveBeenCalledOnce());
    view.switchTenant(tenantB);
    await screen.findByText('新组织任务');
    await act(async () => {
      resolveOld(fixtureWorkbench('旧组织秘密'));
      await Promise.resolve();
    });
    expect(screen.queryByText('旧组织秘密')).not.toBeInTheDocument();
  });
  it('does not show a cached title when detail access is denied', async () => {
    vi.mocked(api.getWorkItemDetail).mockRejectedValue(
      new ApiError(404, serverErrorCodes.NOT_FOUND, 'Denied'),
    );
    harness();
    await screen.findByText('今日待办');
    fireEvent.click(screen.getByRole('button', { name: /今日待办/ }));
    await screen.findByText('暂时无法访问这些内容');
    expect(screen.getByRole('dialog')).not.toHaveTextContent('今日待办');
  });
});
