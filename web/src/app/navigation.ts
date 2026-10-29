import { FolderKanban, LayoutDashboard, ListTodo, Clock3 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { paths } from '@/lib/paths';

export const workbenchRoute = {
  path: '/organizations/:tenantId/workbench',
  title: '工作台',
  icon: LayoutDashboard,
};
export const projectsRoute = {
  path: '/organizations/:tenantId/projects',
  title: '项目',
  icon: FolderKanban,
};
export type WorkspaceNavItem = {
  id: string;
  label: string;
  icon: LucideIcon;
  to: (tenantId: string) => string;
  active: (pathname: string, search: string) => boolean;
};
const onWorkbench = (pathname: string) => /\/workbench\/?$/.test(pathname);
export const workspaceNavigation: WorkspaceNavItem[] = [
  {
    id: 'workbench',
    label: workbenchRoute.title,
    icon: workbenchRoute.icon,
    to: paths.workbench,
    active: (pathname, search) =>
      onWorkbench(pathname) && new URLSearchParams(search).get('view') !== 'all',
  },
  {
    id: 'my-tasks',
    label: '我的任务',
    icon: ListTodo,
    to: (tenantId) => paths.workbench(tenantId) + '?view=all',
    active: (pathname, search) =>
      onWorkbench(pathname) && new URLSearchParams(search).get('view') === 'all',
  },
  {
    id: 'my-time',
    label: '我的工时',
    icon: Clock3,
    to: paths.myTime,
    active: (pathname) => /\/my-time\/?$/.test(pathname),
  },
  {
    id: 'projects',
    label: projectsRoute.title,
    icon: projectsRoute.icon,
    to: paths.projects,
    active: (pathname) => /\/projects(?:\/|$)/.test(pathname),
  },
];
export const projectTabs = [
  { id: 'overview', label: '概览', path: 'overview' },
  { id: 'requirements', label: '需求', path: 'requirements' },
  { id: 'tasks', label: '任务', path: 'tasks' },
  { id: 'iterations', label: '迭代', path: 'iterations' },
  { id: 'risks', label: '风险', path: 'risks' },
  { id: 'reports', label: '周报', path: 'reports' },
  { id: 'time', label: '工时', path: 'time' },
  { id: 'settings', label: '设置', path: 'settings' },
] as const;
export function projectTabPath(tenantId: string, projectId: string, path: string): string {
  return paths.project(tenantId, projectId) + (path === 'overview' ? '' : '/' + path);
}
export function projectTabLabel(id: string): string {
  return projectTabs.find((tab) => tab.id === id)?.label ?? projectsRoute.title;
}
