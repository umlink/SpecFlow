import type { ReactNode } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router';
import { LayoutDashboard, FileText, PanelsTopLeft, ListChecks, Paperclip } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { RequirementResourcesPanel } from './requirement-resources-panel';
import { paths } from '@/lib/paths';
import type { ResourceScope } from './resource-schemas';

export function RequirementWorkspace({
  scope,
  archived,
  children,
  attachments,
  tasks,
}: {
  scope: ResourceScope;
  version: number;
  archived: boolean;
  children: ReactNode;
  attachments: ReactNode;
  tasks: ReactNode;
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
        selected === 'attachments'
      ? selected
      : 'overview';
  const changeTab = (value: string) =>
    setParams((old) => {
      const next = new URLSearchParams(old);
      next.set('tab', value);
      return next;
    });
  if (params.get('conversationId')) {
    const target = new URLSearchParams({ conversationId: params.get('conversationId') ?? '' });
    const original = new URLSearchParams(params);
    original.delete('conversationId');
    target.set(
      'returnTo',
      location.pathname + (original.size ? '?' + original.toString() : '') + location.hash,
    );
    return (
      <Navigate
        replace
        to={
          paths.requirementBreakdown(scope.tenantId, scope.projectId, scope.requirementId) +
          '?' +
          target.toString()
        }
      />
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <nav aria-label="需求内容" className="flex flex-wrap gap-1 border-b pb-3">
        {[
          { id: 'overview', label: '概览', icon: LayoutDashboard },
          { id: 'prd', label: 'PRD 文档', icon: FileText },
          { id: 'prototype', label: '交互稿', icon: PanelsTopLeft },
          { id: 'tasks', label: '关联任务', icon: ListChecks },
          { id: 'attachments', label: '附件', icon: Paperclip },
        ].map((item) => (
          <Button
            key={item.id}
            variant={tab === item.id ? 'secondary' : 'ghost'}
            size="sm"
            aria-current={tab === item.id ? 'page' : undefined}
            onClick={() => changeTab(item.id)}
          >
            <item.icon data-icon="inline-start" aria-hidden="true" />
            {item.label}
          </Button>
        ))}
      </nav>
      <div className="min-w-0">
        <div hidden={tab !== 'overview'}>{children}</div>
        <div hidden={tab !== 'tasks'}>{tasks}</div>
        <div hidden={tab !== 'attachments'}>{attachments}</div>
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
