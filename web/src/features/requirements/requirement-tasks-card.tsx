import { TruncatedText } from '@/components/common/truncated-text';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Link } from 'react-router';
import { FileCode2 } from 'lucide-react';
import { requirementPlansQuery, TaskTechnicalPlanPanel, planStatusLabels } from '@/features/tasks';
import type { RequirementPlanItem } from '@/features/tasks';
import { DataTable } from '@/components/common/data-table';
import { StatusBadge } from '@/components/business/status-badge';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { paths } from '@/lib/paths';
import { ApiError } from '@/lib/api/client';
import { requirementTasksPath, withDetailReturn } from '@/lib/detail-navigation';
import { requirementTaskSummaryQuery } from './queries';

export function RequirementTasksCard({
  tenantId,
  projectId,
  requirementId,
  enabled,
  canCreate = true,
}: {
  tenantId: string;
  projectId: string;
  requirementId: string;
  enabled: boolean;
  canCreate?: boolean;
}) {
  const summary = useQuery({
    ...requirementTaskSummaryQuery(tenantId, projectId, requirementId),
    enabled,
  });
  const plans = useInfiniteQuery({
    ...requirementPlansQuery(tenantId, projectId, requirementId),
    enabled,
  });
  const [selected, setSelected] = useState<RequirementPlanItem | null>(null);
  const accessLost = [summary.error, plans.error].some(
    (error) => error instanceof ApiError && [401, 403, 404].includes(error.status ?? 0),
  );
  const counts = accessLost ? undefined : summary.data?.counts;
  const effective = counts ? counts.todo + counts.in_progress + counts.blocked + counts.done : 0;
  const source = `${paths.requirement(tenantId, projectId, requirementId)}?tab=tasks#related-tasks`;
  const rows = accessLost ? [] : (plans.data?.pages.flatMap((page) => page.items) ?? []);
  const first = accessLost ? undefined : plans.data?.pages[0];
  const columns: ColumnDef<RequirementPlanItem>[] = [
    {
      id: 'task',
      header: '任务',
      size: 280,
      cell: ({ row: { original: t } }) => (
        <TruncatedText
          text={t.title}
          render={
            <Link
              to={withDetailReturn(paths.task(tenantId, projectId, t.id), source)}
              className="flex min-w-0 gap-2"
            />
          }
        >
          <span className="shrink-0 text-xs text-muted-foreground">{t.code}</span>
          <span data-overflow-text className="min-w-0 truncate">
            {t.title}
          </span>
        </TruncatedText>
      ),
    },
    {
      id: 'status',
      header: '任务状态',
      size: 100,
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      id: 'plan',
      header: '技术方案',
      size: 110,
      cell: ({ row }) => (
        <Badge variant="secondary">{planStatusLabels[row.original.plan.status]}</Badge>
      ),
    },
    {
      id: 'action',
      header: '操作',
      size: 100,
      cell: ({ row }) => (
        <Button
          variant="ghost"
          size="sm"
          aria-label={`查看 ${row.original.code} 技术方案`}
          onClick={() => setSelected(row.original)}
        >
          <FileCode2 data-icon="inline-start" />
          查看方案
        </Button>
      ),
    },
  ];
  return (
    <>
      <Card variant="section" id="related-tasks" className="scroll-mt-6 border-b-0 pt-0">
        <CardHeader>
          <CardTitle>关联任务</CardTitle>
          <CardDescription>
            每个任务独立保存技术方案，执行前生成；任务完成不代表需求验收。
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {counts && (
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              <span>有效 {effective} 项</span>
              <span>
                已完成 {counts.done} 项 ·{' '}
                {effective ? `${Math.round((counts.done / effective) * 100)}%` : '完成率不适用'}
              </span>
              <Link
                to={requirementTasksPath(tenantId, projectId, requirementId, 'blocked')}
                className="underline"
              >
                阻塞 {counts.blocked} 项
              </Link>
              <span className="text-muted-foreground">已取消 {counts.cancelled} 项</span>
            </p>
          )}
          {first && (
            <p className="text-sm text-muted-foreground">
              共 {first.total} 项任务 · 方案未生成 {first.missing} 项 · 已加载方案需更新{' '}
              {rows.filter((r) => r.plan.status === 'stale').length} 项
            </p>
          )}
          {(summary.isError || plans.isError) && (
            <>
              <FeedbackDialog
                title="关联任务加载失败"
                message="请重新加载关联任务。"
                eventKey={summary.error ?? plans.error}
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  void summary.refetch();
                  void (plans.isFetchNextPageError ? plans.fetchNextPage() : plans.refetch());
                }}
              >
                重新加载任务
              </Button>
            </>
          )}
          {summary.isPending || plans.isPending ? (
            <Skeleton className="h-24 w-full" />
          ) : rows.length ? (
            <>
              <DataTable
                label="关联任务技术方案"
                showHeading={false}
                columns={columns}
                data={rows}
                getRowId={(r) => r.id}
                resetKey={requirementId}
                bordered={false}
                growColumnId="task"
                maxVisibleRows={8}
                showFooter={false}
              />
              {plans.hasNextPage && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={plans.isFetchingNextPage}
                  onClick={() => void plans.fetchNextPage()}
                >
                  {plans.isFetchingNextPage ? '加载中…' : '加载更多任务方案'}
                </Button>
              )}
            </>
          ) : !summary.isError && !plans.isError ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>还没有关联任务</EmptyTitle>
                <EmptyDescription>
                  {canCreate
                    ? '可以手工新建任务，或先用 AI 分析澄清需求，再拆解成草稿并确认创建。'
                    : '当前需求只读，可查看已有任务。'}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : null}
        </CardContent>
        <CardFooter className="flex flex-wrap gap-2 border-t-0">
          <Button
            variant="secondary"
            size="sm"
            render={<Link to={requirementTasksPath(tenantId, projectId, requirementId)} />}
          >
            查看全部关联任务
          </Button>
          {canCreate && (
            <Button
              size="sm"
              variant="secondary"
              render={
                <Link
                  to={`${requirementTasksPath(tenantId, projectId, requirementId)}&newTask=1`}
                />
              }
            >
              手工新建任务
            </Button>
          )}
        </CardFooter>
      </Card>
      <Sheet
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <SheetContent style={{ width: 'min(48rem, 100vw)', maxWidth: '100vw' }}>
          <SheetHeader>
            <SheetTitle>{selected?.code} · 技术方案</SheetTitle>
            <SheetDescription>{selected?.title}</SheetDescription>
          </SheetHeader>
          {selected && (
            <ScrollArea className="min-h-0 flex-1" contentClassName="flex flex-col gap-4 px-4 pb-6">
              <Button
                variant="secondary"
                size="sm"
                render={
                  <Link
                    to={withDetailReturn(paths.task(tenantId, projectId, selected.id), source)}
                  />
                }
              >
                打开关联任务
              </Button>
              <TaskTechnicalPlanPanel
                key={selected.id}
                tenantId={tenantId}
                projectId={projectId}
                taskId={selected.id}
                readOnly
              />
            </ScrollArea>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
