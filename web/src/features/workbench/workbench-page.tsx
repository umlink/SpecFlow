import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { taskDialogPath } from '@/lib/task-navigation';
import { Activity, Bug, CalendarDays, ListTodo, RefreshCw, ScrollText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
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
} from './schemas';
import { WorkbenchError, WorkbenchLoading } from './workbench-feedback';
import { calendarLabel } from './workbench-items';
import { WorkItemSheet } from './work-item-sheet';
import { WorkbenchOverview } from './workbench-sections';
import { WorkbenchTasks } from './workbench-tasks';
import { WorkbenchRequirements } from './workbench-requirements';
import { WorkbenchDefects } from './workbench-defects';
import { WorkbenchRecent } from './workbench-recent';

export interface WorkbenchPageProps {
  tenantId: string;
  userName: string;
}
const workbenchSections = [
  { value: 'tasks', label: '我的任务', icon: ListTodo },
  { value: 'requirements', label: '我的需求', icon: ScrollText },
  { value: 'defects', label: '我的缺陷', icon: Bug },
  { value: 'recent', label: '最近动态', icon: Activity },
] as const;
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
function WorkbenchScope({ tenantId, userName }: WorkbenchPageProps) {
  const overview = useQuery(workbenchOverviewQuery(tenantId));
  const requirements = useQuery(workbenchRequirementsQuery(tenantId));
  const defects = useQuery(workbenchDefectsQuery(tenantId));
  const recentTasks = useQuery(workbenchRecentTasksQuery(tenantId));
  const recentRequirements = useQuery(workbenchRecentRequirementsQuery(tenantId));
  const [target, setTarget] = useState<DetailTarget | null>(null);
  const [params, setParams] = useSearchParams();
  const showRequirements = requirements.isError || (requirements.data?.total ?? 0) > 0;
  const requestedSection =
    workbenchSections.find((section) => section.value === params.get('wbSection'))?.value ??
    'tasks';
  const activeSection =
    requestedSection === 'requirements' && !showRequirements ? 'tasks' : requestedSection;
  useEffect(() => {
    if (
      params.get('wbSection') !== 'requirements' ||
      !requirements.isSuccess ||
      requirements.data.total > 0
    )
      return;
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete('wbSection');
        return next;
      },
      { replace: true },
    );
  }, [params, setParams, requirements.isSuccess, requirements.data?.total]);
  function chooseSection(value: unknown): void {
    if (typeof value !== 'string' || !workbenchSections.some((section) => section.value === value))
      return;
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (value === 'tasks') next.delete('wbSection');
      else next.set('wbSection', value);
      return next;
    });
  }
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
          <h1 className="break-words text-[18px] leading-8 font-semibold [overflow-wrap:anywhere]">
            你好，{userName}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">查看手头的工作，安排接下来的事项。</p>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={refreshing}
          onClick={() => void refreshAll()}
        >
          <RefreshCw data-icon="inline-start" />
          刷新工作台
        </Button>
      </header>
      {data && (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-2 text-sm font-medium text-foreground">
              <CalendarDays className="size-4 text-muted-foreground" />
              <time dateTime={data.today}>{calendarLabel(data.today)}</time>
            </span>
            <span>{data.timezone}</span>
          </div>
          <WorkbenchOverview data={data} requirementsTotal={requirements.data?.total ?? null} />
        </>
      )}
      <Tabs value={activeSection} onValueChange={chooseSection} className="min-w-0 gap-5">
        <div className="min-w-0 overflow-x-auto pb-1.5">
          <TabsList aria-label="工作台模块">
            {workbenchSections
              .filter((section) => section.value !== 'requirements' || showRequirements)
              .map(({ value, label, icon: Icon }) => (
                <TabsTrigger key={value} value={value} className="px-3">
                  <Icon aria-hidden="true" />
                  {label}
                </TabsTrigger>
              ))}
          </TabsList>
        </div>
        <TabsContent value="tasks" className="min-w-0">
          {overview.isPending ? (
            <WorkbenchLoading />
          ) : overview.isError ? (
            <WorkbenchError error={overview.error} onRetry={() => void overview.refetch()} />
          ) : (
            <WorkbenchTasks data={overview.data} tenantId={tenantId} onOpen={openDetail} />
          )}
        </TabsContent>
        <TabsContent value="requirements" className="min-w-0">
          {requirements.isPending ? (
            <WorkbenchLoading compact />
          ) : requirements.isError ? (
            <WorkbenchError
              error={requirements.error}
              onRetry={() => void requirements.refetch()}
            />
          ) : (
            <WorkbenchRequirements
              data={requirements.data}
              tenantId={tenantId}
              timezone={data?.timezone ?? recentData?.timezone ?? 'Asia/Shanghai'}
              onOpen={openDetail}
            />
          )}
        </TabsContent>
        <TabsContent value="defects" className="min-w-0">
          {defects.isPending ? (
            <WorkbenchLoading compact />
          ) : defects.isError ? (
            <WorkbenchError error={defects.error} onRetry={() => void defects.refetch()} />
          ) : (
            <WorkbenchDefects data={defects.data} tenantId={tenantId} />
          )}
        </TabsContent>
        <TabsContent value="recent" className="min-w-0">
          {recentTasks.isPending && recentRequirements.isPending ? (
            <WorkbenchLoading compact />
          ) : recentTasks.isError && recentRequirements.isError ? (
            <WorkbenchError
              error={recentTasks.error}
              onRetry={() =>
                void Promise.all([recentTasks.refetch(), recentRequirements.refetch()])
              }
            />
          ) : recentData ? (
            <>
              <WorkbenchRecent data={recentData} tenantId={tenantId} onOpen={openDetail} />
              {recentTasks.isError && (
                <WorkbenchError
                  error={recentTasks.error}
                  onRetry={() => void recentTasks.refetch()}
                />
              )}
              {recentRequirements.isError && (
                <WorkbenchError
                  error={recentRequirements.error}
                  onRetry={() => void recentRequirements.refetch()}
                />
              )}
            </>
          ) : null}
        </TabsContent>
      </Tabs>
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
