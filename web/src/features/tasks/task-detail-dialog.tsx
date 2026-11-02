import { lazy, Suspense, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { Maximize, Minimize } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogHeader,
  DialogDescription,
} from '@/components/ui/dialog';
import { TaskNavigationSurface, UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { projectQuery } from '@/features/projects';
import { ProjectError } from '@/features/projects/project-feedback';
import { withoutTaskDialog } from '@/lib/task-navigation';
import { cn } from '@/lib/utils';

const TaskDetailContent = lazy(() =>
  import('./task-detail-page').then((mod) => ({ default: mod.TaskDetailContent })),
);

function TaskDetailDialog({
  tenantId,
  projectId,
  taskId,
  onClose,
}: {
  tenantId: string;
  projectId: string;
  taskId: string;
  onClose: () => void;
}) {
  const [full, setFull] = useState(false);
  const [dirty, setDirty] = useState(false);
  const valid = z.uuid().safeParse(projectId).success && z.uuid().safeParse(taskId).success;
  const project = useQuery({
    ...projectQuery(tenantId, projectId),
    enabled: valid,
    staleTime: 0,
    refetchOnMount: 'always',
  });
  return (
    <TaskNavigationSurface>
      <UnsavedNavigation dirty={dirty} />
      <Dialog
        open
        onOpenChange={(open, details) => {
          if (!open && full && details.reason === 'escape-key') {
            setFull(false);
            return;
          }
          if (!open) onClose();
        }}
      >
        <DialogContent
          className={cn(
            'sm:max-w-[min(960px,90vw)]',
            full ? 'h-[calc(100dvh-2rem)] sm:max-w-[calc(100vw-2rem)]' : 'max-h-[85vh]',
          )}
        >
          <DialogHeader>
            <div className="flex items-center justify-between gap-3 pr-6">
              <DialogTitle>任务详情</DialogTitle>
              <Button type="button" variant="ghost" size="sm" onClick={() => setFull(!full)}>
                {full ? (
                  <Minimize data-icon="inline-start" />
                ) : (
                  <Maximize data-icon="inline-start" />
                )}
                {full ? '退出全屏' : '全屏查看'}
              </Button>
            </div>
            <DialogDescription>
              {project.isSuccess && project.isFetchedAfterMount ? `${project.data.name} · ` : ''}
              关闭后返回原页面，未保存的修改会先提示确认。
            </DialogDescription>
          </DialogHeader>
          {!valid ? (
            <p role="alert">任务地址无效，请从原页面重新打开。</p>
          ) : project.isError ? (
            <ProjectError error={project.error} onRetry={() => void project.refetch()} />
          ) : !project.isFetchedAfterMount ? (
            <Skeleton className="h-64 w-full" />
          ) : (
            <Suspense fallback={<Skeleton className="h-64 w-full" />}>
              <TaskDetailContent
                tenantId={tenantId}
                projectId={projectId}
                taskId={taskId}
                onDirtyChange={setDirty}
                onDeleted={onClose}
              />
            </Suspense>
          )}
        </DialogContent>
      </Dialog>
    </TaskNavigationSurface>
  );
}

export function TaskDetailDialogHost() {
  const { tenantId = '', projectId: routeProjectId = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const taskId = params.get('taskId');
  const projectId = params.get('taskProjectId') ?? routeProjectId;
  if (!taskId) return null;
  return (
    <TaskDetailDialog
      key={`${tenantId}:${projectId}:${taskId}`}
      tenantId={tenantId}
      projectId={projectId}
      taskId={taskId}
      onClose={() =>
        void navigate(withoutTaskDialog(location.pathname + location.search + location.hash), {
          replace: true,
        })
      }
    />
  );
}
