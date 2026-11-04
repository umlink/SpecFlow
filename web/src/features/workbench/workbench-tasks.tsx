import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { ArrowRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DEFAULT_TABLE_PAGE_SIZES } from '@/components/common/data-table-pagination';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { myTasksQuery } from './queries';
import type { DetailTarget, WorkbenchOverview as WorkbenchOverviewData } from './schemas';
import { WorkbenchEmpty, WorkbenchError, WorkbenchLoading } from './workbench-feedback';
import { TaskItems } from './workbench-items';

const groups = [
  { key: 'overdue', label: '已逾期' },
  { key: 'today', label: '今天' },
  { key: 'next7Days', label: '未来 7 天' },
  { key: 'noDueDate', label: '无截止' },
] as const;
type GroupKey = (typeof groups)[number]['key'] | 'all';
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
  const limit = DEFAULT_TABLE_PAGE_SIZES.some((size) => size === parsedLimit) ? parsedLimit : 20;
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
      {query.isPending ? (
        <WorkbenchLoading />
      ) : query.isError ? (
        <div className="px-5">
          <WorkbenchError error={query.error} onRetry={() => void query.refetch()} />
        </div>
      ) : (
        <TaskItems
          items={query.data.items}
          today={today}
          onOpen={onOpen}
          label="全部未完成任务列表"
          resetKey={`${tenantId}:all:${cursor ?? ''}:${limit}`}
          totalCount={query.data.total}
          pagination={{
            pageSize: limit,
            hasNextPage: query.data.pageInfo.hasMore && Boolean(query.data.pageInfo.nextCursor),
            canReset: Boolean(cursor),
            isLoading: query.isFetching,
            onPageSizeChange: (size) => paginate(null, size),
            onNextPage: () => paginate(query.data.pageInfo.nextCursor),
            onReset: () => paginate(null),
          }}
          emptyState={
            <WorkbenchEmpty
              title="当前没有未完成任务"
              description="仅展示当前组织中你有权访问项目的本人未完成任务。"
            />
          }
        />
      )}
    </div>
  );
}
export function WorkbenchTasks({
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
      <div className="flex items-baseline gap-2">
        <h2 className="text-base font-semibold">我的任务</h2>
        <span className="text-xs text-muted-foreground">{data.allTasksTotal} 项未完成</span>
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
          <TabsContent key={group.key} value={group.key} className="mt-0 min-w-0">
            <TaskGroup
              data={data.groups[group.key]}
              label={group.label}
              today={data.today}
              onOpen={onOpen}
              resetKey={`${tenantId}:${group.key}`}
              onViewAll={() => choose('all')}
            />
          </TabsContent>
        ))}
        <TabsContent value="all" className="mt-0 min-w-0">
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
  resetKey,
  onViewAll,
}: {
  data: WorkbenchOverviewData['groups']['today'];
  label: string;
  today: string;
  onOpen: (target: DetailTarget) => void;
  resetKey: string;
  onViewAll: () => void;
}) {
  const footer = (
    <>
      <span>
        显示前 {data.items.length} 项，共 {data.count} 项
      </span>
      <Button type="button" variant="link" size="sm" onClick={onViewAll}>
        全部未完成任务
        <ArrowRight data-icon="inline-end" />
      </Button>
    </>
  );
  return data.items.length ? (
    <TaskItems
      items={data.items}
      today={today}
      onOpen={onOpen}
      label={`${label}任务列表`}
      resetKey={resetKey}
      footer={footer}
    />
  ) : (
    <div className="overflow-hidden rounded-xl border">
      <WorkbenchEmpty
        title={`${label}暂无任务`}
        description="可以查看其他分组，或打开全部未完成任务。"
      />
      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
        {footer}
      </div>
    </div>
  );
}
