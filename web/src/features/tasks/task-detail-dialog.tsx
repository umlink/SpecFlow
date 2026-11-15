import { lazy, Suspense, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { Maximize, Minimize, XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  TaskDetailSkeleton,
  TaskDetailPropertiesSkeleton,
  TaskDetailFooterSkeleton,
} from './task-detail-skeleton';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogHeader,
  DialogDescription,
} from '@/components/ui/dialog';
import { TaskNavigationSurface, UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { TaskDetailHeaderSlotsProvider } from './task-detail-header-slot';
import { projectQuery } from '@/features/projects';
import { ProjectError } from '@/features/projects/project-feedback';
import { detailReturnPath } from '@/lib/detail-navigation';
import { paths } from '@/lib/paths';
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
  const [taskMeta, setTaskMeta] = useState<{
    title: string;
    code: string;
    requirementTitle?: string;
    iterationName?: string;
  } | null>(null);
  const [titleContainer, setTitleContainer] = useState<HTMLSpanElement | null>(null);
  const [controlsContainer, setControlsContainer] = useState<HTMLDivElement | null>(null);
  const [footerContainer, setFooterContainer] = useState<HTMLDivElement | null>(null);
  const location = useLocation();
  const returnPath = detailReturnPath(
    new URLSearchParams(location.search).get('returnTo'),
    tenantId,
    projectId,
  );
  const valid = z.uuid().safeParse(projectId).success && z.uuid().safeParse(taskId).success;
  const project = useQuery({
    ...projectQuery(tenantId, projectId),
    enabled: valid,
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const projectName = project.isSuccess && project.isFetchedAfterMount ? project.data.name : '';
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
          scrollable={false}
          showCloseButton={false}
          className={cn(
            'flex flex-col gap-0 overflow-hidden p-0',
            'sm:max-w-[min(960px,90vw)]',
            // Fixed height so switching tabs never resizes the dialog.
            full ? 'h-[calc(100dvh-2rem)] sm:max-w-[calc(100vw-2rem)]' : 'h-[85vh]',
          )}
        >
          <TaskDetailHeaderSlotsProvider
            title={titleContainer}
            controls={controlsContainer}
            footer={footerContainer}
          >
            <DialogHeader className="flex flex-col gap-3 border-b p-4">
              <div className="flex flex-row items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  {/* 可访问名保持「任务详情」稳定；可见文本由正文经插槽渲染（任务名称与点击编辑）。 */}
                  <DialogTitle
                    className="h-8 text-[18px] leading-8 font-semibold"
                    aria-label="任务详情"
                  >
                    <span
                      ref={setTitleContainer}
                      className="block min-w-0 empty:hidden"
                      data-slot="task-detail-title"
                    />
                    {!taskMeta && (
                      <span
                        aria-hidden="true"
                        className="inline-block h-6 w-64 max-w-full animate-pulse rounded-md bg-muted align-middle"
                      />
                    )}
                  </DialogTitle>
                  <DialogDescription className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1">
                    {!taskMeta && (
                      <span
                        aria-hidden="true"
                        className="inline-block h-5 w-80 max-w-full animate-pulse rounded-md bg-muted"
                      />
                    )}
                    {taskMeta && (
                      <>
                        {[
                          projectName && <span>{projectName}</span>,
                          taskMeta?.requirementTitle && <span>{taskMeta.requirementTitle}</span>,
                          taskMeta?.iterationName && <span>{taskMeta.iterationName}</span>,
                          taskMeta && (
                            <Link
                              to={returnPath ?? paths.tasks(tenantId, projectId)}
                              className="font-mono hover:text-foreground"
                            >
                              {taskMeta.code}
                            </Link>
                          ),
                        ]
                          .filter(Boolean)
                          .map((part, index) => (
                            <span key={index} className="inline-flex items-center gap-1.5">
                              {index > 0 && <span aria-hidden="true">·</span>}
                              {part}
                            </span>
                          ))}
                      </>
                    )}
                  </DialogDescription>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={full ? '退出全屏' : '全屏查看'}
                    title={full ? '退出全屏' : '全屏查看'}
                    onClick={() => setFull(!full)}
                  >
                    {full ? <Minimize className="size-5" /> : <Maximize className="size-5" />}
                  </Button>
                  <DialogClose
                    data-task-detail-navigation
                    render={<Button type="button" variant="ghost" size="icon" />}
                  >
                    <XIcon className="size-5" />
                    <span className="sr-only">关闭</span>
                  </DialogClose>
                </div>
              </div>
              <div
                ref={setControlsContainer}
                data-slot="task-detail-header-controls"
                className="empty:hidden"
              >
                {!taskMeta && <TaskDetailPropertiesSkeleton />}
              </div>
            </DialogHeader>
            <ScrollArea className="flex-1" viewportClassName="p-4">
              {!valid ? (
                <p role="alert">任务地址无效，请从原页面重新打开。</p>
              ) : project.isError ? (
                <ProjectError error={project.error} onRetry={() => void project.refetch()} />
              ) : !project.isFetchedAfterMount ? (
                <TaskDetailSkeleton />
              ) : (
                <Suspense fallback={<TaskDetailSkeleton />}>
                  <TaskDetailContent
                    tenantId={tenantId}
                    projectId={projectId}
                    taskId={taskId}
                    onDirtyChange={setDirty}
                    onTaskMetaChange={setTaskMeta}
                    onDeleted={onClose}
                  />
                </Suspense>
              )}
            </ScrollArea>
            <div
              ref={setFooterContainer}
              data-slot="task-detail-footer"
              className="empty:hidden shrink-0 border-t bg-popover"
            >
              {!taskMeta && <TaskDetailFooterSkeleton />}
            </div>
          </TaskDetailHeaderSlotsProvider>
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
