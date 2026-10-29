import { ArrowDown, Flag } from 'lucide-react';
import { cn } from '@/lib/utils';

const priorities = {
  P0: { label: '紧急', tone: 'danger' },
  P1: { label: '高', tone: 'blocked' },
  P2: { label: '普通', tone: 'progress' },
  P3: { label: '低', tone: 'todo' },
} as const;

export function PriorityBadge({
  priority,
  compact = false,
  className,
}: {
  priority: string;
  compact?: boolean;
  className?: string;
}) {
  const appearance = Object.hasOwn(priorities, priority)
    ? priorities[priority as keyof typeof priorities]
    : undefined;
  const Icon = priority === 'P3' ? ArrowDown : Flag;
  return (
    <span
      data-priority={priority}
      className={cn(
        'inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-medium text-[var(--status-label)]',
        className,
      )}
      aria-label={appearance ? `${priority} ${appearance.label}` : priority}
    >
      <Icon
        className="size-3.5 shrink-0"
        aria-hidden="true"
        style={{ color: `var(--status-${appearance?.tone ?? 'todo'})` }}
      />
      {priority}
      {!compact && appearance && ` ${appearance.label}`}
    </span>
  );
}
