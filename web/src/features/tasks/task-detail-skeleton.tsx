import { Skeleton } from '@/components/ui/skeleton';

export function TaskDetailPropertiesSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-wrap items-center gap-x-3 gap-y-2">
      {['w-24', 'w-24', 'w-24', 'w-40', 'w-28', 'w-24', 'w-20', 'w-16'].map((width, index) => (
        <Skeleton key={index} className={`h-7 ${width}`} />
      ))}
    </div>
  );
}

export function TaskDetailFooterSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-wrap items-center justify-between gap-3 px-4 py-2">
      <Skeleton className="h-7 w-16" />
      <div className="flex gap-3">
        {[0, 1, 2, 3, 4].map((index) => (
          <Skeleton key={index} className="h-4 w-14" />
        ))}
      </div>
    </div>
  );
}

/** Mirrors the flat description, tab strip and comment rows in the task dialog. */
export function TaskDetailSkeleton() {
  return (
    <div role="status" aria-label="正在加载任务详情" className="flex min-w-0 flex-col gap-6">
      <div aria-hidden="true" className="flex flex-col gap-4 rounded-lg bg-muted/40 p-4">
        <div className="flex items-center justify-between">
          <Skeleton className="h-5 w-20" />
          <Skeleton className="size-5" />
        </div>
        <div className="flex flex-col gap-2">
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-3/5" />
        </div>
      </div>
      <div aria-hidden="true" className="flex min-h-[360px] flex-col gap-4">
        <div className="flex w-fit max-w-full flex-wrap gap-1 rounded-lg bg-muted p-1">
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <Skeleton key={index} className="h-6 w-20" />
          ))}
        </div>
        <Skeleton className="h-20 w-full rounded-lg" />
        {[0, 1].map((index) => (
          <div key={index} className="flex gap-3 border-b py-3">
            <Skeleton className="size-7 shrink-0 rounded-full" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-4 w-3/4" />
            </div>
          </div>
        ))}
      </div>
      <span className="sr-only">正在加载任务详情</span>
    </div>
  );
}
