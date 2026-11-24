import { FeedbackDialog } from '@/components/common/error-dialog';
import { useLayoutEffect, useRef } from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useDroppable } from '@dnd-kit/core';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { ScrollArea } from '@/components/ui/scroll-area';
import { StatusIcon } from '@/components/business/status-badge';
import { taskStatusLabels } from '@/features/projects';
import { ApiError } from '@/lib/api/client';
import { cn } from '@/lib/utils';
import { taskListQuery } from './queries';
import { TaskBoardCard } from './task-board-card';
import { TaskBoardCardSkeletons } from './task-board-skeleton';
import type { TaskSummary } from './schemas';
import type { TaskFilters } from './api';
import type { BoardAction, BoardStatus } from './board-policy';
export type PendingMove = { task: TaskSummary; to: BoardAction };
export function BoardColumn({
  tenantId,
  projectId,
  filters,
  status,
  iterationNames,
  disabled,
  move,
  onOpen,
  onAction,
}: {
  tenantId: string;
  projectId: string;
  filters: TaskFilters;
  status: BoardStatus;
  iterationNames: Map<string, string>;
  disabled: boolean;
  move: PendingMove | null;
  onOpen: (id: string) => void;
  onAction: (task: TaskSummary, action: BoardAction) => void;
}) {
  const client = useQueryClient();
  const options = taskListQuery(tenantId, projectId, { ...filters, status }, 30, 'board');
  const query = useInfiniteQuery({
    ...options,
    maxPages: 10,
    gcTime: 0,
  });
  const viewport = useRef<HTMLDivElement>(null);
  const loaded = [
    ...new Map(
      (query.data?.pages.flatMap((page) => page.items) ?? []).map((task) => [task.id, task]),
    ).values(),
  ];
  const windowed = query.data?.pageParams[0] != null;
  const movedIn = move?.to === status ? move.task : undefined;
  const movedOut = move?.to !== 'reopen' && move?.task.status === status ? move.task : undefined;
  const adds = movedIn && !loaded.some((task) => task.id === movedIn.id);
  const removes = movedOut && loaded.some((task) => task.id === movedOut.id);
  let rows = loaded;
  if (adds) rows = [{ ...movedIn, status }, ...loaded];
  if (removes) rows = loaded.filter((task) => task.id !== movedOut.id);
  const total = Math.max(
    0,
    (query.data?.pages[0]?.total ?? 0) + (adds ? 1 : 0) - (removes ? 1 : 0),
  );
  const { setNodeRef, isOver } = useDroppable({ id: status, disabled });
  // TanStack Virtual is used locally for this independently paginated, variable-height column.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => viewport.current,
    estimateSize: () => 198,
    overscan: 5,
    getItemKey: (index) => rows[index]?.id ?? index,
  });
  useLayoutEffect(() => {
    if (movedIn && viewport.current) viewport.current.scrollTop = 0;
  }, [movedIn]);
  function focusRow(index: number) {
    virtual.scrollToIndex(index, { align: 'auto' });
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        viewport.current
          ?.querySelector<HTMLButtonElement>(`[data-index="${index}"] button[data-board-open]`)
          ?.focus(),
      ),
    );
  }
  function loadMore() {
    if (query.hasNextPage && !query.isFetching && !query.isFetchNextPageError)
      void query.fetchNextPage();
  }
  return (
    <section
      ref={setNodeRef}
      aria-label={`${taskStatusLabels[status]}列`}
      data-board-column={status}
      className={cn(
        'flex h-full min-h-0 min-w-0 flex-col rounded-xl bg-muted/40 ring-1 ring-border transition-shadow',
        isOver && 'ring-2 ring-ring',
      )}
    >
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 px-3">
        <h2 className="flex items-center gap-1.5 text-sm font-bold">
          <StatusIcon status={status} className="size-3.5" />
          {taskStatusLabels[status]}
        </h2>
        {query.isPending && !movedIn ? (
          <Skeleton
            aria-hidden="true"
            className="h-5 w-7 rounded-full motion-reduce:animate-none"
          />
        ) : (
          <Badge variant="secondary" aria-label={`${taskStatusLabels[status]}总数`}>
            {total}
          </Badge>
        )}
      </div>
      <ScrollArea
        className="flex-1"
        viewportClassName="p-3"
        viewportProps={{
          ref: viewport,
          'data-board-scroll': status,
          onScroll: () => {
            const el = viewport.current;
            if (!windowed && el && el.scrollHeight - el.scrollTop - el.clientHeight < 160)
              loadMore();
          },
        }}
      >
        {query.isPending && !movedIn ? (
          <div role="status" aria-label={`正在加载${taskStatusLabels[status]}`}>
            <TaskBoardCardSkeletons />
          </div>
        ) : query.isError && !query.isFetchNextPageError ? (
          <>
            <FeedbackDialog
              title="任务加载失败"
              eventKey={query.errorUpdatedAt}
              message={
                query.error instanceof ApiError && [403, 404].includes(query.error.status ?? 0)
                  ? '当前项目或内容已不可用。'
                  : '请检查网络后重试。'
              }
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void query.refetch()}
            >
              重试该列
            </Button>
          </>
        ) : (
          <>
            <div style={{ height: virtual.getTotalSize(), position: 'relative' }}>
              {virtual.getVirtualItems().map((item) => {
                const task = rows[item.index];
                return task ? (
                  <div
                    key={task.id}
                    ref={virtual.measureElement}
                    data-index={item.index}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      transform: `translateY(${item.start}px)`,
                    }}
                  >
                    <TaskBoardCard
                      task={task}
                      iterationName={
                        task.iterationId
                          ? (iterationNames.get(task.iterationId) ?? '关联迭代')
                          : '未排入迭代'
                      }
                      disabled={disabled}
                      saving={move?.task.id === task.id}
                      onOpen={() => onOpen(task.id)}
                      onNavigate={(direction) => {
                        const next = item.index + direction;
                        if (next >= 0 && next < rows.length) focusRow(next);
                        else if (next === rows.length && query.hasNextPage)
                          viewport.current
                            ?.querySelector<HTMLButtonElement>('[data-board-loadmore]')
                            ?.focus();
                      }}
                      onAction={onAction}
                    />
                  </div>
                ) : null;
              })}
            </div>
            {!rows.length && (
              <Empty className="py-10">
                <EmptyHeader>
                  <EmptyTitle>暂无任务</EmptyTitle>
                  <EmptyDescription>
                    没有匹配当前筛选的{taskStatusLabels[status]}任务。
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
            {query.hasNextPage && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full"
                data-board-loadmore
                disabled={query.isFetching}
                onClick={() => void query.fetchNextPage()}
              >
                {query.isFetchingNextPage
                  ? '正在加载…'
                  : query.isFetchNextPageError
                    ? '重试加载更多'
                    : '加载更多'}
              </Button>
            )}
            {windowed && (
              <div className="flex flex-col gap-1 py-2">
                <p className="text-xs text-muted-foreground">
                  仅保留最近 10 页；较早任务可重新从首批载入。
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={query.isFetching}
                  onClick={() => {
                    if (viewport.current) viewport.current.scrollTop = 0;
                    void client.resetQueries({ queryKey: options.queryKey, exact: true });
                  }}
                >
                  返回首批任务
                </Button>
              </div>
            )}
            <p className="pt-2 text-center text-xs text-muted-foreground" aria-live="polite">
              已加载 {rows.length} / {total} 项
            </p>
          </>
        )}
      </ScrollArea>
      {query.isFetchNextPageError && (
        <FeedbackDialog
          message="更多任务加载失败，已加载内容已保留。"
          eventKey={query.errorUpdatedAt}
        />
      )}
    </section>
  );
}
