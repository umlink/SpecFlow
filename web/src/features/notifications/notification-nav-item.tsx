import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useParams } from 'react-router';
import { Bell } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { paths } from '@/lib/paths';
import { cn } from '@/lib/utils';
import { unreadCountQuery } from './queries';

export function NotificationNavItem({ onNavigate }: { onNavigate: () => void }) {
  const { tenantId = '' } = useParams();
  const location = useLocation();
  const unread = useQuery(unreadCountQuery(tenantId));
  const count = unread.data?.count ?? 0;
  const current = /\/notifications\/?$/.test(location.pathname) ? 'page' : undefined;

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Link
            to={paths.notifications(tenantId)}
            aria-label="通知"
            aria-description={count > 0 ? `${count} 条未读通知` : undefined}
            aria-current={current}
            data-workspace-sidebar-icon=""
            className={cn(
              buttonVariants({ variant: 'ghost', size: 'icon-sm' }),
              'relative aria-[current=page]:bg-theme-soft aria-[current=page]:text-theme-emphasis',
            )}
            onClick={onNavigate}
          />
        }
      >
        <Bell aria-hidden="true" />
        {count > 0 && (
          <span
            aria-hidden="true"
            className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--status-danger)] px-1 text-[10px] leading-none font-medium text-white ring-2 ring-sidebar tabular-nums"
          >
            {count > 99 ? '99+' : count}
          </span>
        )}
      </TooltipTrigger>
      <TooltipContent>通知</TooltipContent>
    </Tooltip>
  );
}
