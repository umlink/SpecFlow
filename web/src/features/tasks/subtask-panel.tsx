import { withDetailReturn } from '@/lib/detail-navigation';
import { useLocation } from 'react-router';
import { useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Link, useNavigate } from 'react-router';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/business/status-badge';
import { paths } from '@/lib/paths';
import { listChildTasks } from './api';
import { CreateTaskDialog } from './task-create-dialog';
import type { TaskDetail } from './schemas';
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
  const navigate = useNavigate();
  const location = useLocation();
  const source = location.pathname + location.search + location.hash;
  const query = useQuery({
    queryKey: ['tenant', tenantId, 'project', projectId, 'task-children', parent.id],
    queryFn: ({ signal }) => listChildTasks(tenantId, projectId, parent.id, signal),
    enabled: !parent.parentTaskId,
    gcTime: 0,
  });
  const viewport = useRef<HTMLDivElement>(null);
  const rows = query.data?.items ?? [];
  // This virtualizer is local to the bounded child list, following the task-list convention.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => viewport.current,
    estimateSize: () => 44,
    overscan: 6,
  });
  if (parent.parentTaskId)
    return (
      <Card>
        <CardHeader>
          <CardTitle>父任务</CardTitle>
          <CardDescription>父子任务状态与事实独立维护，不自动联动。</CardDescription>
        </CardHeader>
        <CardContent>
          <Link to={withDetailReturn(paths.task(tenantId, projectId, parent.parentTaskId), source)}>
            返回父任务
          </Link>
        </CardContent>
      </Card>
    );
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle>子任务</CardTitle>
          {!archived && !['done', 'cancelled'].includes(parent.status) && (
            <CreateTaskDialog
              tenantId={tenantId}
              projectId={projectId}
              parent={parent}
              onCreated={(task) =>
                void navigate(withDetailReturn(paths.task(tenantId, projectId, task.id), source))
              }
            />
          )}
        </div>
        <CardDescription>
          支持一层、最多 100
          项；创建时默认沿用父任务归属，之后独立维护。父任务状态及估算不自动汇总；项目统计按每条任务与工时记录计数。
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {query.isPending ? (
          <Skeleton className="h-24 w-full" />
        ) : query.isError ? (
          <Alert variant="destructive">
            <AlertDescription>
              子任务加载失败。
              <Button type="button" variant="ghost" onClick={() => void query.refetch()}>
                重试
              </Button>
            </AlertDescription>
          </Alert>
        ) : (
          <>
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              <p>
                完成 {query.data.completed} / {query.data.total - query.data.cancelled} 项（取消{' '}
                {query.data.cancelled} 项）
              </p>
              <p>子任务有效估算 {query.data.estimateHours}h</p>
              <p>
                子任务实际 {query.data.actualHours}h（含取消任务 {query.data.cancelledActualHours}
                h）
              </p>
              <p>父任务直接记录 {query.data.parentActualHours}h</p>
            </div>
            {rows.length ? (
              <div ref={viewport} className="max-h-72 overflow-auto rounded-lg border">
                <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
                  {virtualizer.getVirtualItems().map((virtual) => {
                    const task = rows[virtual.index];
                    return task ? (
                      <Link
                        key={task.id}
                        to={withDetailReturn(paths.task(tenantId, projectId, task.id), source)}
                        className="absolute left-0 top-0 flex w-full items-center gap-3 px-3 text-sm hover:bg-accent"
                        style={{
                          height: virtual.size,
                          transform: `translateY(${virtual.start}px)`,
                        }}
                      >
                        <span className="font-mono text-xs text-muted-foreground">{task.code}</span>
                        <span className="min-w-0 flex-1 truncate">{task.title}</span>
                        <StatusBadge status={task.status} />
                      </Link>
                    ) : null;
                  })}
                </div>
              </div>
            ) : (
              <p className="py-3 text-sm text-muted-foreground">
                还没有子任务，可将大任务拆成独立推进的小项。
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
