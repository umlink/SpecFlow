import type { ReactNode } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import {
  LayoutDashboard,
  FileText,
  PanelsTopLeft,
  ListChecks,
  Paperclip,
  History,
} from 'lucide-react';
import { cn } from 'cn';
import { RequirementResourcesPanel } from './requirement-resources-panel';
import type { ResourceScope } from './resource-schemas';

export function RequirementWorkspace({
  scope,
  archived,
  children,
  attachments,
  tasks,
  timeline,
  actions,
}: {
  scope: ResourceScope;
  version: number;
  archived: boolean;
  children: ReactNode;
  attachments: ReactNode;
  tasks: ReactNode;
  timeline: ReactNode;
  actions: ReactNode;
}) {
  const [params, setParams] = useSearchParams();
  const selected = params.get('tab');
  const location = useLocation();
  const legacyTasks = location.hash === '#related-tasks' && (!selected || selected === 'overview');
  const tab = legacyTasks
    ? 'tasks'
    : selected === 'prd' ||
        selected === 'prototype' ||
        selected === 'tasks' ||
        selected === 'attachments' ||
        selected === 'timeline'
      ? selected
      : 'overview';
  const changeTab = (value: string) =>
    setParams((old) => {
      const next = new URLSearchParams(old);
      next.set('tab', value);
      return next;
    });
  return (
    <div className="flex min-w-0 grow flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b">
        <nav aria-label="需求内容" className="flex flex-wrap gap-1">
          {[
            { id: 'overview', label: '概览', icon: LayoutDashboard },
            { id: 'prd', label: 'PRD 文档', icon: FileText },
            { id: 'prototype', label: '交互稿', icon: PanelsTopLeft },
            { id: 'tasks', label: '关联任务', icon: ListChecks },
            { id: 'attachments', label: '附件', icon: Paperclip },
            { id: 'timeline', label: '状态时间线', icon: History },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              className={cn(
                'relative inline-flex shrink-0 items-center gap-1.5 rounded-sm px-2 py-2 text-sm whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                'after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-transparent',
                tab === item.id
                  ? 'font-bold text-theme-emphasis after:bg-theme-emphasis'
                  : 'text-muted-foreground hover:text-foreground',
              )}
              aria-current={tab === item.id ? 'page' : undefined}
              onClick={() => changeTab(item.id)}
            >
              <item.icon className="size-3.5" aria-hidden="true" />
              {item.label}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>
      </div>
      <div className={cn('min-w-0', tab === 'prototype' && 'flex grow flex-col')}>
        <div hidden={tab !== 'overview'}>{children}</div>
        <div hidden={tab !== 'tasks'}>{tasks}</div>
        <div hidden={tab !== 'attachments'}>{attachments}</div>
        <div hidden={tab !== 'timeline'}>{timeline}</div>
        {(tab === 'prd' || tab === 'prototype') && (
          <RequirementResourcesPanel
            key={`${scope.requirementId}-${tab}`}
            scope={scope}
            category={tab}
            archived={archived}
          />
        )}
      </div>
    </div>
  );
}
