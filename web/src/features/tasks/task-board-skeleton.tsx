import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { boardStatuses } from './board-policy';
import type { TaskStatus } from './schemas';

export function TaskBoardCardSkeletons() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-3">
      {[0, 1, 2].map((index) => (
        <Card key={index} size="sm">
          <CardHeader className="gap-2">
            <div className="flex h-7 items-center justify-between">
              <Skeleton className="h-3 w-20 motion-reduce:animate-none" />
              <Skeleton className="h-4 w-10 motion-reduce:animate-none" />
            </div>
            <Skeleton className="h-4 w-3/4 motion-reduce:animate-none" />
          </CardHeader>
          <CardContent className="flex items-center justify-between gap-2">
            <Skeleton className="h-5 w-12 rounded-full motion-reduce:animate-none" />
            <div className="flex items-center gap-1.5">
              <Skeleton className="size-5 rounded-full motion-reduce:animate-none" />
              <Skeleton className="h-3 w-14 motion-reduce:animate-none" />
            </div>
          </CardContent>
          <CardFooter className="min-h-7 px-3 py-1.5">
            <Skeleton className="h-3 w-24 motion-reduce:animate-none" />
          </CardFooter>
        </Card>
      ))}
    </div>
  );
}

export function TaskBoardSkeleton({ status }: { status?: TaskStatus }) {
  const visible = boardStatuses.filter((column) => !status || column === status);
  return (
    <div role="status" aria-label="正在加载任务看板" className="min-h-0 flex-1 overflow-hidden">
      {visible.length > 0 && (
        <div
          aria-hidden="true"
          className="grid h-full min-h-0 gap-4 p-1"
          style={{ gridTemplateColumns: `repeat(${visible.length}, minmax(280px, 1fr))` }}
        >
          {visible.map((column) => (
            <div key={column} className="min-h-0 rounded-xl bg-muted/40 ring-1 ring-border">
              <div className="flex h-10 items-center justify-between gap-2 px-3">
                <Skeleton className="h-4 w-20 motion-reduce:animate-none" />
                <Skeleton className="h-5 w-7 rounded-full motion-reduce:animate-none" />
              </div>
              <div className="p-3">
                <TaskBoardCardSkeletons />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
