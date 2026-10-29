import { ArrowUpRight } from 'lucide-react';
import { StatusBadge, StatusIcon } from '@/components/business/status-badge';
import { PriorityBadge } from '@/components/business/priority-badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { DetailTarget, MyTask } from './schemas';
export function calendarLabel(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(value + 'T12:00:00Z'));
}
export function updateLabel(value: string, timezone: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: timezone,
  }).format(new Date(value));
}
export function TaskItems({
  items,
  today,
  onOpen,
}: {
  items: MyTask[];
  today: string;
  onOpen: (target: DetailTarget) => void;
}) {
  return (
    <ul className="divide-y divide-border">
      {items.map((task) => (
        <li key={task.id}>
          <Button
            type="button"
            variant="ghost"
            className="h-auto w-full justify-start rounded-none px-5 py-4 text-left"
            onClick={() => onOpen({ type: 'task', id: task.id, project: task.project })}
          >
            <span className="flex min-w-0 flex-1 items-center gap-4">
              <StatusIcon status={task.status} className="shrink-0" />
              <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="truncate">{task.title}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {task.code} · {task.project.name}
                </span>
                <PriorityBadge priority={task.priority} />
              </span>
              <span className="hidden shrink-0 sm:block">
                <StatusBadge status={task.status} />
              </span>
              <span
                className={cn(
                  'shrink-0 text-xs tabular-nums text-muted-foreground',
                  task.dueDate && task.dueDate < today && 'text-destructive',
                )}
              >
                {task.dueDate ? calendarLabel(task.dueDate) : '无截止日期'}
              </span>
              <ArrowUpRight
                data-icon="inline-end"
                className="hidden text-muted-foreground lg:block"
              />
            </span>
          </Button>
        </li>
      ))}
    </ul>
  );
}
