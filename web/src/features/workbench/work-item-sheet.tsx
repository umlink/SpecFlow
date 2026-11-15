import { ScrollArea } from '@/components/ui/scroll-area';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { Link, useLocation } from 'react-router';
import { paths } from '@/lib/paths';
import { withDetailReturn } from '@/lib/detail-navigation';
import { useQuery } from '@tanstack/react-query';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { workItemDetailQuery } from './queries';
import type { DetailTarget } from './schemas';
import { calendarLabel, updateLabel } from './workbench-items';
import { StatusBadge } from '@/components/business/status-badge';
import { PriorityBadge } from '@/components/business/priority-badge';
import { WorkbenchError, WorkbenchLoading } from './workbench-feedback';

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
      <SheetContent className="w-full overflow-hidden sm:max-w-xl" side="right">
        <SheetHeader>
          <SheetTitle>{target.type === 'task' ? '任务详情' : '需求详情'}</SheetTitle>
          <SheetDescription>查看当前内容与工作安排</SheetDescription>
        </SheetHeader>
        <Separator />
        <ScrollArea className="min-h-0 flex-1">
          {query.isPending ? (
            <WorkbenchLoading />
          ) : query.isError ? (
            <div className="px-4">
              <WorkbenchError error={query.error} onRetry={() => void query.refetch()} />
            </div>
          ) : (
            data && (
              <div className="flex flex-col gap-6 px-5 pb-5">
                <div className="flex flex-col gap-3">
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
                  <h2 className="break-words text-xl font-semibold leading-relaxed">
                    {data.title}
                  </h2>
                  <p className="text-sm text-muted-foreground">{target.project.name}</p>
                </div>
                <dl className="grid grid-cols-2 gap-x-6 gap-y-5 text-sm">
                  <div className="flex flex-col gap-1.5">
                    <dt className="text-muted-foreground">负责人</dt>
                    <dd>{data.assignee?.displayName ?? '未分配'}</dd>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <dt className="text-muted-foreground">创建人</dt>
                    <dd>{data.createdBy.displayName}</dd>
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
                  <div className="col-span-2 flex flex-col gap-1.5">
                    <dt className="text-muted-foreground">最近更新</dt>
                    <dd>
                      <time dateTime={data.updatedAt}>{updateLabel(data.updatedAt, timezone)}</time>
                    </dd>
                  </div>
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
        <SheetFooter>
          {data && (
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
            >
              打开完整{target.type === 'task' ? '任务' : '需求'}
            </Button>
          )}
          <SheetClose render={<Button type="button" variant="secondary" />}>关闭详情</SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
