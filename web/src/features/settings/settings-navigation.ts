import { Settings, Sparkles } from 'lucide-react';
import { paths } from '@/lib/paths';

export const settingsNavigation = [
  {
    id: 'system-settings',
    path: '/organizations/:tenantId/settings',
    title: '系统设置',
    icon: Settings,
    to: paths.settings,
  },
  {
    id: 'ai-settings',
    path: '/organizations/:tenantId/ai',
    title: 'AI 设置',
    icon: Sparkles,
    to: paths.ai,
  },
] as const;
