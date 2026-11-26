import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { DataTable } from '@/components/common/data-table';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { Button } from '@/components/ui/button';
import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import {
  taskListQuery,
  taskTableColumns,
  useTaskInlineEdit,
  TaskInlineEditFeedback,
} from '@/features/tasks';
import { projectIterationsQuery } from '@/features/iterations';
import { useProjectAccess } from '@/features/projects';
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
  const navigate = useNavigate();
  const { canWrite } = useProjectAccess(tenantId, projectId);
  const edit = useTaskInlineEdit(tenantId, projectId, canWrite);
  const iterations = useQuery({ ...projectIterationsQuery(tenantId, projectId), enabled });
  const iterationNames = new Map(
    (iterations.data?.items ?? []).map((item) => [item.id, item.name]),
  );
  const summary = useQuery({
    ...requirementTaskSummaryQuery(tenantId, projectId, requirementId),
    enabled,
  });
  const tasks = useInfiniteQuery({
    ...taskListQuery(tenantId, projectId, { requirementId }),
    enabled,
  });
  const error = summary.error ?? tasks.error ?? iterations.error;
  const accessLost = [summary.error, tasks.error, iterations.error].some(
    (error) => error instanceof ApiError && [401, 403, 404].includes(error.status ?? 0),
  );
  const counts = accessLost ? undefined : summary.data?.counts;
  const effective = counts ? counts.todo + counts.in_progress + counts.blocked + counts.done : 0;
  const source = `${paths.requirement(tenantId, projectId, requirementId)}?tab=tasks#related-tasks`;
  const rows = accessLost ? [] : (tasks.data?.pages.flatMap((page) => page.items) ?? []);
  const columns = taskTableColumns(iterationNames, edit, (task) => {
    void navigate(withDetailReturn(paths.task(tenantId, projectId, task.id), source));
  });
  return (
    <section id="related-tasks" className="flex min-w-0 flex-col gap-4 scroll-mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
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
        {canCreate && (
          <Button
            size="sm"
            variant="secondary"
            className="ml-auto"
            render={
              <Link to={`${requirementTasksPath(tenantId, projectId, requirementId)}&newTask=1`} />
            }
          >
            手工新建任务
          </Button>
        )}
      </div>
      <TaskInlineEditFeedback
        edit={edit}
        tenantId={tenantId}
        projectId={projectId}
        iterationNames={iterationNames}
        iterationStates={
          new Map((iterations.data?.items ?? []).map((item) => [item.id, item.status]))
        }
        canWrite={canWrite}
      />
      <FeedbackDialog
        title="关联任务加载失败"
        message={error ? '请重新加载关联任务。' : null}
        eventKey={error}
      />
      {Boolean(error) && (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            void summary.refetch();
            void (tasks.isFetchNextPageError ? tasks.fetchNextPage() : tasks.refetch());
            void iterations.refetch();
          }}
        >
          重新加载任务
        </Button>
      )}
      {!accessLost && (tasks.isPending || rows.length > 0) ? (
        <DataTable
          label="关联任务列表"
          showHeading={false}
          columns={columns}
          data={rows}
          isLoading={tasks.isPending || iterations.isPending}
          isRefreshing={tasks.isRefetching}
          getRowId={(task) => task.id}
          resetKey={requirementId}
          growColumnId="title"
          bordered
          maxVisibleRows={8}
          totalCount={tasks.data?.pages[0]?.total}
          hasMore={tasks.hasNextPage}
          isLoadingMore={tasks.isFetchingNextPage}
          onLoadMore={() => {
            void tasks.fetchNextPage();
          }}
        />
      ) : !error ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>还没有关联任务</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : null}
    </section>
  );
}
