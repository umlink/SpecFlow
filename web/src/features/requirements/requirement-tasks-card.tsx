import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { listTasks } from '@/features/tasks';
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
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { retryReadFailure } from '@/lib/api/client';
import { paths } from '@/lib/paths';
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
  const preview = useQuery({
    queryKey: [
      'tenant',
      tenantId,
      'project',
      projectId,
      'tasks',
      'preview',
      { requirementId, limit: 8 },
    ],
    queryFn: ({ signal }) => listTasks(tenantId, projectId, { requirementId }, null, 8, signal),
    staleTime: 15000,
    retry: retryReadFailure,
    enabled,
  });
  const counts = summary.data?.counts;
  const effective = counts ? counts.todo + counts.in_progress + counts.blocked + counts.done : 0;
  const source = `${paths.requirement(tenantId, projectId, requirementId)}?tab=overview#related-tasks`;
  return (
    <Card id="related-tasks" className="scroll-mt-6">
      <CardHeader>
        <CardTitle>关联任务</CardTitle>
        <CardDescription>任务执行参考，不代表需求验收。显示最近更新的前 8 项。</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {summary.isError || preview.isError ? (
          <Alert variant="destructive">
            <AlertTitle>关联任务加载失败</AlertTitle>
            <AlertDescription>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  void summary.refetch();
                  void preview.refetch();
                }}
              >
                重新加载任务
              </Button>
            </AlertDescription>
          </Alert>
        ) : summary.isPending || preview.isPending ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <>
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
            {preview.data?.items.length ? (
              <ul className="divide-y">
                {preview.data.items.map((task) => (
                  <li key={task.id} className="py-3">
                    <Link
                      to={withDetailReturn(paths.task(tenantId, projectId, task.id), source)}
                      className="flex flex-wrap items-center gap-2"
                    >
                      <span className="font-mono text-xs text-muted-foreground">{task.code}</span>
                      <span className="min-w-0 flex-1 break-words">{task.title}</span>
                      {task.parentTaskId && (
                        <span className="text-xs text-muted-foreground">子任务</span>
                      )}
                      <StatusBadge status={task.status} />
                      <span className="text-xs text-muted-foreground">
                        {task.assignee?.displayName ?? '未分配'} · {task.dueDate ?? '无截止日期'}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>还没有关联任务</EmptyTitle>
                  <EmptyDescription>
                    {canCreate
                      ? '可以手工新建任务，或先用 AI 分析澄清需求，再拆解成草稿并确认创建。'
                      : '当前需求只读，可查看已有任务；新增任务须满足需求状态和项目写入条件。'}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </>
        )}
      </CardContent>
      <CardFooter className="flex flex-wrap gap-2">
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
              <Link to={`${requirementTasksPath(tenantId, projectId, requirementId)}&newTask=1`} />
            }
          >
            手工新建任务
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}
