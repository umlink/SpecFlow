import { ScrollArea } from '@/components/ui/scroll-area';
import { PageScrollArea } from '@/components/common/page-scroll-area';
import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { ArrowLeft, FolderKanban, FolderX, Link2Off } from 'lucide-react';
import { projectTabPath, projectTabs } from '@/app/navigation';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { StatusBadge } from '@/components/business/status-badge';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import {
  RemoteSearchSelect,
  type SearchSelectRequest,
} from '@/components/common/remote-search-select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { paths } from '@/lib/paths';
import { projectStatusLabels } from './format';
import { ProjectError } from './project-feedback';
import { projectPickerQuery, projectQuery } from './queries';
import type { Project } from './schemas';

function ProjectSwitcher({ tenantId, project }: { tenantId: string; project: Project }) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const loadOptions = useCallback(
    async ({ search, offset, limit, signal }: SearchSelectRequest) => {
      const page = await client.fetchQuery(projectPickerQuery(tenantId, true));
      signal.throwIfAborted();
      const keyword = search.toLocaleLowerCase();
      const matches = page.items.filter((item) =>
        `${item.name} ${item.key}`.toLocaleLowerCase().includes(keyword),
      );
      return {
        items: matches
          .slice(offset, offset + limit)
          .map((item) => ({ value: item.id, label: item.name })),
        total: matches.length,
      };
    },
    [client, tenantId],
  );
  return (
    <RemoteSearchSelect
      label="切换项目"
      searchPlaceholder="搜索项目名称或标识"
      value={{ value: project.id, label: project.name }}
      clearable={false}
      queryKey={['tenant', tenantId, 'project-switcher']}
      loadOptions={loadOptions}
      onChange={(next) => {
        if (next && next.value !== project.id) void navigate(paths.project(tenantId, next.value));
      }}
      className="h-8 w-full min-w-0 max-w-none bg-transparent px-1 text-[18px] font-semibold tracking-tight hover:bg-muted aria-expanded:bg-muted"
    />
  );
}
function ProjectTabNav({
  tenantId,
  projectId,
  canManage,
}: {
  tenantId: string;
  projectId: string;
  canManage: boolean;
}) {
  const location = useLocation();
  const base = paths.project(tenantId, projectId);
  const rest = location.pathname.startsWith(base) ? location.pathname.slice(base.length) : '';
  const activeId = rest.replace(/^\//, '').split('/')[0] || 'overview';
  return (
    <ScrollArea
      orientation="horizontal"
      className="min-w-0 lg:flex-1 lg:self-stretch"
      contentClassName="flex h-full items-end"
    >
      <nav aria-label="项目页签" className="flex w-max min-w-full items-center gap-1">
        {projectTabs
          .filter((tab) => tab.id !== 'settings' || canManage)
          .map((tab) => (
            <Link
              key={tab.id}
              to={projectTabPath(tenantId, projectId, tab.path)}
              aria-current={activeId === tab.id ? 'page' : undefined}
              className={cn(
                'relative inline-flex shrink-0 items-center rounded-sm px-2 py-2 text-sm whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                'after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-transparent',
                activeId === tab.id
                  ? 'font-bold text-theme-emphasis after:bg-theme-emphasis'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {tab.label}
            </Link>
          ))}
      </nav>
    </ScrollArea>
  );
}
function ProjectHeaderSkeleton() {
  return (
    <div
      role="status"
      aria-label="正在加载项目"
      className="flex h-16 shrink-0 items-center gap-6 border-b px-4 md:px-6"
    >
      <Skeleton className="h-8 w-80" />
      <Skeleton className="h-8 w-96 max-w-[40%]" />
      <span className="sr-only">正在加载项目</span>
    </div>
  );
}

function ProjectAccessFallback({
  tenantId,
  retry,
}: {
  tenantId: string;
  retry?: { error: unknown; run: () => void };
}) {
  const Icon = retry ? FolderX : Link2Off;
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia
          variant="icon"
          className="size-12 rounded-xl bg-theme-emphasis/10 text-theme-emphasis"
        >
          <Icon aria-hidden="true" className="size-6" />
        </EmptyMedia>
        <EmptyTitle className="text-base font-semibold">
          {retry ? '恢复项目访问' : '项目地址无效'}
        </EmptyTitle>
        {!retry && <EmptyDescription>请从项目列表重新进入项目。</EmptyDescription>}
      </EmptyHeader>
      <EmptyContent className="flex-row flex-wrap justify-center">
        {retry && (
          <ProjectError error={retry.error} title="无法访问此项目" onRetry={retry.run} />
        )}
        <Link
          to={paths.projects(tenantId)}
          className={buttonVariants({ variant: retry ? 'ghost' : 'default', size: 'sm' })}
        >
          <ArrowLeft data-icon="inline-start" aria-hidden="true" />
          返回项目列表
        </Link>
      </EmptyContent>
    </Empty>
  );
}

export function ProjectWorkspaceLayout() {
  const { tenantId = '', projectId = '' } = useParams();
  const valid = z.uuid().safeParse(projectId).success;
  const query = useQuery({ ...projectQuery(tenantId, projectId), enabled: valid });
  if (!valid) return <ProjectAccessFallback tenantId={tenantId} />;
  if (query.isPending) return <ProjectHeaderSkeleton />;
  if (query.isError)
    return (
      <ProjectAccessFallback
        tenantId={tenantId}
        retry={{ error: query.error, run: () => void query.refetch() }}
      />
    );
  const project = query.data;
  return (
    <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden">
      <header aria-label="项目导航" className="shrink-0 border-b bg-background">
        <div className="flex w-full flex-col gap-1 px-4 py-2 md:px-6 lg:h-[63px] lg:flex-row lg:items-stretch lg:gap-5 lg:py-0">
          <div className="flex min-w-0 items-center gap-2 lg:w-[26rem] lg:max-w-[45%] lg:shrink-0">
            <Tooltip>
              <TooltipTrigger
                role="link"
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    nativeButton={false}
                    render={<Link to={paths.projects(tenantId)} />}
                    aria-label="返回项目列表"
                  />
                }
              >
                <ArrowLeft />
              </TooltipTrigger>
              <TooltipContent>返回项目列表</TooltipContent>
            </Tooltip>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-1.5">
                <h1 className="min-w-0 flex-1" title={project.name}>
                  <ProjectSwitcher key={tenantId} tenantId={tenantId} project={project} />
                </h1>
                <Badge variant="secondary" className="font-mono">
                  {project.key}
                </Badge>
                <StatusBadge status={project.status} label={projectStatusLabels[project.status]} />
              </div>
            </div>
          </div>
          <div
            role="separator"
            aria-orientation="vertical"
            className="hidden w-px shrink-0 self-stretch bg-border lg:block"
          />
          <ProjectTabNav
            tenantId={tenantId}
            projectId={projectId}
            canManage={project.canManage === true}
          />
        </div>
      </header>
      <PageScrollArea
        className="min-h-0 flex-1"
        scrollbarVisibility="scroll"
        contentClassName="h-full"
        viewportProps={{ 'aria-label': '项目内容' }}
      >
        <div className="flex h-full min-h-0 w-full flex-col gap-4 px-4 py-4 md:px-6 md:py-6">
          {project.status === 'archived' && (
            <Alert>
              <FolderKanban />
              <AlertTitle>项目已归档</AlertTitle>
              <AlertDescription>
                业务内容只读，成员与访问管理仍可由负责人或组织管理员处理；统计保留归档前结果。
              </AlertDescription>
            </Alert>
          )}
          <div className="flex min-h-0 flex-1 flex-col">
            <Outlet />
          </div>
        </div>
      </PageScrollArea>
    </div>
  );
}
