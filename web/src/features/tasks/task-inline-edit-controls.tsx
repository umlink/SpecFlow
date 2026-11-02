import { ChevronDown } from 'lucide-react';
import { StatusBadge } from '@/components/business/status-badge';
import { PriorityBadge } from '@/components/business/priority-badge';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import { canActOnTask, type BoardAction } from './board-policy';
import { taskPrioritySchema, taskStatusSchema, type TaskSummary } from './schemas';
import { taskStatusLabels } from '@/features/projects';
import { TaskBoardActionDialog } from './task-board-action-dialog';
import type { TaskInlineEdit } from './use-task-inline-edit';

const triggerClass =
  'flex h-8 min-w-0 items-center gap-0.5 rounded-md text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-60';

export function TaskInlineField({
  task,
  field,
  edit,
}: {
  task: TaskSummary;
  field: 'status' | 'priority';
  edit: TaskInlineEdit;
}) {
  const label = field === 'status' ? '状态' : '优先级';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={edit.disabled}
        aria-label={`修改任务 ${task.code} 的${label}`}
        render={<button type="button" className={triggerClass} />}
      >
        {field === 'status' ? (
          <StatusBadge status={task.status} />
        ) : (
          <PriorityBadge priority={task.priority} compact />
        )}
        <ChevronDown className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-40">
        {field === 'priority' ? (
          taskPrioritySchema.options.map((priority) => (
            <DropdownMenuItem
              key={priority}
              disabled={priority === task.priority || edit.disabled}
              onClick={() => edit.startPriority(task, priority)}
            >
              <PriorityBadge priority={priority} />
            </DropdownMenuItem>
          ))
        ) : task.status === 'done' || task.status === 'cancelled' ? (
          <DropdownMenuItem
            onClick={() => edit.startStatus(task, 'reopen')}
            disabled={edit.disabled}
          >
            重开为待办
          </DropdownMenuItem>
        ) : (
          taskStatusSchema.options.map((status) => {
            const action: BoardAction = status === 'cancelled' ? 'cancel' : status;
            return (
              <DropdownMenuItem
                key={status}
                disabled={edit.disabled || !canActOnTask(task.status, action)}
                onClick={() => edit.startStatus(task, action)}
              >
                <StatusBadge status={status} label={taskStatusLabels[status]} />
              </DropdownMenuItem>
            );
          })
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function TaskInlineEditFeedback({
  edit,
  tenantId,
  projectId,
  iterationNames,
  iterationStates,
  canWrite,
}: {
  edit: TaskInlineEdit;
  tenantId: string;
  projectId: string;
  iterationNames: Map<string, string>;
  iterationStates: Map<string, string>;
  canWrite: boolean;
}) {
  const request = edit.request;
  return (
    <>
      {edit.notice && (
        <p role="status" className="text-sm text-muted-foreground">
          {edit.notice}
        </p>
      )}
      {edit.pending && (
        <p role="status" className="text-xs text-muted-foreground">
          正在保存任务…
        </p>
      )}
      {edit.unknown && !edit.showDialog && (
        <Alert variant="destructive">
          <AlertDescription>
            <p>{edit.error}</p>
            <Button variant="outline" size="sm" onClick={edit.reopenDialog}>
              回查原任务
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {request &&
        edit.showDialog &&
        (request.kind === 'status' ? (
          <TaskBoardActionDialog
            key={`${request.task.id}:status`}
            request={request}
            tenantId={tenantId}
            projectId={projectId}
            iterationNames={iterationNames}
            iterationStates={iterationStates}
            pending={edit.pending}
            submitDisabled={!canWrite || edit.needsRefresh}
            error={edit.error}
            unknown={edit.unknown}
            onSubmit={edit.submit}
            onClose={edit.close}
            onRefresh={edit.refresh}
            returnLabel="返回列表"
          />
        ) : (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open) edit.close();
            }}
          >
            <DialogContent>
              <DialogHeader>
                <DialogTitle>修改任务优先级</DialogTitle>
                <DialogDescription>
                  {request.task.code} · {request.task.title}；当前 {request.task.priority}，目标{' '}
                  {request.priority}。
                </DialogDescription>
              </DialogHeader>
              {edit.error && (
                <Alert variant="destructive">
                  <AlertDescription>{edit.error}</AlertDescription>
                </Alert>
              )}
              <DialogFooter>
                <Button
                  variant="outline"
                  disabled={edit.pending || edit.reading}
                  onClick={edit.close}
                >
                  {edit.unknown ? '稍后回查' : '返回列表'}
                </Button>
                {edit.error && (
                  <Button
                    variant="outline"
                    disabled={edit.pending || edit.reading}
                    onClick={() => void edit.refresh()}
                  >
                    {edit.reading ? '正在回查…' : edit.unknown ? '回查任务状态' : '加载最新任务'}
                  </Button>
                )}
                <Button
                  disabled={
                    !canWrite || edit.pending || edit.reading || edit.unknown || edit.needsRefresh
                  }
                  onClick={() => edit.submit()}
                >
                  确认更新优先级
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        ))}
    </>
  );
}
