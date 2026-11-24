import { TruncatedText } from '@/components/common/truncated-text';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { DataTable, DataTableValue } from '@/components/common/data-table';
import { withDetailReturn } from '@/lib/detail-navigation';
import { Link, useLocation } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Button } from '@/components/ui/button';
import { CardHeader, CardTitle } from '@/components/ui/card';
import { StatusBadge } from '@/components/business/status-badge';
import { paths } from '@/lib/paths';
import { CreateTaskDialog } from './task-create-dialog';
import { taskChildrenQuery } from './queries';
import type { TaskDetail, TaskSummary } from './schemas';

export function SubtaskPanel({
  tenantId,
  projectId,
  parent,
  archived,
}: {
  tenantId: string;
  projectId: string;
  parent: TaskDetail;
  archived: boolean;
}) {
  const location = useLocation();
  const source = location.pathname + location.search + location.hash;
  const taskLink = (id: string) => withDetailReturn(paths.task(tenantId, projectId, id), source);
  const parentTaskId = parent.parentTaskId;
  const query = useQuery({
    ...taskChildrenQuery(tenantId, projectId, parent.id),
    enabled: !parentTaskId,
  });

  const columns: ColumnDef<TaskSummary>[] = [
    {
      id: 'code',
      header: '编码',
      size: 136,
      accessorFn: (task) => (
        <span className="truncate font-mono text-xs text-muted-foreground">{task.code}</span>
      ),
      cell: DataTableValue,
    },
    {
      id: 'title',
      header: '子任务',
      size: 280,
      accessorFn: (task) => (
        <TruncatedText
          text={task.title}
          render={
            <Link
              to={taskLink(task.id)}

              className="min-w-0 truncate hover:underline"
            />
          }
        />
      ),
      cell: DataTableValue,
    },
    {
      id: 'status',
      header: '状态',
      size: 128,
      accessorFn: (task) => <StatusBadge status={task.status} />,
      cell: DataTableValue,
    },
  ];
  return (
    <div className="flex flex-col gap-3">
      <CardHeader className="flex flex-wrap items-center justify-between gap-3 px-0">
        <CardTitle>子任务</CardTitle>
        {parentTaskId && (
          <Link to={taskLink(parentTaskId)} className="text-sm text-primary hover:underline">
            返回父任务
          </Link>
        )}
        {!parentTaskId && !archived && !['done', 'cancelled'].includes(parent.status) && (
          <CreateTaskDialog tenantId={tenantId} projectId={projectId} parent={parent} />
        )}
      </CardHeader>
      {!parentTaskId &&
        (query.isError ? (
          <>
            <FeedbackDialog
              title="子任务加载失败。"
              message="子任务加载失败。"
              eventKey={query.errorUpdatedAt}
            />
            <Button type="button" variant="ghost" onClick={() => void query.refetch()}>
              重试
            </Button>
          </>
        ) : (
          <DataTable
            label="子任务列表"
            showHeading={false}
            showFooter={false}
            columns={columns}
            data={query.data?.items ?? []}
            isLoading={query.isPending}
            getRowId={(task) => task.id}
            resetKey={parent.id}
            growColumnId="title"
            maxVisibleRows={6}
            emptyState="还没有子任务"
          />
        ))}
    </div>
  );
}
