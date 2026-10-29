import { LayoutDashboard, ListTodo } from 'lucide-react';
export const workbenchRoute = {
  path: '/organizations/:tenantId/workbench',
  title: '工作台',
  icon: LayoutDashboard,
};
export const workspaceNavigation = [
  { id: 'overview', label: workbenchRoute.title, icon: workbenchRoute.icon, search: '' },
  { id: 'all', label: '我的任务', icon: ListTodo, search: '?view=all' },
];
