import { FeedbackDialog } from '@/components/common/error-dialog';
import { Inbox, RefreshCw } from 'lucide-react';
import { ApiError } from '@/lib/api/client';

import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';

function WorkbenchTableSkeleton({ rows, ariaLabel }: { rows: number; ariaLabel: string }) {
  return (
    <div aria-label={ariaLabel} className="flex min-w-0 flex-col gap-4">
      <div aria-hidden="true" className="min-w-0 overflow-hidden rounded-lg border">
        <div className="flex items-center gap-4 border-b bg-muted/50 px-4 py-2.5">
          <Skeleton className="h-4 w-20 shrink-0" />
          <Skeleton className="h-4 min-w-0 flex-1" />
          <Skeleton className="h-4 w-28 shrink-0" />
          <Skeleton className="h-4 w-16 shrink-0" />
          <Skeleton className="hidden h-4 w-16 shrink-0 sm:block" />
          <Skeleton className="hidden h-4 w-20 shrink-0 md:block" />
        </div>
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex items-center gap-4 border-b px-4 py-3 last:border-b-0">
            <Skeleton className="h-4 w-24 shrink-0" />
            <Skeleton className="h-4 min-w-0 flex-1" />
            <Skeleton className="h-4 w-28 shrink-0" />
            <Skeleton className="h-4 w-16 shrink-0" />
            <Skeleton className="hidden h-4 w-16 shrink-0 sm:block" />
            <Skeleton className="hidden h-4 w-20 shrink-0 md:block" />
          </div>
        ))}
      </div>
      <span className="sr-only">正在加载</span>
    </div>
  );
}
export function WorkbenchLoading({ compact = false }: { compact?: boolean }) {
  return (
    <div role="status" aria-label="正在加载工作内容" className="flex min-w-0 flex-col gap-4">
      <div aria-hidden="true" className="flex items-baseline gap-2">
        <Skeleton className="h-6 w-24" />
        <Skeleton className="h-4 w-16" />
      </div>
      {!compact && (
        <div aria-hidden="true" className="flex gap-6 border-b pb-2">
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="h-4 w-12" />
          ))}
        </div>
      )}
      <WorkbenchTableSkeleton rows={compact ? 3 : 5} ariaLabel="正在加载工作内容" />
    </div>
  );
}
export function WorkbenchTasksLoading() {
  return <WorkbenchTableSkeleton rows={5} ariaLabel="正在加载任务列表" />;
}
export function WorkbenchEmpty({
  title = '这里暂时没有任务',
  description = '新的工作安排会显示在这里。',
}: {
  title?: string;
  description?: string;
}) {
  return (
    <Empty className="py-10">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Inbox />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
export function WorkbenchError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const denied = error instanceof ApiError && [403, 404].includes(error.status ?? 0);
  return (
    <>
      <FeedbackDialog
        title={denied ? '暂时无法访问这些内容' : '工作内容加载失败'}
        eventKey={error}
        message={
          <>
            <p>
              {denied
                ? '当前组织、项目或内容已不可用。请重新确认访问资格。'
                : '请稍后重试，或检查网络连接。'}
            </p>
            {error instanceof ApiError && error.requestId && (
              <p className="break-all text-xs">请求编号：{error.requestId}</p>
            )}
          </>
        }
      />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
          <RefreshCw data-icon="inline-start" />
          重新加载
        </Button>
      </div>
    </>
  );
}
