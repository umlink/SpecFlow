import { useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import {
  LayoutDashboard,
  FileText,
  PanelsTopLeft,
  ListChecks,
  Paperclip,
  MessageSquare,
  Maximize2,
  Minimize2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { RequirementResourcesPanel } from './requirement-resources-panel';
import { RequirementAnalysisPanel } from './requirement-analysis-panel';
import type { ResourceScope } from './resource-schemas';

export function RequirementWorkspace({
  scope,
  version,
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
  const [params, setParams] = useSearchParams(),
    [aiOpen, setAiOpen] = useState(false),
    [expanded, setExpanded] = useState(false);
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
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
        <nav aria-label="需求内容" className="flex flex-wrap gap-1">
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
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setAiOpen((open) => !open)}
          aria-expanded={aiOpen}
        >
          <MessageSquare data-icon="inline-start" />
          AI 分析
        </Button>
      </div>
      <div
        className={
          aiOpen && !expanded
            ? 'grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_380px]'
            : 'min-w-0'
        }
      >
        <div hidden={aiOpen && expanded} className="min-w-0">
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
        {aiOpen && (
          <div className={expanded ? 'mx-auto max-w-5xl' : 'min-w-0'}>
            <div className="mb-2 flex justify-end gap-1">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={expanded ? '收起分析大视图' : '展开分析大视图'}
                onClick={() => setExpanded((value) => !value)}
              >
                {expanded ? <Minimize2 /> : <Maximize2 />}
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="关闭 AI 分析"
                onClick={() => {
                  setAiOpen(false);
                  setExpanded(false);
                }}
              >
                <X />
              </Button>
            </div>
            <RequirementAnalysisPanel
              key={scope.requirementId}
              scope={scope}
              requirementVersion={version}
              archived={archived}
              onSource={(id, heading) => {
                setExpanded(false);
                setParams((old) => {
                  const next = new URLSearchParams(old);
                  next.set('tab', 'prd');
                  next.set('resourceId', id);
                  if (heading) next.set('heading', heading);
                  else next.delete('heading');
                  return next;
                });
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
