import { FeedbackDialog } from '@/components/common/error-dialog';
import type { ReactNode } from 'react';
import { FolderOpen, RefreshCw } from 'lucide-react';
import { ApiError, isReadAccessFailure } from '@/lib/api/client';

import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';

export function ProjectsLoading({ cards = 6 }: { cards?: number }) {
  return (
    <div
      role="status"
      aria-label="正在加载项目"
      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
    >
      {Array.from({ length: cards }, (_, index) => (
        <div key={index} className="flex flex-col gap-3 rounded-xl p-4 ring-1 ring-border">
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-3 w-1/2" />
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-3 w-1/3" />
        </div>
      ))}
      <span className="sr-only">正在加载项目</span>
    </div>
  );
}
export function ProjectEmpty({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <Empty className="py-10">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FolderOpen />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}
export function ProjectError({
  error,
  onRetry,
  pending = false,
  title,
}: {
  error: unknown;
  onRetry?: () => void;
  pending?: boolean;
  title?: string;
}) {
  const denied = isReadAccessFailure(error);
  let description = '请刷新页面后再查看。';
  if (denied) description = '当前组织、项目或内容已不可用。请重新确认访问资格。';
  else if (onRetry) description = '请稍后重试，或检查网络连接。';
  return (
    <>
      <FeedbackDialog
        title={title ?? (denied ? '暂时无法访问这些项目' : '项目内容加载失败')}
        eventKey={error}
        message={
          <>
            <p>{description}</p>
            {error instanceof ApiError && error.requestId && (
              <p className="break-all text-xs">请求编号：{error.requestId}</p>
            )}
          </>
        }
      />
      {onRetry && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            busy={pending}
            busyLabel="加载中…"
            onClick={onRetry}
          >
            <RefreshCw data-icon="inline-start" />
            重新加载
          </Button>
        </div>
      )}
    </>
  );
}
export function DashboardEmpty({ description }: { description: string }) {
  return (
    <Empty className="py-8">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FolderOpen />
        </EmptyMedia>
        <EmptyTitle>暂无可统计的数据</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
