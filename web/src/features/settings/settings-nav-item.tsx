import { Link, useLocation, useParams } from 'react-router';
import { Settings } from 'lucide-react';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { useSession } from '@/lib/auth/session';
import { paths } from '@/lib/paths';

/** Only organisation Owner/Admin see the entry; the server still enforces access. */
export function SettingsNavItem({
  onNavigate,
  disabled = false,
}: {
  onNavigate?: () => void;
  disabled?: boolean;
}) {
  const { tenantId = '' } = useParams();
  const location = useLocation();
  const session = useSession();
  const role = session.tenants.find((tenant) => tenant.id === tenantId)?.role;
  if (role !== 'owner' && role !== 'admin') return null;
  return (
    <DropdownMenuItem
      disabled={disabled}
      render={<Link to={paths.settings(tenantId)} />}
      aria-current={
        /\/organizations\/[^/]+\/settings\/?$/.test(location.pathname) ? 'page' : undefined
      }
      onClick={onNavigate}
    >
      <Settings />
      设置
    </DropdownMenuItem>
  );
}
