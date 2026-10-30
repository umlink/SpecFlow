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
    <div>
      <div
        aria-hidden="true"
        className="hidden grid-cols-[minmax(0,1fr)_100px_100px_100px_16px] items-center gap-5 border-b bg-muted/25 px-5 py-2.5 text-xs text-muted-foreground md:grid"
      >
        <span>任务 / 项目</span>
        <span>状态</span>
        <span>优先级</span>
        <span className="text-right">截止日期</span>
        <span />
      </div>
      <ul className="divide-y divide-border">
        {items.map((task) => (
          <li key={task.id}>
            <Button
              type="button"
              variant="ghost"
              className="h-auto w-full justify-start rounded-none px-5 py-3.5 text-left font-normal whitespace-normal"
              onClick={() => onOpen({ type: 'task', id: task.id, project: task.project })}
            >
              <span className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-2 md:grid-cols-[minmax(0,1fr)_100px_100px_100px_16px]">
                <span className="flex min-w-0 items-start gap-3">
                  <StatusIcon status={task.status} className="mt-0.5 shrink-0" />
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className="line-clamp-2 break-words font-medium [overflow-wrap:anywhere]">
                      {task.title}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {task.code} · {task.project.name}
                    </span>
                  </span>
                </span>
                <span>
                  <StatusBadge status={task.status} />
                </span>
                <span className="pl-7 md:pl-0">
                  <PriorityBadge priority={task.priority} />
                </span>
                <span
                  className={cn(
                    'text-right text-xs tabular-nums text-muted-foreground',
                    task.dueDate && task.dueDate < today && 'text-destructive',
                  )}
                >
                  {task.dueDate ? calendarLabel(task.dueDate) : '无截止日期'}
                </span>
                <ArrowUpRight
                  data-icon="inline-end"
                  className="hidden text-muted-foreground md:block"
                />
              </span>
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
