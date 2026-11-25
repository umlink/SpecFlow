import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import * as api from './api';
import { NotificationListPage } from './notification-list-page';
import type { NotificationList } from './schemas';

vi.mock('./api');
// jsdom has no measured viewport; render loaded rows for the page's interaction tests.
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({
    count,
    estimateSize,
    paddingStart,
  }: {
    count: number;
    estimateSize: () => number;
    paddingStart: number;
  }) => {
    const size = estimateSize();
    return {
      getTotalSize: () => paddingStart + count * size,
      getVirtualItems: () =>
        Array.from({ length: count }, (_, index) => ({
          index,
          key: index,
          size,
          start: paddingStart + index * size,
          end: paddingStart + (index + 1) * size,
        })),
    };
  },
}));

const tenantId = '01900000-0000-7000-8000-000000000002';
const projectId = '01900000-0000-7000-8000-000000000003';
const taskId = '01900000-0000-7000-8000-000000000011';
const commentId = '01900000-0000-7000-8000-000000000013';

function notificationList(overrides: Partial<NotificationList> = {}): NotificationList {
  return {
    items: [
      {
        id: '01900000-0000-7000-8000-000000000021',
        type: 'mention',
        available: true,
        title: '接入阻塞原因必填校验',
        body: '林沐 在评论中提到了你',
        target: { projectId, documentType: 'task', documentId: taskId },
        readAt: null,
        createdAt: new Date(Date.now() - 5 * 60_000).toISOString(),
      },
      {
        id: '01900000-0000-7000-8000-000000000022',
        type: 'comment',
        available: true,
        title: '需求与任务看板联动',
        body: '新增了一条评论',
        target: { projectId, documentType: 'comment', documentId: commentId },
        readAt: '2026-10-29T01:00:00.000Z',
        createdAt: '2026-10-29T00:30:00.000Z',
      },
      {
        id: '01900000-0000-7000-8000-000000000023',
        type: 'due_reminder',
        available: false,
        title: null,
        body: null,
        target: null,
        readAt: null,
        createdAt: '2026-10-28T00:30:00.000Z',
      },
    ],
    total: 3,
    pageInfo: { nextCursor: null, hasMore: false },
    ...overrides,
  };
}
beforeEach(() => {
  vi.mocked(api.listNotifications).mockReset().mockResolvedValue(notificationList());
  vi.mocked(api.getUnreadCount).mockReset().mockResolvedValue({ count: 2 });
  vi.mocked(api.markNotificationRead).mockReset().mockResolvedValue(undefined);
  vi.mocked(api.markAllNotificationsRead).mockReset().mockResolvedValue(undefined);
});
function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{location.pathname + location.search}</p>;
}
function TaskLocationProbe() {
  const location = useLocation();
  return new URLSearchParams(location.search).has('taskId') ? <LocationProbe /> : null;
}
function harness(entry: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route
            path="/organizations/:tenantId/notifications"
            element={
              <>
                <NotificationListPage />
                <TaskLocationProbe />
              </>
            }
          />
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
describe('notification list page', () => {
  it('shows unread count, rows and hides the snapshot of an unavailable source', async () => {
    harness(`/organizations/${tenantId}/notifications`);
    expect(await screen.findByText('接入阻塞原因必填校验')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /未读（2）/ })).toBeInTheDocument();
    expect(screen.getByText('内容已不可用')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: '通知列表' })).toBeInTheDocument();
    expect(screen.queryByText('任务即将到期')).not.toBeInTheDocument();
    expect(screen.getByText(/共 3 条 · 已加载 3 条/)).toBeInTheDocument();
  });
  it('links a task notification and marks it read on open', async () => {
    harness(`/organizations/${tenantId}/notifications`);
    const link = await screen.findByRole('link', { name: /接入阻塞原因必填校验/ });
    expect(link).toHaveAttribute(
      'href',
      `/organizations/${tenantId}/notifications?taskId=${taskId}&taskProjectId=${projectId}`,
    );
    fireEvent.click(link);
    await waitFor(() =>
      expect(api.markNotificationRead).toHaveBeenCalledWith(
        tenantId,
        '01900000-0000-7000-8000-000000000021',
      ),
    );
    expect(await screen.findByTestId('location')).toHaveTextContent(
      `/organizations/${tenantId}/notifications?taskId=${taskId}&taskProjectId=${projectId}`,
    );
  });
  it('falls back to the project for a comment target and keeps read rows in place', async () => {
    harness(`/organizations/${tenantId}/notifications`);
    const link = await screen.findByRole('link', { name: /需求与任务看板联动/ });
    expect(link).toHaveAttribute('href', `/organizations/${tenantId}/projects/${projectId}`);
    fireEvent.click(link);
    expect(api.markNotificationRead).not.toHaveBeenCalled();
  });
  it('passes the unread and type filters from the URL to the request', async () => {
    harness(`/organizations/${tenantId}/notifications?unread=true&type=mention`);
    await screen.findByText('接入阻塞原因必填校验');
    expect(api.listNotifications).toHaveBeenCalledWith(
      tenantId,
      { unread: true, type: 'mention' },
      undefined,
      20,
      expect.any(AbortSignal),
    );
  });
  it('marks every notification read and disables the action when nothing is unread', async () => {
    vi.mocked(api.getUnreadCount).mockResolvedValue({ count: 0 });
    harness(`/organizations/${tenantId}/notifications`);
    const button = await screen.findByRole('button', { name: '全部已读' });
    expect(button).toBeDisabled();
  });
  it('submits read-all when unread notifications exist', async () => {
    harness(`/organizations/${tenantId}/notifications`);
    const button = await screen.findByRole('button', { name: '全部已读' });
    await screen.findByText('接入阻塞原因必填校验');
    fireEvent.click(button);
    await waitFor(() => expect(api.markAllNotificationsRead).toHaveBeenCalledWith(tenantId));
  });
  it('explains an empty unread list', async () => {
    vi.mocked(api.listNotifications).mockResolvedValue(notificationList({ items: [], total: 0 }));
    harness(`/organizations/${tenantId}/notifications?unread=true`);
    await screen.findByText('没有未读通知');
  });
});

it('shows a failed mark-all operation instead of claiming it succeeded', async () => {
  vi.mocked(api.markAllNotificationsRead).mockRejectedValue(new Error('offline'));
  harness(`/organizations/${tenantId}/notifications`);
  const button = await screen.findByRole('button', { name: '全部已读' });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  await screen.findByText('标记已读未完成');
  expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
});
it('preserves loaded notifications after an append failure and dismisses without retrying', async () => {
  vi.mocked(api.listNotifications)
    .mockResolvedValueOnce(
      notificationList({ pageInfo: { nextCursor: 'next-page', hasMore: true } }),
    )
    .mockRejectedValue(new Error('offline'));
  harness(`/organizations/${tenantId}/notifications`);
  await screen.findByText('接入阻塞原因必填校验');
  fireEvent.click(screen.getByRole('button', { name: '加载更多通知' }));
  expect(await screen.findByRole('alertdialog')).toHaveTextContent('更多通知加载失败');
  const calls = vi.mocked(api.listNotifications).mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  expect(screen.getByRole('link', { name: /接入阻塞原因必填校验/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '加载更多通知' })).toBeEnabled();
  expect(api.listNotifications).toHaveBeenCalledTimes(calls);
});

it('loads the next cursor when the notification table scrolls near the end', async () => {
  const nextItems = notificationList()
    .items.slice(0, 1)
    .map((item) => ({
      ...item,
      id: '01900000-0000-7000-8000-000000000024',
      title: '下一页通知',
    }));
  vi.mocked(api.listNotifications)
    .mockResolvedValueOnce(
      notificationList({ total: 4, pageInfo: { nextCursor: 'next-page', hasMore: true } }),
    )
    .mockResolvedValueOnce(notificationList({ total: 4, items: nextItems }));
  harness(`/organizations/${tenantId}/notifications`);
  await screen.findByText('接入阻塞原因必填校验');

  fireEvent.scroll(screen.getByRole('region', { name: '通知列表滚动区域' }));

  expect(await screen.findByText('下一页通知')).toBeInTheDocument();
  expect(api.listNotifications).toHaveBeenNthCalledWith(
    2,
    tenantId,
    {},
    'next-page',
    20,
    expect.any(AbortSignal),
  );
  expect(screen.getByText('共 4 条 · 已加载 4 条')).toBeInTheDocument();
});

it('keeps unread quantity unknown and offers retry when the count query fails', async () => {
  vi.mocked(api.getUnreadCount).mockRejectedValue(new Error('offline'));
  harness(`/organizations/${tenantId}/notifications`);
  await screen.findByText('未读数量加载失败');
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  expect(screen.getByRole('button', { name: '全部已读' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '重新加载未读数量' })).toBeEnabled();
});

it('retains the notification page and explains a failed single-item read instead of losing feedback during navigation', async () => {
  vi.mocked(api.markNotificationRead).mockRejectedValue(new Error('offline'));
  harness(`/organizations/${tenantId}/notifications`);
  fireEvent.click(await screen.findByRole('link', { name: /接入阻塞原因必填校验/ }));
  await screen.findByText('标记已读未完成');
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  expect(screen.queryByTestId('location')).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: /接入阻塞原因必填校验/ })).toBeInTheDocument();
  expect(screen.queryByText('正在打开…')).not.toBeInTheDocument();
});

it('shows opening feedback during a slow read and ignores repeated clicks until it succeeds', async () => {
  let finishRead: (() => void) | undefined;
  const read = new Promise<void>((resolve) => {
    finishRead = resolve;
  });
  vi.mocked(api.markNotificationRead).mockReturnValue(read);
  harness(`/organizations/${tenantId}/notifications`);
  const link = await screen.findByRole('link', { name: /接入阻塞原因必填校验/ });
  fireEvent.click(link);
  fireEvent.click(link);
  expect(await screen.findByText('正在打开…')).toBeVisible();
  expect(link).toHaveAttribute('aria-busy', 'true');
  expect(api.markNotificationRead).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('location')).not.toBeInTheDocument();
  await act(async () => {
    finishRead?.();
    await read;
  });
  expect(await screen.findByTestId('location')).toHaveTextContent(`taskId=${taskId}`);
});

it('opens the source after read success without waiting for stalled list and count refreshes', async () => {
  harness(`/organizations/${tenantId}/notifications`);
  const link = await screen.findByRole('link', { name: /接入阻塞原因必填校验/ });
  vi.mocked(api.listNotifications).mockReturnValue(new Promise<NotificationList>(() => undefined));
  vi.mocked(api.getUnreadCount).mockReturnValue(new Promise<{ count: number }>(() => undefined));
  fireEvent.click(link);
  expect(await screen.findByTestId('location')).toHaveTextContent(`taskId=${taskId}`);
  expect(api.listNotifications).toHaveBeenCalledTimes(2);
  expect(api.getUnreadCount).toHaveBeenCalledTimes(2);
});

it('marks an unavailable source read without navigating or exposing its old content', async () => {
  harness(`/organizations/${tenantId}/notifications`);
  fireEvent.click(await screen.findByRole('button', { name: '标记已读' }));
  await waitFor(() =>
    expect(api.markNotificationRead).toHaveBeenCalledWith(
      tenantId,
      '01900000-0000-7000-8000-000000000023',
    ),
  );
  expect(screen.queryByTestId('location')).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: '通知' })).toBeInTheDocument();
});
