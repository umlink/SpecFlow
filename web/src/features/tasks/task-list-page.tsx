import { useUrlDraft } from '@/hooks/use-url-draft';
import { z } from 'zod';
import { requirementDetailQuery } from '@/features/requirements';
import { withDetailReturn } from '@/lib/detail-navigation';
import { useLocation } from 'react-router';
import { taskFilterQuery } from './api';
import { LabelFilter, LabelBadges } from '@/features/labels';
import { lazy, Suspense, useMemo, useRef } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowUpRight, Columns3, GitBranch, List, Search, TriangleAlert } from 'lucide-react';
import { StatusBadge } from '@/components/business/status-badge';
import { PriorityBadge } from '@/components/business/priority-badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { paths } from '@/lib/paths';
import { ExportExcelButton } from '@/features/exports/export-excel-button';
import { ProjectEmpty, ProjectError } from '@/features/projects/project-feedback';
import { priorityLabels, taskStatusLabels } from '@/features/projects';
import { projectCandidatesQuery } from '@/features/projects';
import { projectIterationsQuery } from '@/features/iterations';
import { taskListQuery } from './queries';
import { CreateTaskDialog } from './task-create-dialog';
import type { TaskFilters } from './api';
import type { TaskSummary } from './schemas';

const TaskBoard = lazy(() => import('./task-board').then((mod) => ({ default: mod.TaskBoard })));
const ROW_HEIGHT = 68;
const columns =
  'grid grid-cols-[112px_minmax(260px,1fr)_96px_72px_128px_160px_112px] items-center gap-4';
const taskStatuses = ['todo', 'in_progress', 'blocked', 'done', 'cancelled'] as const;
const priorities = ['P0', 'P1', 'P2', 'P3'] as const;
function parseEnum<T extends string>(value: string | null, options: readonly T[]): T | '' {
  return options.find((option) => option === value) ?? '';
}
function parseParam(value: string | null): string {
  return value ?? '';
}
function ListSkeleton() {
  return (
    <div role="status" aria-label="正在加载任务" className="flex flex-col gap-2">
      {Array.from({ length: 8 }, (_, index) => (
        <Skeleton key={index} className="h-12 w-full rounded-lg" />
      ))}
      <span className="sr-only">正在加载任务</span>
    </div>
  );
}
function TaskRow({
  task,
  iterationNames,
  onSelect,
}: {
  task: TaskSummary;
  iterationNames: Map<string, string>;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        columns,
        'group h-full w-full border-b border-border/70 bg-card px-4 text-left text-sm transition-colors hover:bg-muted/45 focus-visible:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
      )}
      aria-label={`打开任务 ${task.title}`}
    >
      <span className="font-mono text-[11px] leading-4 text-muted-foreground">{task.code}</span>
      <span className="flex min-w-0 items-center gap-3">
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="truncate font-medium text-foreground">{task.title}</span>
          <span className="flex min-w-0 items-center gap-2 text-[11px] text-muted-foreground">
            {task.parentTaskId && (
              <span className="inline-flex items-center gap-1">
                <GitBranch className="size-3" aria-hidden="true" />
                子任务
              </span>
            )}
            <LabelBadges labels={(task.labels ?? []).slice(0, 2)} />
          </span>
        </span>
        <ArrowUpRight
          className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
          aria-hidden="true"
        />
      </span>
      <StatusBadge status={task.status} />
      <PriorityBadge priority={task.priority} compact />
      <span
        className="truncate text-xs text-muted-foreground"
        title={task.assignee?.displayName ?? '未分配'}
      >
        {task.assignee?.displayName ?? '未分配'}
      </span>
      <span
        className="truncate text-xs text-muted-foreground"
        title={task.iterationId ? (iterationNames.get(task.iterationId) ?? '迭代') : '未排入迭代'}
      >
        {task.iterationId ? (iterationNames.get(task.iterationId) ?? '迭代') : '未排入迭代'}
      </span>
      <span className="text-right text-xs tabular-nums text-muted-foreground">
        {task.dueDate ?? '—'}
      </span>
    </button>
  );
}
export function TaskListPage() {
  const { tenantId = '', projectId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const requirementId = params.get('requirementId') ?? '';
  const validRequirement = !requirementId || z.uuid().safeParse(requirementId).success;
  const requirement = useQuery({
    ...requirementDetailQuery(tenantId, projectId, requirementId),
    enabled: Boolean(requirementId) && validRequirement,
  });
  const contextReady =
    !requirementId || (validRequirement && Boolean(requirement.data) && !requirement.isError);
  const view = params.get('view') === 'board' ? 'board' : 'list';
  const [codeDraft, setCodeDraft] = useUrlDraft(parseParam(params.get('code')));
  const status = parseEnum(params.get('status'), taskStatuses);
  const priority = parseEnum(params.get('priority'), priorities);
  const iteration = parseParam(params.get('iteration'));
  const assignee = parseParam(params.get('assignee'));
  const code = parseParam(params.get('code'));
  const labelId = parseParam(params.get('labelId'));
  const filters: TaskFilters = useMemo(() => {
    const parsed: TaskFilters = {};
    if (requirementId) parsed.requirementId = requirementId;
    if (status) parsed.status = status;
    if (priority) parsed.priority = priority;
    if (iteration === 'unplanned') parsed.unplanned = true;
    else if (iteration) parsed.iterationId = iteration;
    if (assignee === 'unassigned') parsed.unassigned = true;
    else if (assignee) parsed.assigneeId = assignee;
    if (code) parsed.code = code;
    if (labelId) parsed.labelId = labelId;
    return parsed;
  }, [status, priority, iteration, assignee, code, labelId, requirementId]);
  const query = useInfiniteQuery({
    ...taskListQuery(tenantId, projectId, filters),
    enabled: view === 'list' && contextReady,
  });
  const iterations = useQuery(projectIterationsQuery(tenantId, projectId));
  const members = useQuery(projectCandidatesQuery(tenantId, projectId, '', true));
  const iterationNames = useMemo(
    () => new Map((iterations.data?.items ?? []).map((item) => [item.id, item.name])),
    [iterations.data],
  );
  const scrollRef = useRef<HTMLDivElement>(null);
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
  const hasMore = query.hasNextPage;
  // TanStack Virtual 3 is the mandated list engine; its updater functions are used
  // within this component only, so the compiler warning does not apply here.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
  });
  function update(next: Record<string, string | null>): void {
    setParams((previous) => {
      const values = new URLSearchParams(previous);
      values.delete('taskId');
      for (const [key, value] of Object.entries(next)) {
        if (value) values.set(key, value);
        else values.delete(key);
      }
      return values;
    });
  }
  function onScroll(): void {
    const element = scrollRef.current;
    if (!element || !hasMore || query.isFetchingNextPage) return;
    if (element.scrollHeight - element.scrollTop - element.clientHeight < 240)
      void query.fetchNextPage();
  }
  const loading = query.isPending || iterations.isPending;
  const loadError = query.error;
  if (!validRequirement)
    return <ProjectEmpty title="需求筛选参数无效" description="请返回需求详情重新打开关联任务。" />;
  if (requirementId && requirement.isError)
    return (
      <ProjectError
        error={requirement.error}
        title="关联需求不可用"
        onRetry={() => void requirement.refetch()}
      />
    );
  if (!contextReady) return <ListSkeleton />;
  return (
    <Tabs
      value={view}
      onValueChange={(value) => update({ view: value === 'board' ? 'board' : null })}
      className="flex min-h-0 min-w-0 w-full flex-1 flex-col gap-6"
    >
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <p className="mr-auto text-sm text-muted-foreground">
          任务可在待办直接开始；进入阻塞需填写原因，重开终态任务前先确认需求状态。
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <TabsList aria-label="任务视图">
            <TabsTrigger value="list">
              <List data-icon="inline-start" />
              列表
            </TabsTrigger>
            <TabsTrigger value="board">
              <Columns3 data-icon="inline-start" />
              看板
            </TabsTrigger>
          </TabsList>
          <ExportExcelButton
            tenantId={tenantId}
            projectId={projectId}
            kind="tasks"
            filters={taskFilterQuery(filters)}
            label="导出任务 Excel"
          />
          {requirement.data?.status !== 'cancelled' && (
            <CreateTaskDialog
              key={`${requirementId || 'all'}:${params.get('newTask') ?? ''}`}
              autoOpen={params.get('newTask') === '1'}
              onClosed={() => update({ newTask: null })}
              tenantId={tenantId}
              projectId={projectId}
              requirement={requirement.data}
              onCreated={(task) =>
                void navigate(
                  withDetailReturn(
                    paths.task(tenantId, projectId, task.id),
                    location.pathname + location.search,
                  ),
                )
              }
            />
          )}
        </div>
      </header>
      {requirementId && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span>
            关联需求：{requirement.data?.code} · {requirement.data?.title}
          </span>
          <Button size="sm" variant="ghost" onClick={() => update({ requirementId: null })}>
            清除需求筛选
          </Button>
        </div>
      )}
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <LabelFilter
          tenantId={tenantId}
          projectId={projectId}
          value={labelId}
          onChange={(id) => update({ labelId: id })}
        />
        <Select
          value={status || 'all'}
          onValueChange={(value) => update({ status: value === 'all' ? null : value })}
        >
          <SelectTrigger className="w-32" aria-label="按状态筛选">
            <SelectValue>{status ? <StatusBadge status={status} /> : '全部状态'}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部状态</SelectItem>
            {Object.entries(taskStatusLabels).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                <StatusBadge status={value} label={label} />
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={priority || 'all'}
          onValueChange={(value) => update({ priority: value === 'all' ? null : value })}
        >
          <SelectTrigger className="w-28" aria-label="按优先级筛选">
            <SelectValue>
              {priority ? <PriorityBadge priority={priority} compact /> : '全部优先级'}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部优先级</SelectItem>
            {Object.keys(priorityLabels).map((value) => (
              <SelectItem key={value} value={value}>
                <PriorityBadge priority={value} />
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={iteration || 'all'}
          onValueChange={(value) => update({ iteration: value === 'all' ? null : value })}
        >
          <SelectTrigger className="w-40" aria-label="按迭代筛选">
            <SelectValue>
              {iteration === 'unplanned'
                ? '未排入迭代'
                : iteration
                  ? (iterationNames.get(iteration) ?? '所选迭代')
                  : '全部迭代'}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部迭代</SelectItem>
            <SelectItem value="unplanned">未排入迭代</SelectItem>
            {(iterations.data?.items ?? []).map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={assignee || 'all'}
          onValueChange={(value) => update({ assignee: value === 'all' ? null : value })}
        >
          <SelectTrigger className="w-36" aria-label="按负责人筛选">
            <SelectValue>
              {assignee === 'unassigned'
                ? '未分配'
                : assignee
                  ? (members.data?.items.find((item) => item.userId === assignee)?.displayName ??
                    '所选成员')
                  : '全部负责人'}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部负责人</SelectItem>
            <SelectItem value="unassigned">未分配</SelectItem>
            {(members.data?.items ?? []).map((item) => (
              <SelectItem key={item.userId} value={item.userId}>
                {item.displayName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            update({ code: codeDraft.trim() || null });
          }}
        >
          <Input
            value={codeDraft}
            onChange={(event) => setCodeDraft(event.target.value)}
            placeholder="按编码精确查询，如 T-0001"
            aria-label="按业务编码查询"
            className="w-56"
          />
          <Button type="submit" variant="outline">
            <Search data-icon="inline-start" />
            查询
          </Button>
        </form>
      </div>
      <TabsContent value="board" className="flex min-h-0 flex-1 flex-col">
        <Suspense fallback={<ListSkeleton />}>
          <TaskBoard
            key={`${tenantId}:${projectId}:${JSON.stringify(filters)}`}
            tenantId={tenantId}
            projectId={projectId}
            filters={filters}
            iterationNames={iterationNames}
            iterationStates={
              new Map((iterations.data?.items ?? []).map((item) => [item.id, item.status]))
            }
            selectedTaskId={params.get('taskId')}
            onSelectTask={(id) =>
              setParams((previous) => {
                const next = new URLSearchParams(previous);
                if (id) next.set('taskId', id);
                else next.delete('taskId');
                return next;
              })
            }
            onShowList={() => update({ view: null })}
          />
        </Suspense>
      </TabsContent>
      <TabsContent value="list" className="flex min-h-0 flex-1 flex-col">
        {loading ? (
          <ListSkeleton />
        ) : loadError ? (
          <ProjectError error={loadError} onRetry={() => void query.refetch()} />
        ) : rows.length ? (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
            <div className="flex min-h-0 min-w-0 flex-1 overflow-x-auto rounded-xl border bg-card shadow-sm shadow-black/[0.03]">
              <div className="flex min-w-[980px] flex-1 flex-col">
                <div
                  className={cn(
                    columns,
                    'sticky top-0 z-10 h-10 border-b bg-muted/55 px-4 text-[11px] font-medium uppercase tracking-wide text-muted-foreground',
                  )}
                >
                  <span>编码</span>
                  <span>任务</span>
                  <span>状态</span>
                  <span>优先级</span>
                  <span>负责人</span>
                  <span>所属迭代</span>
                  <span className="text-right">截止日期</span>
                </div>
                <div
                  ref={scrollRef}
                  onScroll={onScroll}
                  className="min-h-0 min-w-0 flex-1 overflow-y-auto"
                >
                  <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
                    {virtualizer.getVirtualItems().map((virtualRow) => {
                      const task = rows[virtualRow.index];
                      if (!task) return null;
                      return (
                        <div
                          key={task.id}
                          style={{
                            position: 'absolute',
                            top: 0,
                            left: 0,
                            width: '100%',
                            height: virtualRow.size,
                            transform: `translateY(${virtualRow.start}px)`,
                          }}
                        >
                          <TaskRow
                            task={task}
                            iterationNames={iterationNames}
                            onSelect={() =>
                              void navigate(
                                withDetailReturn(
                                  paths.task(tenantId, projectId, task.id),
                                  location.pathname + location.search,
                                ),
                              )
                            }
                          />
                        </div>
                      );
                    })}
                  </div>
                  {query.isFetchingNextPage && (
                    <p className="border-t py-3 text-center text-xs text-muted-foreground">
                      正在加载更多任务…
                    </p>
                  )}
                </div>
              </div>
            </div>
            <p className="text-xs text-muted-foreground" aria-live="polite">
              共 {query.data?.pages[0]?.total ?? rows.length} 条任务 · 已加载 {rows.length} 条
              {hasMore && '，向下滚动继续加载'}
            </p>
          </div>
        ) : (
          <ProjectEmpty
            title="还没有任务"
            description={
              code
                ? '没有匹配该编码的任务；请确认编码输入是否完整。'
                : '创建第一条任务；可关联需求，由需求拆解交付。'
            }
          />
        )}
        {query.isSuccess && rows.length === 0 && (query.data.pages[0]?.total ?? 0) > 0 && (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <TriangleAlert className="size-3.5" aria-hidden="true" />
            列表数据与统计不一致，请刷新重试。
          </p>
        )}
      </TabsContent>
    </Tabs>
  );
}
