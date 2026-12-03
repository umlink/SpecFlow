import { FolderKanban, LayoutDashboard, Clock3, BookOpen } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { paths } from '@/lib/paths';

export const workbenchRoute = {
  path: '/organizations/:tenantId/workbench',
  title: '工作台',
  icon: LayoutDashboard,
};
export const projectsRoute = {
  path: '/organizations/:tenantId/projects',
  title: '项目列表',
  icon: FolderKanban,
};
export const developerAccessRoute = {
  path: '/organizations/:tenantId/developer-access',
  title: 'SpecFlow Skill 接入教程',
  icon: BookOpen,
  to: paths.developerAccess,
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
    label: '工作台',
    icon: workbenchRoute.icon,
    to: paths.workbench,
    active: (pathname) => onWorkbench(pathname),
  },
  {
    id: 'projects',
    label: projectsRoute.title,
    icon: projectsRoute.icon,
    to: paths.projects,
    active: (pathname) => /\/projects(?:\/|$)/.test(pathname),
  },
  {
    id: 'my-time',
    label: '工时看板',
    icon: Clock3,
    to: paths.myTime,
    active: (pathname) => /\/my-time\/?$/.test(pathname),
  },
];
export const projectCodingRulesTab = {
  id: 'coding-rules',
  label: 'AI 编程规则',
  path: 'coding-rules',
} as const;
export const projectTabs = [
  { id: 'overview', label: '概览', path: 'overview' },
  { id: 'requirements', label: '需求', path: 'requirements' },
  { id: 'iterations', label: '迭代', path: 'iterations' },
  { id: 'tasks', label: '任务', path: 'tasks' },
  { id: 'test-cases', label: '测试用例', path: 'test-cases' },
  { id: 'defects', label: '缺陷', path: 'defects' },
  { id: 'time', label: '工时', path: 'time' },
  projectCodingRulesTab,
  { id: 'settings', label: '项目设置', path: 'settings' },
] as const;
export function projectTabPath(tenantId: string, projectId: string, path: string): string {
  return paths.project(tenantId, projectId) + (path === 'overview' ? '' : '/' + path);
}
export function projectTabLabel(id: string): string {
  return projectTabs.find((tab) => tab.id === id)?.label ?? projectsRoute.title;
}
