import { Link, useLocation, useParams } from 'react-router';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { useSession } from '@/lib/auth/session';
import { settingsNavigation } from './settings-navigation';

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
    <>
      {settingsNavigation.map((item) => (
        <DropdownMenuItem
          key={item.id}
          disabled={disabled}
          render={<Link to={item.to(tenantId)} />}
          aria-current={
            location.pathname.replace(/\/$/, '') === item.to(tenantId) ? 'page' : undefined
          }
          onClick={onNavigate}
        >
          <item.icon />
          {item.title}
        </DropdownMenuItem>
      ))}
    </>
  );
}
