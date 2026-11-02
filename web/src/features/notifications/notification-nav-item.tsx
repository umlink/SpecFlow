import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useParams } from 'react-router';
import { Bell } from 'lucide-react';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { paths } from '@/lib/paths';
import { unreadCountQuery } from './queries';

/** 当前组织的未读数量显示在账号头像右上角，折叠侧栏时也保留。 */
export function NotificationAvatarBadge() {
  const { tenantId = '' } = useParams();
  const unread = useQuery(unreadCountQuery(tenantId));
  const count = unread.data?.count ?? 0;
  if (count === 0) return null;
  return (
    <span
      aria-label={`${count} 条未读通知`}
      className="absolute -top-1 -right-1 z-10 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--status-danger)] px-1 text-[10px] leading-none font-medium text-white ring-2 ring-sidebar tabular-nums"
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

/** 账号菜单内的通知中心入口，复用同一组织未读查询。 */
export function NotificationNavItem({ onNavigate }: { onNavigate: () => void }) {
  const { tenantId = '' } = useParams();
  const location = useLocation();
  const unread = useQuery(unreadCountQuery(tenantId));
  const count = unread.data?.count ?? 0;
  return (
    <DropdownMenuItem
      render={<Link to={paths.notifications(tenantId)} />}
      aria-current={/\/notifications\/?$/.test(location.pathname) ? 'page' : undefined}
      onClick={onNavigate}
    >
      <Bell />
      <span>通知</span>
      {count > 0 && (
        <span className="ml-auto rounded-full bg-[var(--status-danger-bg)] px-1.5 text-[11px] leading-4 text-[var(--status-danger)] tabular-nums">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </DropdownMenuItem>
  );
}
