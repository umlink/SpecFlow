import {
  Archive,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleOff,
  CircleX,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

const appearances = {
  todo: { label: '待办', tone: 'todo', icon: CircleDashed },
  reported: { label: '待处理', tone: 'todo', icon: CircleDashed },
  waiting_design: { label: '待需求设计', tone: 'confirmed', icon: CircleDot },
  ready_for_retest: { label: '待复测', tone: 'confirmed', icon: CircleDot },
  closed: { label: '已关闭', tone: 'cancelled', icon: CircleOff },
  reopened: { label: '已重开', tone: 'progress', icon: CircleDot },
  pending: { label: '待执行', tone: 'todo', icon: CircleDashed },
  passed: { label: '已通过', tone: 'done', icon: CircleCheck },
  mock_passed: { label: 'Mock 通过', tone: 'confirmed', icon: CircleDot },
  draft: { label: '草案', tone: 'todo', icon: CircleDashed },
  not_started: { label: '待开始', tone: 'todo', icon: CircleDashed },
  in_development: { label: '开发中', tone: 'progress', icon: CircleDot },
  in_testing: { label: '测试中', tone: 'progress', icon: CircleDot },
  pending_release: { label: '待发布', tone: 'confirmed', icon: CircleCheck },
  published: { label: '已发布', tone: 'done', icon: CircleCheck },
  planned: { label: '计划中', tone: 'todo', icon: CircleDashed },
  confirmed: { label: '已确认', tone: 'confirmed', icon: CircleCheck },
  in_progress: { label: '进行中', tone: 'progress', icon: CircleDot },
  active: { label: '进行中', tone: 'progress', icon: CircleDot },
  blocked: { label: '阻塞', tone: 'blocked', icon: CircleAlert },
  done: { label: '已完成', tone: 'done', icon: CircleCheck },
  completed: { label: '已完成', tone: 'done', icon: CircleCheck },
  cancelled: { label: '已取消', tone: 'cancelled', icon: CircleOff },
  archived: { label: '已归档', tone: 'cancelled', icon: Archive },
  failed: { label: '失败', tone: 'danger', icon: CircleX },
  overdue: { label: '逾期', tone: 'danger', icon: CircleAlert },
} as const;

function appearanceFor(status: string) {
  return Object.hasOwn(appearances, status)
    ? appearances[status as keyof typeof appearances]
    : { label: status, tone: 'todo', icon: CircleDashed };
}

export function StatusIcon({ status, className }: { status: string; className?: string }) {
  const appearance = appearanceFor(status);
  const Icon = appearance.icon;
  return (
    <Icon
      data-icon="inline-start"
      aria-hidden="true"
      className={className}
      style={{ color: `var(--status-${appearance.tone})` }}
    />
  );
}

export function StatusBadge({
  status,
  label,
  className,
}: {
  status: string;
  label?: string;
  className?: string;
}) {
  const appearance = appearanceFor(status);
  return (
    <Badge
      variant="secondary"
      data-status={status}
      data-tone={appearance.tone}
      className={cn(
        'border-transparent bg-[var(--status-todo-bg)] text-[var(--status-label)]',
        'data-[tone=confirmed]:bg-[var(--status-confirmed-bg)] data-[tone=progress]:bg-[var(--status-progress-bg)] data-[tone=blocked]:bg-[var(--status-blocked-bg)] data-[tone=done]:bg-[var(--status-done-bg)] data-[tone=danger]:bg-[var(--status-danger-bg)]',
        className,
      )}
    >
      <StatusIcon status={status} />
      {label ?? appearance.label}
    </Badge>
  );
}
