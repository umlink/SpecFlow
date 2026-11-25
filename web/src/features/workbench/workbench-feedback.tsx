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
