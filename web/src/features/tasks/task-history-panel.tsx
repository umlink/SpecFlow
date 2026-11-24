import { TruncatedText } from '@/components/common/truncated-text';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ArrowRight, History, UserRound } from 'lucide-react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { StatusBadge } from '@/components/business/status-badge';
import { EmptyState } from '@/components/common/empty-state';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { taskHistoryQuery } from './queries';

const formatTime = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

export function TaskHistoryPanel({
  tenantId,
  projectId,
  taskId,
}: {
  tenantId: string;
  projectId: string;
  taskId: string;
}) {
  const history = useInfiniteQuery(taskHistoryQuery(tenantId, projectId, taskId));
  if (history.isPending)
    return (
      <div role="status" aria-label="正在加载变更记录" className="flex flex-col gap-3">
        {[0, 1, 2].map((index) => (
          <Skeleton key={index} className="h-11 w-full" />
        ))}
        <span className="sr-only">正在加载变更记录</span>
      </div>
    );
  if (history.isError && !history.isFetchNextPageError)
    return (
      <>
        <FeedbackDialog
          title="变更记录加载失败"
          message="变更记录加载失败"
          eventKey={history.errorUpdatedAt}
        />
        <Button
          variant="secondary"
          size="sm"
          disabled={history.isFetching}
          onClick={() => void history.refetch()}
        >
          重新加载
        </Button>
      </>
    );
  const events = history.data?.pages.flatMap((page) => page.items) ?? [];
  if (!events.length) return <EmptyState icon={History} title="暂无变更记录" />;
  return (
    <section aria-label="任务状态变更记录" className="flex flex-col gap-3">
      <ol className="divide-y overflow-x-auto">
        {events.map((event) => (
          <li key={event.id} className="flex min-w-max items-center gap-3 py-2.5">
            <Avatar size="sm" aria-hidden="true">
              <AvatarFallback>
                <UserRound className="size-3.5" />
              </AvatarFallback>
            </Avatar>
            <TruncatedText
              text={event.actor.displayName}
              className="max-w-32 text-sm font-medium"
            />
            <div className="flex shrink-0 items-center gap-2 text-sm">
              {event.fromStatus ? (
                <StatusBadge status={event.fromStatus} />
              ) : (
                <span className="text-xs text-muted-foreground">创建任务</span>
              )}
              <ArrowRight className="size-3.5 text-muted-foreground" aria-label="变更为" />
              <StatusBadge status={event.toStatus} />
            </div>
            <time
              dateTime={event.createdAt}
              className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums"
            >
              {formatTime.format(new Date(event.createdAt))}
            </time>
          </li>
        ))}
      </ol>
      {history.isFetchNextPageError && (
        <FeedbackDialog
          message="更多变更记录加载失败，已加载的记录已保留。"
          eventKey={history.errorUpdatedAt}
        />
      )}
      {history.hasNextPage && (
        <Button
          variant="secondary"
          size="sm"
          className="w-fit self-center"
          disabled={history.isFetching}
          onClick={() => void history.fetchNextPage()}
        >
          {history.isFetchingNextPage
            ? '正在加载…'
            : history.isFetchNextPageError
              ? '重试加载更多'
              : '加载更多'}
        </Button>
      )}
    </section>
  );
}
