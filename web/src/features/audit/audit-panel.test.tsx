import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import * as api from './api';
import { AuditPanel } from './audit-panel';
import type { AuditList } from './schemas';

vi.mock('./api');

const tenantId = '01900000-0000-7000-8000-000000000002';
function auditList(): AuditList {
  return {
    items: [
      {
        id: '01900000-0000-7000-8000-000000000071',
        actorId: '01900000-0000-7000-8000-000000000001',
        action: 'member.role',
        objectType: 'member',
        objectId: '01900000-0000-7000-8000-000000000041',
        result: 'success',
        metadata: {},
        createdAt: '2026-10-29T14:56:39.000Z',
      },
      {
        id: '01900000-0000-7000-8000-000000000072',
        actorId: null,
        action: 'job.due_reminder',
        objectType: 'task',
        objectId: null,
        result: 'failure',
        metadata: { attempts: 3 },
        createdAt: '2026-10-29T13:00:00.000Z',
      },
    ],
    total: 2,
    pageInfo: { hasMore: false, nextCursor: null },
  };
}
beforeEach(() => {
  vi.mocked(api.listTenantAuditLogs).mockReset().mockResolvedValue(auditList());
});
function harness() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <MemoryRouter initialEntries={[`/organizations/${tenantId}/settings?tab=audit`]}>
      <QueryClientProvider client={client}>
        <AuditPanel tenantId={tenantId} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
describe('audit panel', () => {
  it('shows the scoped actor name and links a known object to its guarded route', async () => {
    const list = auditList();
    list.items[0] = {
      ...list.items[0],
      id: '01900000-0000-7000-8000-000000000071',
      actorId: '01900000-0000-7000-8000-000000000099',
      actorName: '已离职的成员',
      action: 'task.update',
      objectType: 'task',
      objectId: '01900000-0000-7000-8000-000000000041',
      objectProjectId: '01900000-0000-7000-8000-000000000010',
      result: 'success',
      metadata: {},
      createdAt: '2026-10-29T14:56:39.000Z',
    };
    vi.mocked(api.listTenantAuditLogs).mockResolvedValue(list);
    harness();
    expect(await screen.findByText('已离职的成员')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /task/ })).toHaveAttribute(
      'href',
      `/organizations/${tenantId}/settings?tab=audit&taskId=01900000-0000-7000-8000-000000000041&taskProjectId=01900000-0000-7000-8000-000000000010`,
    );
  });
  it('lists audit rows with action, object and result', async () => {
    harness();
    expect(await screen.findByText('member.role')).toBeInTheDocument();
    expect(screen.getByText('成功')).toBeInTheDocument();
    expect(screen.getByText('失败')).toBeInTheDocument();
    expect(screen.getByText('系统')).toBeInTheDocument();
    expect(screen.getByText('共 2 条审计日志 · 已加载 2 条')).toBeInTheDocument();
  });
  it('loads the next cursor on table scroll and retries a failed page from the footer', async () => {
    const list = auditList();
    vi.mocked(api.listTenantAuditLogs)
      .mockResolvedValueOnce({
        ...list,
        items: list.items.slice(0, 1),
        pageInfo: { hasMore: true, nextCursor: 'next-audit-page' },
      })
      .mockRejectedValueOnce(new Error('请求失败'))
      .mockResolvedValueOnce({ ...list, items: list.items.slice(1) });
    harness();
    const viewport = await screen.findByRole('region', { name: '审计日志滚动区域' });
    const loadMore = await screen.findByRole('button', { name: '加载更多' });
    expect(loadMore.closest('[data-slot="data-table-footer"]')).toBeInTheDocument();

    fireEvent.scroll(viewport);
    expect(await screen.findByRole('alertdialog', { name: '加载更多失败' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.getByText('member.role')).toBeInTheDocument();

    fireEvent.scroll(viewport);
    expect(api.listTenantAuditLogs).toHaveBeenCalledTimes(2);
    fireEvent.click(loadMore);
    expect(await screen.findByText('job.due_reminder')).toBeInTheDocument();
    expect(screen.getByText('member.role')).toBeInTheDocument();
    expect(screen.getByText('共 2 条审计日志 · 已加载 2 条')).toBeInTheDocument();
    expect(screen.getByText('已全部加载')).toBeInTheDocument();
    expect(vi.mocked(api.listTenantAuditLogs).mock.calls.map(([, , cursor]) => cursor)).toEqual([
      undefined,
      'next-audit-page',
      'next-audit-page',
    ]);
  });
  it('passes the action and time filters from the form', async () => {
    harness();
    await screen.findByText('member.role');
    fireEvent.change(screen.getByLabelText('动作'), { target: { value: 'member.role' } });
    fireEvent.click(screen.getByRole('button', { name: '开始时间' }));
    fireEvent.click(await screen.findByText('15', { selector: 'button[data-day]' }));
    fireEvent.change(screen.getByLabelText('开始时间时分'), { target: { value: '08:30' } });
    const expectedStart = new Date();
    expectedStart.setDate(15);
    expectedStart.setHours(8, 30, 0, 0);
    fireEvent.click(screen.getByRole('button', { name: '查询' }));
    await waitFor(() =>
      expect(api.listTenantAuditLogs).toHaveBeenLastCalledWith(
        tenantId,
        {
          action: 'member.role',
          startAt: expectedStart.toISOString(),
          endAt: '',
        },
        undefined,
        20,
        expect.any(AbortSignal),
      ),
    );
  });
  it('shows reversed dates in a dismissible dialog and preserves the filters', async () => {
    harness();
    await screen.findByText('member.role');
    const action = screen.getByLabelText('动作');
    fireEvent.change(action, { target: { value: 'member.role' } });
    const start = screen.getByRole('button', { name: '开始时间' });
    const end = screen.getByRole('button', { name: '结束时间' });
    fireEvent.click(start);
    fireEvent.click(await screen.findByText('20', { selector: 'button[data-day]' }));
    fireEvent.click(end);
    fireEvent.click(await screen.findByText('15', { selector: 'button[data-day]' }));

    for (let attempt = 0; attempt < 2; attempt++) {
      fireEvent.click(screen.getByRole('button', { name: '查询' }));
      expect(await screen.findByRole('alertdialog')).toHaveTextContent('结束时间不能早于开始时间');
      expect(api.listTenantAuditLogs).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole('button', { name: '知道了' }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(action).toHaveValue('member.role');
      expect(start).toHaveTextContent(/-20$/);
      expect(end).toHaveTextContent(/-15$/);
    }
  });
  it('explains an empty result instead of showing a broken table', async () => {
    vi.mocked(api.listTenantAuditLogs).mockResolvedValue({
      items: [],
      total: 0,
      pageInfo: { hasMore: false, nextCursor: null },
    });
    harness();
    expect(await screen.findByText('没有符合条件的审计记录。')).toBeInTheDocument();
  });
});

// jsdom has no layout viewport; exercise every row while browser tests cover virtualization.
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => 40 + count * 56,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        size: 56,
        start: 40 + index * 56,
        end: 40 + (index + 1) * 56,
      })),
  }),
}));
