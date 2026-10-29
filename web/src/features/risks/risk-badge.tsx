import { CalendarClock, CircleAlert, CircleDashed, Clock, TrendingUp, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { riskTypeLabels } from '@/features/projects/format';
import type { RiskType } from './schemas';

/** Tones reuse the shared status tokens; the label always carries the meaning. */
const appearances: Record<RiskType, { tone: string; icon: LucideIcon }> = {
  overdue: { tone: 'danger', icon: Clock },
  blocked: { tone: 'blocked', icon: CircleAlert },
  overload: { tone: 'progress', icon: Users },
  requirement_without_tasks: { tone: 'todo', icon: CircleDashed },
  project_due: { tone: 'blocked', icon: CalendarClock },
  overtime: { tone: 'danger', icon: TrendingUp },
};
export function RiskBadge({ type }: { type: RiskType }) {
  const appearance = appearances[type];
  const Icon = appearance.icon;
  return (
    <Badge
      variant="secondary"
      data-risk-type={type}
      data-tone={appearance.tone}
      className="border-transparent bg-[var(--status-todo-bg)] text-[var(--status-label)] data-[tone=blocked]:bg-[var(--status-blocked-bg)] data-[tone=danger]:bg-[var(--status-danger-bg)] data-[tone=progress]:bg-[var(--status-progress-bg)]"
    >
      <Icon
        data-icon="inline-start"
        aria-hidden="true"
        style={{ color: `var(--status-${appearance.tone})` }}
      />
      {riskTypeLabels[type]}
    </Badge>
  );
}
