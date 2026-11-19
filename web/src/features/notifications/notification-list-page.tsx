import { FeedbackDialog } from '@/components/common/error-dialog';
import { useMemo, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router';
import { Bell, RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ApiError } from '@/lib/api/client';
import { markAllNotificationsRead, markNotificationRead } from './api';
import { notificationScope, notificationsQuery, unreadCountQuery } from './queries';
import { notificationTypeLabels, notificationTypeOptions } from './format';
import { NotificationPreferencesDialog } from './notification-preferences-dialog';
import { NotificationRow } from './notification-row';
import { notificationTypeSchema } from './schemas';
import type { NotificationItem } from './schemas';

function listSkeleton() {
  return (
    <div role="status" aria-label="正在加载通知" className="flex flex-col gap-2">
      {Array.from({ length: 5 }, (_, index) => (
        <Skeleton key={index} className="h-16 w-full rounded-lg" />
      ))}
      <span className="sr-only">正在加载通知</span>
    </div>
  );
}
export function NotificationListPage() {
  const { tenantId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const queryClient = useQueryClient();
  const unreadOnly = params.get('unread') === 'true';
  const type = notificationTypeSchema.safeParse(params.get('type') ?? undefined).data;
  const filters = useMemo(
    () => ({ ...(unreadOnly ? { unread: true } : {}), ...(type ? { type } : {}) }),
    [unreadOnly, type],
  );
  const query = useInfiniteQuery(notificationsQuery(tenantId, filters));
  const unread = useQuery(unreadCountQuery(tenantId));
  const invalidate = () => queryClient.invalidateQueries({ queryKey: notificationScope(tenantId) });
  const markRead = useMutation({
    mutationFn: (id: string) => markNotificationRead(tenantId, id),
    onSuccess: () => {
      // Opening the source only waits for the write, not background list/count refreshes.
      void invalidate();
    },
  });
  const markAll = useMutation({
    mutationFn: () => markAllNotificationsRead(tenantId),
    onSuccess: invalidate,
  });
  const markError = markAll.isError ? markAll.error : markRead.error;
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
  const accessLost =
    query.error instanceof ApiError && [401, 403, 404].includes(query.error.status ?? 0);
  function update(next: Record<string, string | null>): void {
    setParams((previous) => {
      const values = new URLSearchParams(previous);
      for (const [key, value] of Object.entries(next)) {
        if (value) values.set(key, value);
        else values.delete(key);
      }
      return values;
    });
  }
  async function open(item: NotificationItem): Promise<boolean> {
    if (item.readAt !== null) return true;
    try {
      await markRead.mutateAsync(item.id);
      return true;
    } catch {
      return false;
    }
  }
  const unreadCount = unread.data?.count;
  return (
    <div className="flex min-w-0 w-full flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <h1 className="text-[18px] leading-8 font-semibold tracking-tight">通知</h1>
          <p className="text-sm text-muted-foreground">
            仅站内通知，按当前组织隔离；点击未读通知会标记已读并打开对应内容，失去权限或来源已删除的通知不再展示原摘要。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="secondary" onClick={() => setPreferencesOpen(true)}>
            通知偏好
          </Button>
          <Button
            type="button"
            onClick={() => markAll.mutate()}
            disabled={unreadCount === undefined || unreadCount === 0 || markAll.isPending}
          >
            {markAll.isPending ? '处理中…' : '全部已读'}
          </Button>
        </div>
      </header>
      {(markRead.isError || markAll.isError) && (
        <FeedbackDialog
          title="标记已读未完成"
          eventKey={markError}
          message={
            markError instanceof ApiError ? markError.message : '请检查网络后重试，本次未确认成功。'
          }
        />
      )}
      {unread.isError && (
        <>
          <FeedbackDialog title="未读数量加载失败" eventKey={unread.error} message="请稍后重试。" />
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => void unread.refetch()}>
              重新加载未读数量
            </Button>
          </div>
        </>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Tabs
          value={unreadOnly ? 'unread' : 'all'}
          onValueChange={(value) => update({ unread: value === 'unread' ? 'true' : null })}
        >
          <TabsList variant="line" className="h-auto">
            <TabsTrigger value="all">全部</TabsTrigger>
            <TabsTrigger value="unread">未读{unreadCount ? `（${unreadCount}）` : ''}</TabsTrigger>
          </TabsList>
        </Tabs>
        <Select
          value={type ?? 'all'}
          onValueChange={(value) => update({ type: !value || value === 'all' ? null : value })}
        >
          <SelectTrigger className="w-40" aria-label="按通知类型筛选">
            <SelectValue>{type ? notificationTypeLabels[type] : '全部类型'}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部类型</SelectItem>
            {notificationTypeOptions.map((option) => (
              <SelectItem key={option} value={option}>
                {notificationTypeLabels[option]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => void query.refetch()}
          disabled={query.isFetching && !query.isFetchingNextPage}
        >
          <RefreshCw data-icon="inline-start" />
          刷新
        </Button>
      </div>
      {query.isFetchNextPageError && !accessLost && (
        <FeedbackDialog
          title="更多通知加载失败"
          eventKey={query.error}
          message="已保留当前通知，请点击加载更多通知重试。"
        />
      )}
      {query.isPending ? (
        listSkeleton()
      ) : query.isError && (!query.isFetchNextPageError || accessLost) ? (
        <>
          <FeedbackDialog
            title="通知加载失败"
            eventKey={query.error}
            message={
              <>
                <p>
                  {query.error instanceof ApiError && [403, 404].includes(query.error.status ?? 0)
                    ? '当前组织或账号已不可用，请重新确认访问资格。'
                    : '请稍后重试，或检查网络连接。'}
                </p>
                {query.error instanceof ApiError && query.error.requestId && (
                  <p className="break-all text-xs">请求编号：{query.error.requestId}</p>
                )}
              </>
            }
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void query.refetch()}
            >
              <RefreshCw data-icon="inline-start" />
              重新加载
            </Button>
          </div>
        </>
      ) : rows.length ? (
        <div className="flex min-w-0 flex-col gap-3">
          <ul className="m-0 list-none divide-y rounded-xl p-0 ring-1 ring-border">
            {rows.map((item) => (
              <li key={item.id}>
                <NotificationRow tenantId={tenantId} item={item} onOpen={open} />
              </li>
            ))}
          </ul>
          {query.hasNextPage && (
            <div className="flex justify-center">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void query.fetchNextPage()}
                disabled={query.isFetchingNextPage}
              >
                {query.isFetchingNextPage ? '正在加载…' : '加载更多通知'}
              </Button>
            </div>
          )}
          <p className="text-xs text-muted-foreground" aria-live="polite">
            共 {query.data?.pages[0]?.total ?? rows.length} 条 · 已加载 {rows.length} 条
          </p>
        </div>
      ) : (
        <Empty className="py-10">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Bell />
            </EmptyMedia>
            <EmptyTitle>{unreadOnly ? '没有未读通知' : '还没有通知'}</EmptyTitle>
            <EmptyDescription>
              {unreadOnly
                ? '当前组织的通知都已读；切回「全部」可以查看历史。'
                : '任务指派、状态变更、评论提及和到期提醒会出现在这里。'}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      <NotificationPreferencesDialog
        tenantId={tenantId}
        open={preferencesOpen}
        onOpenChange={setPreferencesOpen}
      />
    </div>
  );
}
