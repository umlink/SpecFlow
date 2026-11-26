import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, ArrowRight, FolderKanban, UserRound } from 'lucide-react';
import { projectsRoute } from '@/app/navigation';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { StatusBadge } from '@/components/business/status-badge';
import { TruncatedText } from '@/components/common/truncated-text';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { paths } from '@/lib/paths';
import { CreateProjectDialog } from './create-project-dialog';
import { projectDates, projectStatusLabels } from './format';
import { ProjectEmpty, ProjectError, ProjectsLoading } from './project-feedback';
import { projectsQuery } from './queries';
import { projectStatusSchema } from './schemas';
import type { Project, ProjectStatus } from './schemas';

const PAGE_SIZE = 12;
function parseStatus(value: string | null): ProjectStatus {
  const parsed = projectStatusSchema.safeParse(value);
  return parsed.success ? parsed.data : 'active';
}
function parseOffset(value: string | null): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 0;
}
function ProjectCard({ tenantId, project }: { tenantId: string; project: Project }) {
  const to = paths.project(tenantId, project.id);
  return (
    <Card size="sm" className="h-full">
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="truncate text-[18px] font-bold group-data-[size=sm]/card:text-[18px]">
              <TruncatedText
                text={project.name}
                render={<Link to={to} className="block truncate hover:underline" />}
              />
            </CardTitle>
            <CardDescription className="mt-1 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono">{project.key}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <Avatar className="size-5">
                  <AvatarImage
                    src={project.leader.avatarUrl ?? undefined}
                    alt={`${project.leader.displayName}的头像`}
                  />
                  <AvatarFallback>
                    <UserRound className="size-3" aria-hidden="true" />
                  </AvatarFallback>
                </Avatar>
                <TruncatedText text={project.leader.displayName} />
              </span>
            </CardDescription>
          </div>
          <StatusBadge status={project.status} label={projectStatusLabels[project.status]} />
        </div>
      </CardHeader>
      <CardContent className="flex-1">
        <TruncatedText
          text={project.description ?? '暂无项目描述'}
          className="w-full text-sm text-muted-foreground"
        />
      </CardContent>
      <CardFooter className="justify-between gap-3">
        <span className="text-xs text-muted-foreground">
          {projectDates(project.startDate, project.endDate)}
        </span>
        <Link
          to={to}
          aria-label={`进入项目 ${project.name}`}
          className={buttonVariants({ variant: 'ghost', size: 'sm' })}
        >
          进入项目
          <ArrowRight data-icon="inline-end" />
        </Link>
      </CardFooter>
    </Card>
  );
}

export function ProjectListPage() {
  const { tenantId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const status = parseStatus(params.get('status'));
  const offset = parseOffset(params.get('offset'));
  const query = useQuery(projectsQuery(tenantId, status, offset, PAGE_SIZE));
  function update(next: { status?: ProjectStatus; offset?: number }): void {
    setParams((previous) => {
      const values = new URLSearchParams(previous);
      const nextStatus = next.status ?? status;
      if (nextStatus === 'active') values.delete('status');
      else values.set('status', nextStatus);
      const nextOffset = next.offset ?? 0;
      if (nextOffset > 0) values.set('offset', String(nextOffset));
      else values.delete('offset');
      values.delete('view');
      return values;
    });
  }
  const create = (
    <CreateProjectDialog
      tenantId={tenantId}
      onCreated={(project) => {
        void navigate(paths.project(tenantId, project.id));
      }}
    />
  );
  return (
    <div className="flex min-w-0 w-full flex-col gap-4">
      <header className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <h1 className="text-[18px] leading-8 font-bold tracking-tight">
            {projectsRoute.title}
          </h1>
          <p className="text-sm text-muted-foreground">
            当前组织中你有权访问的项目；归档项目默认隐藏。
          </p>
        </div>
        {status === 'active' && (!query.isSuccess || query.data.items.length > 0) && create}
      </header>
      <Tabs
        value={status}
        onValueChange={(value) => {
          const next = projectStatusSchema.safeParse(value);
          if (next.success) update({ status: next.data });
        }}
      >
        <TabsList variant="line" className="h-auto">
          <TabsTrigger value="active">进行中</TabsTrigger>
          <TabsTrigger value="archived">已归档</TabsTrigger>
        </TabsList>
      </Tabs>
      {query.isPending ? (
        <ProjectsLoading />
      ) : query.isError ? (
        <ProjectError error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.items.length ? (
        <>
          <ul className="grid list-none gap-4 p-0 sm:grid-cols-2 xl:grid-cols-3">
            {query.data.items.map((project) => (
              <li key={project.id} className="min-w-0">
                <ProjectCard tenantId={tenantId} project={project} />
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground" aria-live="polite">
              第 {query.data.offset + 1}–{query.data.offset + query.data.items.length} 个 · 共{' '}
              {query.data.total} 个项目
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={offset === 0 || query.isFetching}
                onClick={() => update({ offset: Math.max(0, offset - PAGE_SIZE) })}
              >
                <ArrowLeft data-icon="inline-start" />
                上一页
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={offset + query.data.items.length >= query.data.total || query.isFetching}
                onClick={() => update({ offset: offset + PAGE_SIZE })}
              >
                下一页
                <ArrowRight data-icon="inline-end" />
              </Button>
            </div>
          </div>
        </>
      ) : offset > 0 && query.data.total > 0 ? (
        <ProjectEmpty
          title="当前页已没有项目"
          description="项目列表已变化，请返回第一页查看。"
          action={<Button onClick={() => update({ offset: 0 })}>返回第一页</Button>}
        />
      ) : (
        <ProjectEmpty
          title={status === 'archived' ? '还没有归档项目' : '还没有加入任何项目'}
          description={
            status === 'archived'
              ? '归档后的项目会保留在这里，仍可查看历史统计。'
              : '创建第一个项目，或联系负责人加入已有项目；然后从需求开始规划任务。'
          }
          action={
            status === 'active' ? (
              create
            ) : (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => update({ status: 'active', offset: 0 })}
              >
                <FolderKanban data-icon="inline-start" />
                查看进行中的项目
              </Button>
            )
          }
        />
      )}
    </div>
  );
}
