import { useProjectAccess } from './use-project-access';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { Check, ChevronDown, FolderKanban } from 'lucide-react';
import { projectTabPath, projectTabs } from '@/app/navigation';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { StatusBadge } from '@/components/business/status-badge';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { paths } from '@/lib/paths';
import { projectDates, projectStatusLabels } from './format';
import { ProjectEmpty, ProjectError } from './project-feedback';
import { projectPickerQuery, projectQuery } from './queries';

function ProjectSwitcher({ tenantId, projectId }: { tenantId: string; projectId: string }) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const query = useQuery(projectPickerQuery(tenantId, open));
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        render={<Button type="button" variant="outline" size="sm" />}
        aria-label="切换项目"
      >
        <FolderKanban data-icon="inline-start" />
        切换项目
        <ChevronDown data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-72" align="end">
        <DropdownMenuGroup>
          <DropdownMenuLabel>进行中的项目</DropdownMenuLabel>
          {query.isPending ? (
            <DropdownMenuItem disabled>正在加载项目…</DropdownMenuItem>
          ) : query.isError ? (
            <DropdownMenuItem disabled>项目列表加载失败，请稍后再试</DropdownMenuItem>
          ) : (
            query.data.items.map((item) => (
              <DropdownMenuItem
                key={item.id}
                disabled={item.id === projectId}
                onClick={() => {
                  setOpen(false);
                  void navigate(paths.project(tenantId, item.id));
                }}
              >
                <FolderKanban />
                <span className="flex-1 truncate">{item.name}</span>
                {item.id === projectId && <Check />}
              </DropdownMenuItem>
            ))
          )}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem
            render={<Link to={paths.projects(tenantId)} />}
            onClick={() => setOpen(false)}
          >
            全部项目
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
function ProjectTabNav({ tenantId, projectId }: { tenantId: string; projectId: string }) {
  const { canManage } = useProjectAccess(tenantId, projectId);
  const location = useLocation();
  const base = paths.project(tenantId, projectId);
  const rest = location.pathname.startsWith(base) ? location.pathname.slice(base.length) : '';
  const activeId = rest.replace(/^\//, '').split('/')[0] || 'overview';
  return (
    <nav aria-label="项目页签" className="flex gap-1 overflow-x-auto border-b">
      {projectTabs
        .filter((tab) => tab.id !== 'settings' || canManage)
        .map((tab) => (
          <Link
            key={tab.id}
            to={projectTabPath(tenantId, projectId, tab.path)}
            aria-current={activeId === tab.id ? 'page' : undefined}
            className={cn(
              'relative shrink-0 px-3 py-2 text-sm whitespace-nowrap transition-colors',
              'after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-transparent',
              activeId === tab.id
                ? 'font-medium text-foreground after:bg-primary'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {tab.label}
          </Link>
        ))}
    </nav>
  );
}
function ProjectHeaderSkeleton() {
  return (
    <div role="status" aria-label="正在加载项目" className="flex flex-col gap-4">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-4 w-80" />
      <span className="sr-only">正在加载项目</span>
    </div>
  );
}
export function ProjectWorkspaceLayout() {
  const { tenantId = '', projectId = '' } = useParams();
  const location = useLocation();
  const isTaskWorkspace = location.pathname === paths.tasks(tenantId, projectId);
  const isRequirementWorkspace =
    location.pathname === `${paths.project(tenantId, projectId)}/requirements`;
  const isIterationWorkspace =
    location.pathname === `${paths.project(tenantId, projectId)}/iterations` ||
    location.pathname.startsWith(`${paths.project(tenantId, projectId)}/iterations/`);
  const valid = z.uuid().safeParse(projectId).success;
  const query = useQuery({ ...projectQuery(tenantId, projectId), enabled: valid });
  if (!valid)
    return (
      <ProjectEmpty
        title="项目地址无效"
        description="请从项目列表重新进入项目。"
        action={
          <Link
            to={paths.projects(tenantId)}
            className={buttonVariants({ variant: 'default', size: 'sm' })}
          >
            返回项目列表
          </Link>
        }
      />
    );
  if (query.isPending) return <ProjectHeaderSkeleton />;
  if (query.isError)
    return (
      <div className="flex flex-col gap-6">
        <ProjectError
          error={query.error}
          title="无法访问此项目"
          onRetry={() => void query.refetch()}
        />
        <Link
          to={paths.projects(tenantId)}
          className={buttonVariants({ variant: 'outline', size: 'sm', className: 'w-fit' })}
        >
          返回项目列表
        </Link>
      </div>
    );
  const project = query.data;
  return (
    <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col">
      <header className="flex shrink-0 flex-col bg-background">
        <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-4 px-4 pt-4 md:px-6 md:pt-6">
          <nav
            aria-label="面包屑"
            className="flex items-center gap-2 text-xs text-muted-foreground"
          >
            <Link to={paths.projects(tenantId)} className="hover:text-foreground">
              项目
            </Link>
            <span aria-hidden="true">/</span>
            <span className="truncate">{project.name}</span>
          </nav>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="break-words text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">
                  {project.name}
                </h1>
                <Badge variant="outline" className="font-mono">
                  {project.key}
                </Badge>
                <StatusBadge status={project.status} label={projectStatusLabels[project.status]} />
              </div>
              <p className="text-sm text-muted-foreground">
                负责人 {project.leader.displayName} ·{' '}
                {projectDates(project.startDate, project.endDate)}
              </p>
              {project.description && (
                <p className="line-clamp-3 max-w-3xl text-sm text-muted-foreground">
                  {project.description}
                </p>
              )}
            </div>
            <ProjectSwitcher tenantId={tenantId} projectId={projectId} />
          </div>
          {project.status === 'archived' && (
            <Alert>
              <FolderKanban />
              <AlertTitle>项目已归档</AlertTitle>
              <AlertDescription>
                业务内容只读，成员与访问管理仍可由负责人或组织管理员处理；统计保留归档前结果。
              </AlertDescription>
            </Alert>
          )}
          <ProjectTabNav tenantId={tenantId} projectId={projectId} />
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div
          className={cn(
            'mx-auto flex h-full min-h-0 w-full max-w-[1440px] flex-col px-4 pt-6 md:px-6',
            isTaskWorkspace || isIterationWorkspace || isRequirementWorkspace
              ? 'pb-4 md:pb-6'
              : 'pb-10',
          )}
        >
          <Outlet />
        </div>
      </div>
    </div>
  );
}
