import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { taskDialogPath } from '@/lib/task-navigation';
import { ArrowRight, CalendarDays, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  myTasksQuery,
  workbenchDefectsQuery,
  workbenchOverviewQuery,
  workbenchRecentRequirementsQuery,
  workbenchRecentTasksQuery,
  workbenchRequirementsQuery,
} from './queries';
import type {
  DetailTarget,
  WorkbenchRecent as WorkbenchRecentData,
  WorkbenchRecentRequirements,
  WorkbenchRecentTasks,
  WorkbenchOverview as WorkbenchOverviewData,
} from './schemas';
import { WorkbenchEmpty, WorkbenchError, WorkbenchLoading } from './workbench-feedback';
import { calendarLabel, TaskItems } from './workbench-items';
import { WorkItemSheet } from './work-item-sheet';
import {
  WorkbenchDefects,
  WorkbenchOverview,
  WorkbenchRequirements,
  WorkbenchRecent,
} from './workbench-sections';

export interface WorkbenchPageProps {
  tenantId: string;
  userName: string;
}
const groups = [
  { key: 'overdue', label: '已逾期' },
  { key: 'today', label: '今天' },
  { key: 'next7Days', label: '未来 7 天' },
  { key: 'noDueDate', label: '无截止' },
] as const;
type GroupKey = (typeof groups)[number]['key'] | 'all';
function mergeRecent(
  tasks: WorkbenchRecentTasks | undefined,
  requirements: WorkbenchRecentRequirements | undefined,
): WorkbenchRecentData | undefined {
  if (!tasks && !requirements) return undefined;
  return {
    timezone: tasks?.timezone ?? requirements?.timezone ?? 'Asia/Shanghai',
    recent: [...(tasks?.recent ?? []), ...(requirements?.recent ?? [])]
      .sort((left, right) => {
        const byUpdatedAt = right.updatedAt.localeCompare(left.updatedAt);
        return byUpdatedAt || right.id.localeCompare(left.id);
      })
      .slice(0, 10),
  };
}
function selectedGroup(value: string | null): GroupKey {
  return value === 'all' ||
    value === 'overdue' ||
    value === 'today' ||
    value === 'next7Days' ||
    value === 'noDueDate'
    ? value
    : 'today';
}
function MyTasksPage({
  tenantId,
  today,
  onOpen,
}: {
  tenantId: string;
  today: string;
  onOpen: (target: DetailTarget) => void;
}) {
  const [params, setParams] = useSearchParams();
  const parsedLimit = Number(params.get('wbLimit'));
  const limit = [20, 50, 100].includes(parsedLimit) ? parsedLimit : 20;
  const cursor = params.get('wbScope') === tenantId ? params.get('wbCursor') : null;
  const query = useQuery(myTasksQuery(tenantId, cursor, limit));
  function paginate(nextCursor: string | null, nextLimit = limit): void {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set('wbScope', tenantId);
      next.set('wbLimit', String(nextLimit));
      if (nextCursor) next.set('wbCursor', nextCursor);
      else next.delete('wbCursor');
      return next;
    });
  }
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-4">
        <p className="text-xs text-muted-foreground">包含更远截止日期的所有本人未完成任务</p>
        <Select
          items={[
            { value: '20', label: '每页 20 项' },
            { value: '50', label: '每页 50 项' },
            { value: '100', label: '每页 100 项' },
          ]}
          value={String(limit)}
          onValueChange={(value) => {
            if (value) paginate(null, Number(value));
          }}
        >
          <SelectTrigger aria-label="每页任务数量" className="w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {[20, 50, 100].map((size) => (
                <SelectItem value={String(size)} key={size}>
                  每页 {size} 项
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      {query.isPending ? (
        <WorkbenchLoading />
      ) : query.isError ? (
        <div className="px-5">
          <WorkbenchError error={query.error} onRetry={() => void query.refetch()} />
        </div>
      ) : (
        <>
          {query.data.items.length ? (
            <TaskItems items={query.data.items} today={today} onOpen={onOpen} />
          ) : (
            <WorkbenchEmpty
              title="当前没有未完成任务"
              description="仅展示当前组织中你有权访问项目的本人未完成任务。"
            />
          )}
          <Separator />
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <p className="text-xs text-muted-foreground" aria-live="polite">
              本页 {query.data.items.length} 项 · 共 {query.data.total} 项
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!cursor}
                onClick={() => paginate(null)}
              >
                返回首屏
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={
                  !query.data.pageInfo.hasMore ||
                  !query.data.pageInfo.nextCursor ||
                  query.isFetching
                }
                onClick={() => paginate(query.data.pageInfo.nextCursor)}
              >
                下一页
                <ArrowRight data-icon="inline-end" />
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
function WorkbenchSummary({
  data,
  tenantId,
  onOpen,
}: {
  data: WorkbenchOverviewData;
  tenantId: string;
  onOpen: (target: DetailTarget) => void;
}) {
  const [params, setParams] = useSearchParams();
  const explicit = params.get('wbGroup');
  const fallback = groups.find((group) => data.groups[group.key].count > 0)?.key ?? 'today';
  const hasGroup = groups.some((group) => group.key === explicit);
  const active =
    params.get('view') === 'all' ? 'all' : hasGroup ? selectedGroup(explicit) : fallback;
  useEffect(() => {
    if (params.get('view') === 'all' || hasGroup) return;
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.set('wbGroup', fallback);
        return next;
      },
      { replace: true },
    );
  }, [fallback, hasGroup, params, setParams]);
  function choose(value: unknown): void {
    if (typeof value !== 'string') return;
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (value === 'all') next.set('view', 'all');
      else {
        next.delete('view');
        next.set('wbGroup', selectedGroup(value));
      }
      next.delete('wbCursor');
      return next;
    });
  }
  return (
    <section aria-label="我的任务" className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-baseline gap-2">
            <h2 className="text-base font-semibold">我的任务</h2>
            <span className="text-xs text-muted-foreground">{data.allTasksTotal} 项未完成</span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">当前组织中，分配给我的未完成任务</p>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={() => choose('all')}>
          查看全部
          <ArrowRight data-icon="inline-end" />
        </Button>
      </div>
      <Tabs value={active} onValueChange={choose} className="min-w-0 gap-4">
        <div className="overflow-x-auto pb-[4px]">
          <TabsList variant="line" className="w-max gap-3" aria-label="任务分组">
            {groups.map((group) => (
              <TabsTrigger key={group.key} value={group.key}>
                {group.label}
                <Badge variant="secondary" className="font-normal tabular-nums">
                  {data.groups[group.key].count}
                </Badge>
              </TabsTrigger>
            ))}
            <TabsTrigger value="all">
              全部
              <Badge variant="secondary" className="font-normal tabular-nums">
                {data.allTasksTotal}
              </Badge>
            </TabsTrigger>
          </TabsList>
        </div>
        {groups.map((group) => (
          <TabsContent
            key={group.key}
            value={group.key}
            className="mt-0 overflow-hidden rounded-xl border"
          >
            <TaskGroup
              data={data.groups[group.key]}
              label={group.label}
              today={data.today}
              onOpen={onOpen}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-2">
              <span className="text-xs text-muted-foreground">
                显示前 {data.groups[group.key].items.length} 项，共 {data.groups[group.key].count}{' '}
                项
              </span>
              <Button type="button" variant="link" size="sm" onClick={() => choose('all')}>
                全部未完成任务
                <ArrowRight data-icon="inline-end" />
              </Button>
            </div>
          </TabsContent>
        ))}
        <TabsContent value="all" className="mt-0 overflow-hidden rounded-xl border pt-4">
          <MyTasksPage tenantId={tenantId} today={data.today} onOpen={onOpen} />
        </TabsContent>
      </Tabs>
    </section>
  );
}
function TaskGroup({
  data,
  label,
  today,
  onOpen,
}: {
  data: WorkbenchOverviewData['groups']['today'];
  label: string;
  today: string;
  onOpen: (target: DetailTarget) => void;
}) {
  return data.items.length ? (
    <TaskItems items={data.items} today={today} onOpen={onOpen} />
  ) : (
    <WorkbenchEmpty
      title={`${label}暂无任务`}
      description="可以查看其他分组，或打开全部未完成任务。"
    />
  );
}
function WorkbenchScope({ tenantId, userName }: WorkbenchPageProps) {
  const overview = useQuery(workbenchOverviewQuery(tenantId));
  const requirements = useQuery(workbenchRequirementsQuery(tenantId));
  const defects = useQuery(workbenchDefectsQuery(tenantId));
  const recentTasks = useQuery(workbenchRecentTasksQuery(tenantId));
  const recentRequirements = useQuery(workbenchRecentRequirementsQuery(tenantId));
  const [target, setTarget] = useState<DetailTarget | null>(null);
  const location = useLocation();
  const navigate = useNavigate();
  function openDetail(next: DetailTarget): void {
    if (next.type === 'task') {
      void navigate(
        taskDialogPath(
          tenantId,
          next.project.id,
          next.id,
          location.pathname + location.search + location.hash,
        ),
      );
    } else setTarget(next);
  }
  const data = overview.isError ? undefined : overview.data;
  const recentData = mergeRecent(recentTasks.data, recentRequirements.data);
  const refreshing =
    overview.isFetching ||
    requirements.isFetching ||
    defects.isFetching ||
    recentTasks.isFetching ||
    recentRequirements.isFetching;
  async function refreshAll(): Promise<void> {
    await Promise.all([
      overview.refetch(),
      requirements.refetch(),
      defects.refetch(),
      recentTasks.refetch(),
      recentRequirements.refetch(),
    ]);
  }
  return (
    <div className="flex min-w-0 w-full flex-col gap-7">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-2xl font-semibold [overflow-wrap:anywhere]">
            你好，{userName}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">查看手头的工作，安排接下来的事项。</p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={refreshing}
          onClick={() => void refreshAll()}
        >
          <RefreshCw data-icon="inline-start" />
          刷新工作台
        </Button>
      </header>
      {overview.isPending ? (
        <WorkbenchLoading />
      ) : overview.isError ? (
        <WorkbenchError error={overview.error} onRetry={() => void overview.refetch()} />
      ) : data ? (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-2 text-sm font-medium text-foreground">
              <CalendarDays className="size-4 text-muted-foreground" />
              <time dateTime={data.today}>{calendarLabel(data.today)}</time>
            </span>
            <span>{data.timezone}</span>
          </div>
          <WorkbenchOverview data={data} requirementsTotal={requirements.data?.total ?? null} />
          <WorkbenchSummary data={data} tenantId={tenantId} onOpen={openDetail} />
        </>
      ) : null}
      {requirements.isPending ? (
        <WorkbenchLoading compact />
      ) : requirements.isError ? (
        <WorkbenchError error={requirements.error} onRetry={() => void requirements.refetch()} />
      ) : (
        <WorkbenchRequirements data={requirements.data} onOpen={openDetail} />
      )}
      {defects.isPending ? (
        <WorkbenchLoading compact />
      ) : defects.isError ? (
        <WorkbenchError error={defects.error} onRetry={() => void defects.refetch()} />
      ) : (
        <WorkbenchDefects data={defects.data} tenantId={tenantId} />
      )}
      {recentTasks.isPending && recentRequirements.isPending ? (
        <WorkbenchLoading compact />
      ) : recentTasks.isError && recentRequirements.isError ? (
        <WorkbenchError
          error={recentTasks.error}
          onRetry={() => void Promise.all([recentTasks.refetch(), recentRequirements.refetch()])}
        />
      ) : recentData ? (
        <>
          <WorkbenchRecent data={recentData} onOpen={openDetail} />
          {recentTasks.isError && (
            <WorkbenchError error={recentTasks.error} onRetry={() => void recentTasks.refetch()} />
          )}
          {recentRequirements.isError && (
            <WorkbenchError
              error={recentRequirements.error}
              onRetry={() => void recentRequirements.refetch()}
            />
          )}
        </>
      ) : null}
      {target && (
        <WorkItemSheet
          tenantId={tenantId}
          target={target}
          timezone={data?.timezone ?? recentData?.timezone ?? 'Asia/Shanghai'}
          onClose={() => setTarget(null)}
        />
      )}
    </div>
  );
}
export function WorkbenchPage(props: WorkbenchPageProps) {
  return <WorkbenchScope key={props.tenantId} {...props} />;
}
