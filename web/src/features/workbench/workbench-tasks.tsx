import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { myTasksQuery } from './queries';
import type {
  DetailTarget,
  MyTaskGroup,
  WorkbenchOverview as WorkbenchOverviewData,
} from './schemas';
import { WorkbenchEmpty, WorkbenchError } from './workbench-feedback';
import { TaskItems } from './workbench-items';

const groups = [
  { key: 'overdue', label: '已逾期' },
  { key: 'today', label: '今天' },
  { key: 'next7Days', label: '未来 7 天' },
  { key: 'noDueDate', label: '无截止' },
] as const;
type GroupKey = (typeof groups)[number]['key'] | 'all';
const TASK_PAGE_SIZES = [10, 15, 20, 30, 40, 50, 100] as const;
function selectedGroup(value: string | null): GroupKey {
  return value === 'all' ||
    value === 'overdue' ||
    value === 'today' ||
    value === 'next7Days' ||
    value === 'noDueDate'
    ? value
    : 'today';
}
function useTaskPagination(tenantId: string, defaultLimit: number) {
  const [params, setParams] = useSearchParams();
  const parsedLimit = Number(params.get('wbLimit'));
  const limit = TASK_PAGE_SIZES.some((size) => size === parsedLimit) ? parsedLimit : defaultLimit;
  const cursor = params.get('wbScope') === tenantId ? params.get('wbCursor') : null;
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
  return { limit, cursor, paginate };
}
function TaskList({
  tenantId,
  group,
  today,
  onOpen,
  label,
  defaultLimit,
  pageSizeOptions,
}: {
  tenantId: string;
  group: MyTaskGroup | null;
  today: string;
  onOpen: (target: DetailTarget) => void;
  label: string;
  defaultLimit: number;
  pageSizeOptions?: readonly number[];
}) {
  const { limit, cursor, paginate } = useTaskPagination(tenantId, defaultLimit);
  const query = useQuery(myTasksQuery(tenantId, cursor, limit, group));
  if (query.isError)
    return <WorkbenchError error={query.error} onRetry={() => void query.refetch()} />;
  return (
    <TaskItems
      items={query.data?.items ?? []}
      isLoading={query.isPending}
      today={today}
      onOpen={onOpen}
      label={label}
      resetKey={`${tenantId}:${group ?? 'all'}:${cursor ?? ''}:${limit}`}
      totalCount={query.data?.total}
      pagination={{
        pageSize: limit,
        ...(pageSizeOptions ? { pageSizeOptions } : {}),
        hasNextPage: Boolean(query.data?.pageInfo.hasMore && query.data.pageInfo.nextCursor),
        canReset: Boolean(cursor),
        isLoading: query.isFetching,
        onPageSizeChange: (size) => paginate(null, size),
        onNextPage: () => paginate(query.data?.pageInfo.nextCursor ?? null),
        onReset: () => paginate(null),
      }}
      emptyState={
        <WorkbenchEmpty
          title="当前没有未完成任务"
          description="仅展示当前组织中你有权访问项目的本人未完成任务。"
        />
      }
    />
  );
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
  return (
    <TaskList
      tenantId={tenantId}
      group={null}
      today={today}
      onOpen={onOpen}
      label="全部未完成任务列表"
      defaultLimit={20}
    />
  );
}
function TaskGroup({
  tenantId,
  group,
  label,
  today,
  onOpen,
  count,
}: {
  tenantId: string;
  group: MyTaskGroup;
  label: string;
  today: string;
  onOpen: (target: DetailTarget) => void;
  count: number;
}) {
  if (count === 0) {
    return (
      <WorkbenchEmpty title={`${label}暂无任务`} description="可以查看其他分组或全部未完成任务。" />
    );
  }
  return (
    <TaskList
      tenantId={tenantId}
      group={group}
      today={today}
      onOpen={onOpen}
      label={`${label}任务列表`}
      defaultLimit={15}
      pageSizeOptions={[15, 30, 50, 100]}
    />
  );
}
export function WorkbenchTasks({
  data,
  tenantId,
  onOpen,
}: {
  data?: WorkbenchOverviewData;
  tenantId: string;
  onOpen: (target: DetailTarget) => void;
}) {
  const [params, setParams] = useSearchParams();
  const explicit = params.get('wbGroup');
  const fallback = groups.find((group) => (data?.groups[group.key].count ?? 0) > 0)?.key ?? 'today';
  const hasGroup = groups.some((group) => group.key === explicit);
  const active =
    params.get('view') === 'all' ? 'all' : hasGroup ? selectedGroup(explicit) : fallback;
  useEffect(() => {
    if (!data || params.get('view') === 'all' || hasGroup) return;
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.set('wbGroup', fallback);
        return next;
      },
      { replace: true },
    );
  }, [data, fallback, hasGroup, params, setParams]);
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
    <section aria-label="我的任务" className="min-w-0">
      <Tabs value={active} onValueChange={choose} className="min-w-0 gap-4">
        <div className="overflow-x-auto pb-[4px]">
          <TabsList variant="line" className="w-max gap-3" aria-label="任务分组">
            {groups.map((group) => (
              <TabsTrigger key={group.key} value={group.key}>
                {group.label}
                <Badge variant="secondary" className="font-normal tabular-nums">
                  {data ? (
                    data.groups[group.key].count
                  ) : (
                    <span
                      aria-hidden="true"
                      className="h-3 w-3 animate-pulse rounded-sm bg-border"
                    />
                  )}
                </Badge>
              </TabsTrigger>
            ))}
            <TabsTrigger value="all">
              全部
              <Badge variant="secondary" className="font-normal tabular-nums">
                {data ? (
                  data.allTasksTotal
                ) : (
                  <span aria-hidden="true" className="h-3 w-3 animate-pulse rounded-sm bg-border" />
                )}
              </Badge>
            </TabsTrigger>
          </TabsList>
        </div>
        {!data ? (
          <TaskItems
            items={[]}
            isLoading
            today=""
            label="任务列表"
            resetKey={tenantId}
            onOpen={onOpen}
          />
        ) : (
          <>
            {groups.map((group) => (
              <TabsContent key={group.key} value={group.key} className="mt-0 min-w-0">
                <TaskGroup
                  tenantId={tenantId}
                  group={group.key}
                  label={group.label}
                  today={data.today}
                  onOpen={onOpen}
                  count={data.groups[group.key].count}
                />
              </TabsContent>
            ))}
            <TabsContent value="all" className="mt-0 min-w-0">
              <MyTasksPage tenantId={tenantId} today={data.today} onOpen={onOpen} />
            </TabsContent>
          </>
        )}
      </Tabs>
    </section>
  );
}
