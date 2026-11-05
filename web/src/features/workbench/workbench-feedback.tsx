import { AlertCircle, Inbox, RefreshCw, ShieldAlert } from 'lucide-react';
import { ApiError } from '@/lib/api/client';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';

export function WorkbenchLoading({ compact = false }: { compact?: boolean }) {
  return (
    <div role="status" aria-label="正在加载工作内容" className="flex flex-col gap-5 p-5">
      {Array.from({ length: compact ? 3 : 5 }, (_, index) => (
        <div key={index} className="flex items-center gap-4">
          <Skeleton className="size-8 shrink-0 rounded-lg" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        </div>
      ))}
      <span className="sr-only">正在加载</span>
    </div>
  );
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
    <Alert variant={denied ? 'default' : 'destructive'} className="my-4">
      {denied ? <ShieldAlert /> : <AlertCircle />}
      <AlertTitle>{denied ? '暂时无法访问这些内容' : '工作内容加载失败'}</AlertTitle>
      <AlertDescription>
        <p>
          {denied
            ? '当前组织、项目或内容已不可用。请重新确认访问资格。'
            : '请稍后重试，或检查网络连接。'}
        </p>
        {error instanceof ApiError && error.requestId && (
          <p className="break-all text-xs">请求编号：{error.requestId}</p>
        )}
        <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
          <RefreshCw data-icon="inline-start" />
          重新加载
        </Button>
      </AlertDescription>
    </Alert>
  );
}
