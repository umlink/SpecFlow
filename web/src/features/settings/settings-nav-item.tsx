import { Link, useLocation, useParams } from 'react-router';
import { Settings } from 'lucide-react';
import { SidebarMenuButton, SidebarMenuItem, useSidebar } from '@/components/ui/sidebar';
import { useSession } from '@/lib/auth/session';
import { paths } from '@/lib/paths';

/** Only organisation Owner/Admin see the entry; the server still enforces access. */
export function SettingsNavItem() {
  const { tenantId = '' } = useParams();
  const location = useLocation();
  const session = useSession();
  const { setOpenMobile } = useSidebar();
  const role = session.tenants.find((tenant) => tenant.id === tenantId)?.role;
  if (role !== 'owner' && role !== 'admin') return null;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        tooltip="组织设置"
        isActive={/\/organizations\/[^/]+\/settings\/?$/.test(location.pathname)}
        className="data-active:bg-theme-soft data-active:text-theme-emphasis"
        render={<Link to={paths.settings(tenantId)} />}
        onClick={() => setOpenMobile(false)}
      >
        <Settings />
        <span>设置</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
