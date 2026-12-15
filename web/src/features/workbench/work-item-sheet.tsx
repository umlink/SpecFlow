import { ScrollArea } from '@/components/ui/scroll-area';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { Link, useLocation } from 'react-router';
import { paths } from '@/lib/paths';
import { withDetailReturn } from '@/lib/detail-navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, XIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CopyForAiButton } from '@/components/business/copy-for-ai-button';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { workItemDetailQuery } from './queries';
import type { DetailTarget } from './schemas';
import { calendarLabel, updateLabel } from './workbench-items';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusBadge } from '@/components/business/status-badge';
import { PriorityBadge } from '@/components/business/priority-badge';
import { WorkbenchError } from './workbench-feedback';

function WorkItemSheetSkeleton() {
  return (
    <div role="status" aria-label="正在加载详情" className="flex flex-col gap-6 p-4">
      <div aria-hidden="true" className="flex flex-wrap items-center gap-2">
        <Skeleton className="h-5 w-28" />
        <Skeleton className="h-5 w-16" />
        <Skeleton className="h-5 w-12" />
        <Skeleton className="h-8 w-24" />
      </div>
      <div aria-hidden="true" className="grid grid-cols-3 gap-x-6 gap-y-5">
        {Array.from({ length: 3 }, (_, index) => (
          <div key={index} className="flex flex-col gap-1.5">
            <Skeleton className="h-4 w-14" />
            <Skeleton className="h-4 w-20" />
          </div>
        ))}
      </div>
      <Separator />
      <div aria-hidden="true" className="flex flex-col gap-3">
        <Skeleton className="h-5 w-12" />
        <div className="flex flex-col gap-2">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-11/12" />
          <Skeleton className="h-4 w-3/5" />
        </div>
      </div>
      <Separator />
      <div aria-hidden="true" className="flex flex-col gap-3">
        <Skeleton className="h-5 w-16" />
        <div className="flex flex-col gap-2">
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
      <span className="sr-only">正在加载</span>
    </div>
  );
}

export function WorkItemSheet({
  tenantId,
  target,
  timezone,
  onClose,
}: {
  tenantId: string;
  target: DetailTarget;
  timezone: string;
  onClose: () => void;
}) {
  const location = useLocation();
  const query = useQuery(workItemDetailQuery(tenantId, target));
  const data = query.isError ? undefined : query.data;
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        showCloseButton={false}
        style={{ width: 'min(100vw, clamp(600px, 50vw, 1000px))', maxWidth: '100vw' }}
        className="w-[min(100vw,clamp(600px,50vw,1000px))] max-w-none gap-0 overflow-hidden sm:max-w-none"
        side="right"
      >
        <SheetHeader className="flex-row items-start justify-between gap-3">
          <SheetTitle className="min-w-0 break-words leading-7">
            {data?.title ?? (target.type === 'task' ? '任务详情' : '需求详情')}
          </SheetTitle>
          <div className="flex shrink-0 items-center gap-1.5">
            {data && (
              <CopyForAiButton
                reference={{
                  tenantId,
                  projectId: target.project.id,
                  type: target.type,
                  id: target.id,
                }}
              />
            )}
            <Button
              render={
                <Link
                  to={withDetailReturn(
                    target.type === 'task'
                      ? paths.task(tenantId, target.project.id, target.id)
                      : paths.requirement(tenantId, target.project.id, target.id),
                    location.pathname + location.search,
                  )}
                />
              }
              variant="outline"
              size="sm"
            >
              打开{target.type === 'task' ? '任务' : '需求'}详情
              <ArrowUpRight data-icon="inline-end" />
            </Button>
            <SheetClose render={<Button type="button" variant="ghost" size="icon" />}>
              <XIcon className="size-5" />
              <span className="sr-only">关闭</span>
            </SheetClose>
          </div>
        </SheetHeader>
        <Separator />
        <ScrollArea className="min-h-0 flex-1">
          {query.isPending ? (
            <WorkItemSheetSkeleton />
          ) : query.isError ? (
            <div className="p-4">
              <WorkbenchError error={query.error} onRetry={() => void query.refetch()} />
            </div>
          ) : (
            data && (
              <div className="flex flex-col gap-6 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary" className="select-all font-mono">
                    {data.code}
                  </Badge>
                  <StatusBadge
                    status={data.status}
                    label={
                      target.type === 'requirement' && data.status === 'in_progress'
                        ? '实现中'
                        : undefined
                    }
                  />
                  <PriorityBadge priority={data.priority} />
                </div>
                <dl className="grid grid-cols-3 gap-x-6 gap-y-5 text-sm">
                  <div className="flex flex-col gap-1.5">
                    <dt className="text-muted-foreground">负责人</dt>
                    <dd>{data.assignee?.displayName ?? '未分配'}</dd>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <dt className="text-muted-foreground">创建人</dt>
                    <dd>{data.createdBy.displayName}</dd>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <dt className="text-muted-foreground">最近更新</dt>
                    <dd>
                      <time dateTime={data.updatedAt}>{updateLabel(data.updatedAt, timezone)}</time>
                    </dd>
                  </div>
                  {'dueDate' in data && (
                    <div className="flex flex-col gap-1.5">
                      <dt className="text-muted-foreground">截止日期</dt>
                      <dd>{data.dueDate ? calendarLabel(data.dueDate) : '无截止日期'}</dd>
                    </div>
                  )}
                  {'estimateHours' in data && (
                    <div className="flex flex-col gap-1.5">
                      <dt className="text-muted-foreground">预估工时</dt>
                      <dd>{data.estimateHours ? `${data.estimateHours} 小时` : '未估算'}</dd>
                    </div>
                  )}
                </dl>
                {'blockedReason' in data && data.status === 'blocked' && data.blockedReason && (
                  <Alert>
                    <AlertTitle>阻塞原因</AlertTitle>
                    <AlertDescription className="whitespace-pre-wrap break-words">
                      {data.blockedReason}
                    </AlertDescription>
                  </Alert>
                )}
                <Separator />
                <section className="flex flex-col gap-3" aria-labelledby="work-item-description">
                  <h3 id="work-item-description" className="font-medium">
                    描述
                  </h3>
                  {data.descriptionMd ? (
                    <MarkdownPreview
                      source={data.descriptionMd}
                      document={data.documents?.descriptionMd}
                    />
                  ) : (
                    <p className="text-sm text-muted-foreground">暂无描述</p>
                  )}
                </section>
                {'acceptanceCriteriaMd' in data && (
                  <section className="flex flex-col gap-3" aria-labelledby="work-item-acceptance">
                    <h3 id="work-item-acceptance" className="font-medium">
                      验收标准
                    </h3>
                    {data.acceptanceCriteriaMd ? (
                      <MarkdownPreview
                        source={data.acceptanceCriteriaMd}
                        document={data.documents?.acceptanceCriteriaMd}
                      />
                    ) : (
                      <p className="text-sm text-muted-foreground">暂未填写验收标准。</p>
                    )}
                  </section>
                )}
              </div>
            )
          )}
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}
