import { useDraggable } from '@dnd-kit/core';
import { GripVertical, MoreHorizontal, CalendarDays, GitBranch, UserRound } from 'lucide-react';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardContent, CardFooter, CardTitle } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import { PriorityBadge } from '@/components/business/priority-badge';
import { LabelBadges } from '@/features/labels';
import { taskStatusLabels } from '@/features/projects';
import { cn } from '@/lib/utils';
import { boardStatuses } from './board-policy';
import type { BoardAction } from './board-policy';
import type { TaskSummary } from './schemas';

export function TaskBoardCard({
  task,
  iterationName,
  disabled,
  saving,
  onOpen,
  onNavigate,
  onAction,
}: {
  task: TaskSummary;
  iterationName: string;
  disabled: boolean;
  saving: boolean;
  onOpen: () => void;
  onNavigate: (direction: -1 | 1) => void;
  onAction: (task: TaskSummary, action: BoardAction) => void;
}) {
  const terminal = task.status === 'done' || task.status === 'cancelled';
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, isDragging } = useDraggable({
    id: task.id,
    data: { task },
    disabled: disabled || terminal,
  });
  return (
    <div
      ref={setNodeRef}
      data-task-card={task.id}
      className={cn('pb-3', (isDragging || saving) && 'opacity-50')}
    >
      <Card size="sm">
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs text-muted-foreground">{task.code}</span>
            <div className="flex items-center">
              {!terminal && (
                <Button
                  ref={setActivatorNodeRef}
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="touch-none cursor-grab"
                  disabled={disabled}
                  {...attributes}
                  {...listeners}
                  aria-label={`拖动任务 ${task.title}`}
                >
                  <GripVertical />
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`任务操作 ${task.title}`}
                      disabled={disabled}
                    />
                  }
                >
                  <MoreHorizontal />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuGroup>
                    {terminal ? (
                      <DropdownMenuItem onClick={() => onAction(task, 'reopen')}>
                        重开到待办…
                      </DropdownMenuItem>
                    ) : (
                      <>
                        {boardStatuses
                          .filter((s) => s !== task.status)
                          .map((status) => (
                            <DropdownMenuItem key={status} onClick={() => onAction(task, status)}>
                              {status === 'done' ? '标记完成' : `移到${taskStatusLabels[status]}`}
                              {status === 'blocked' ? '…' : ''}
                            </DropdownMenuItem>
                          ))}
                        <DropdownMenuItem
                          variant="destructive"
                          onClick={() => onAction(task, 'cancel')}
                        >
                          取消任务…
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
          <CardTitle>
            <button
              type="button"
              onClick={onOpen}
              className="w-full break-words text-left hover:underline"
              data-board-open
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  onNavigate(event.key === 'ArrowDown' ? 1 : -1);
                }
              }}
              aria-label={`打开任务 ${task.title}`}
            >
              {task.title}
            </button>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <PriorityBadge priority={task.priority} compact />
            <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              <Avatar className="size-5 shrink-0" aria-hidden="true">
                <AvatarImage
                  src={task.assignee?.avatarUrl ?? undefined}
                  alt=""
                  referrerPolicy="no-referrer"
                />
                <AvatarFallback>
                  <UserRound className="size-3" />
                </AvatarFallback>
              </Avatar>
              <span className="truncate">{task.assignee?.displayName ?? '未分配'}</span>
            </span>
          </div>
          {task.labels?.length ? <LabelBadges labels={task.labels.slice(0, 3)} /> : null}
          {task.parentTaskId && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <GitBranch className="size-3" />
              子任务 · 状态独立
            </span>
          )}
        </CardContent>
        <CardFooter className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-3 py-1.5 text-xs text-muted-foreground">
          <span className="max-w-36 truncate" title={iterationName}>
            {iterationName}
          </span>
          {task.dueDate && (
            <span className="flex items-center gap-1">
              <CalendarDays className="size-3" />
              {task.dueDate}
            </span>
          )}
          {saving && <span role="status">正在保存…</span>}
        </CardFooter>
      </Card>
    </div>
  );
}
