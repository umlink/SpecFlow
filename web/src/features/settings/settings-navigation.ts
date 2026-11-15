import { Settings } from 'lucide-react';
import { paths } from '@/lib/paths';

export const settingsNavigation = [
  {
    id: 'system-settings',
    path: '/organizations/:tenantId/settings',
    title: '系统设置',
    icon: Settings,
    to: paths.settings,
  },
] as const;
