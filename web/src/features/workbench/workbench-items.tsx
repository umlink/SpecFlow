import {
  ArrowUpRight,
  Circle,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleOff,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { DetailTarget, MyTask } from './schemas';
const labels: Record<string, string> = {
  todo: '待办',
  in_progress: '进行中',
  blocked: '阻塞',
  done: '已完成',
  cancelled: '已取消',
  draft: '草案',
  confirmed: '已确认',
};
export function StatusBadge({ status }: { status: string }) {
  const Icon =
    status === 'blocked'
      ? CircleAlert
      : status === 'done'
        ? CircleCheck
        : status === 'cancelled'
          ? CircleOff
          : status === 'in_progress'
            ? Circle
            : CircleDashed;
  return (
    <Badge variant={status === 'blocked' ? 'destructive' : 'outline'}>
      <Icon data-icon="inline-start" />
      {labels[status] ?? status}
    </Badge>
  );
}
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
              <CircleDashed className="shrink-0 text-muted-foreground" />
              <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="truncate">{task.title}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {task.code} · {task.project.name} · {task.priority}
                </span>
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
