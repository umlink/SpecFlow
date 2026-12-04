import { FeedbackDialog } from '@/components/common/error-dialog';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
export function TimeLoading() {
  return (
    <div role="status" aria-label="正在加载工时" className="flex flex-col gap-3">
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-32 w-full" />
    </div>
  );
}
export function TimeError({
  error,
  retry,
  title = '工时内容暂不可用',
  message,
}: {
  error: unknown;
  retry: () => void;
  title?: string;
  message?: string;
}) {
  return (
    <>
      <FeedbackDialog
        title={title}
        eventKey={error}
        message={
          <>
            <p>
              {message ??
                (error instanceof ApiError ? error.message : '请检查网络或当前访问资格后重试。')}
            </p>
          </>
        }
      />
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={retry}>
          重新加载
        </Button>
      </div>
    </>
  );
}
