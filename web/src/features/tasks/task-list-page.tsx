import { useUrlDraft } from '@/hooks/use-url-draft';
import { z } from 'zod';
import { requirementDetailQuery } from '@/features/requirements';
import { withDetailReturn } from '@/lib/detail-navigation';
import { useLocation } from 'react-router';
import { taskFilterQuery } from './api';
import { LabelFilter } from '@/features/labels';
import { lazy, Suspense, useMemo } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router';

import { Columns3, List, Search, TriangleAlert } from 'lucide-react';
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
import { DataTable } from '@/components/common/data-table';
import { paths } from '@/lib/paths';
import { ExportExcelButton } from '@/features/exports/export-excel-button';
import { ProjectEmpty, ProjectError } from '@/features/projects/project-feedback';
import { priorityLabels, taskStatusLabels } from '@/features/projects';
import { useProjectAccess } from '@/features/projects';
import { projectCandidatesQuery } from '@/features/projects';
import { projectIterationsQuery } from '@/features/iterations';
import { taskListQuery } from './queries';
import { CreateTaskDialog } from './task-create-dialog';
import type { TaskFilters } from './api';
import { taskTableColumns } from './task-table-columns';
import { taskPrioritySchema, taskStatusSchema } from './schemas';
import { useTaskInlineEdit } from './use-task-inline-edit';
import { TaskInlineEditFeedback } from './task-inline-edit-controls';

const TaskBoard = lazy(() => import('./task-board').then((mod) => ({ default: mod.TaskBoard })));
const taskStatuses = taskStatusSchema.options;
const priorities = taskPrioritySchema.options;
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
export function TaskListPage() {
  const { tenantId = '', projectId = '' } = useParams();
  return <TaskListPageBody key={`${tenantId}:${projectId}`} />;
}
function TaskListPageBody() {
  const { tenantId = '', projectId = '' } = useParams();
  const { canWrite } = useProjectAccess(tenantId, projectId);
  const edit = useTaskInlineEdit(tenantId, projectId, canWrite);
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
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
  const hasMore = query.hasNextPage;
  const columns = useMemo(
    () =>
      taskTableColumns(iterationNames, edit, (task) => {
        void navigate(
          withDetailReturn(
            paths.task(tenantId, projectId, task.id),
            location.pathname + location.search,
          ),
        );
      }),
    [iterationNames, edit, navigate, tenantId, projectId, location.pathname, location.search],
  );
  function update(next: Record<string, string | null>): void {
    setParams((previous) => {
      const values = new URLSearchParams(previous);
      values.delete('taskId');
      values.delete('taskProjectId');
      for (const [key, value] of Object.entries(next)) {
        if (value) values.set(key, value);
        else values.delete(key);
      }
      return values;
    });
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
                if (id) {
                  next.set('taskId', id);
                  next.set('taskProjectId', projectId);
                } else {
                  next.delete('taskId');
                  next.delete('taskProjectId');
                }
                return next;
              })
            }
            onShowList={() => update({ view: null })}
          />
        </Suspense>
      </TabsContent>
      <TabsContent value="list" className="flex min-h-0 flex-1 flex-col">
        <TaskInlineEditFeedback
          edit={edit}
          tenantId={tenantId}
          projectId={projectId}
          iterationNames={iterationNames}
          iterationStates={
            new Map((iterations.data?.items ?? []).map((item) => [item.id, item.status]))
          }
          canWrite={canWrite}
        />
        {loading ? (
          <ListSkeleton />
        ) : loadError ? (
          <ProjectError error={loadError} onRetry={() => void query.refetch()} />
        ) : rows.length ? (
          <DataTable
            label="任务列表"
            columns={columns}
            data={rows}
            getRowId={(task) => task.id}
            resetKey={JSON.stringify(filters)}
            storageKey="aiflow.table.tasks.v1"
            growColumnId="title"
            bordered
            stickyLastColumn
            totalCount={query.data?.pages[0]?.total}
            hasMore={hasMore}
            isLoadingMore={query.isFetchingNextPage}
            onLoadMore={() => {
              void query.fetchNextPage();
            }}
          />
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
