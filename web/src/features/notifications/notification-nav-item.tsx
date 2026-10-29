import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useParams } from 'react-router';
import { Bell } from 'lucide-react';
import { SidebarMenuButton, SidebarMenuItem, useSidebar } from '@/components/ui/sidebar';
import { paths } from '@/lib/paths';
import { unreadCountQuery } from './queries';

/** Sidebar entry with the current tenant's unread count; the dot survives the collapsed sidebar. */
export function NotificationNavItem() {
  const { tenantId = '' } = useParams();
  const location = useLocation();
  const { setOpenMobile } = useSidebar();
  const unread = useQuery(unreadCountQuery(tenantId));
  const count = unread.data?.count ?? 0;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        tooltip="通知"
        isActive={/\/notifications\/?$/.test(location.pathname)}
        className="data-active:bg-theme-soft data-active:text-theme-emphasis"
        render={<Link to={paths.notifications(tenantId)} />}
        onClick={() => setOpenMobile(false)}
      >
        <span className="relative inline-flex">
          <Bell />
          {count > 0 && (
            <span
              aria-hidden="true"
              className="absolute -top-1 -right-1 size-2 rounded-full bg-[var(--status-danger)]"
            />
          )}
        </span>
        <span>通知</span>
        {count > 0 && (
          <span className="ml-auto rounded-full bg-[var(--status-danger-bg)] px-1.5 text-[11px] leading-4 text-[var(--status-danger)] tabular-nums group-data-[collapsible=icon]:hidden">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
