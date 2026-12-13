import { listReadFeedback } from '@/lib/api/list-read-feedback';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { FilterTrigger } from '@/components/common/filter-trigger';
import { useQuerySubmit, useUrlDraft } from '@/hooks/use-url-draft';
import { QuerySubmitButton } from '@/components/common/query-submit-button';
import { z } from 'zod';
import { RequirementSearchSelect, requirementDetailQuery } from '@/features/requirements';
import { withDetailReturn } from '@/lib/detail-navigation';
import { useLocation } from 'react-router';
import { taskFilterQuery } from './api';
import { lazy, Suspense, useMemo } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router';

import { Columns3, List, ListTodo, RotateCcw } from 'lucide-react';
import { StatusBadge } from '@/components/business/status-badge';
import { PriorityBadge } from '@/components/business/priority-badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { DataTable } from '@/components/common/data-table';
import { paths } from '@/lib/paths';
import { ExportExcelButton } from '@/features/exports/export-excel-button';
import { ProjectEmpty, ProjectError } from '@/features/projects/project-feedback';
import { priorityLabels, taskStatusLabels } from '@/features/projects';
import { useProjectAccess } from '@/features/projects';
import { ProjectMemberSearchSelect } from '@/features/projects';
import { projectIterationsQuery, IterationSearchSelect } from '@/features/iterations';
import { taskListQuery } from './queries';
import { boardStatuses } from './board-policy';
import { CreateTaskDialog } from './task-create-dialog';
import type { TaskFilters } from './api';
import { taskTableColumns } from './task-table-columns';
import { taskPrioritySchema, taskStatusSchema } from './schemas';
import { useTaskInlineEdit } from './use-task-inline-edit';
import { TaskInlineEditFeedback } from './task-inline-edit-controls';
import { TaskBoardSkeleton } from './task-board-skeleton';

const TaskBoard = lazy(() => import('./task-board').then((mod) => ({ default: mod.TaskBoard })));
const taskStatuses = taskStatusSchema.options;
const priorities = taskPrioritySchema.options;
const searchFilterPopupClassName = 'min-w-[206px]';
function parseEnum<T extends string>(value: string | null, options: readonly T[]): T | '' {
  return options.find((option) => option === value) ?? '';
}
function parseParam(value: string | null): string {
  return value ?? '';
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
  // `requirementId` stays as the deep-link alias from requirement details; the picker owns `requirement`.
  const requirementFilter = parseParam(params.get('requirement') ?? params.get('requirementId'));
  const unlinked = requirementFilter === 'unlinked';
  const linkedRequirementId = unlinked ? '' : requirementFilter;
  const validRequirement =
    !requirementFilter || unlinked || z.uuid().safeParse(requirementFilter).success;
  const requirement = useQuery({
    ...requirementDetailQuery(tenantId, projectId, linkedRequirementId),
    enabled: Boolean(linkedRequirementId) && validRequirement,
  });
  const contextReady =
    !linkedRequirementId || (validRequirement && Boolean(requirement.data) && !requirement.isError);
  const view = params.get('view') === 'board' ? 'board' : 'list';
  const [codeDraft, setCodeDraft] = useUrlDraft(parseParam(params.get('code')));
  const status = parseEnum(params.get('status'), taskStatuses);
  const priority = parseEnum(params.get('priority'), priorities);
  const iteration = parseParam(params.get('iteration'));
  const assignee = parseParam(params.get('assignee'));
  const code = parseParam(params.get('code'));
  const filters: TaskFilters = useMemo(() => {
    const parsed: TaskFilters = {};
    if (unlinked) parsed.unlinked = true;
    else if (requirementFilter) parsed.requirementId = requirementFilter;
    if (status) parsed.status = status;
    if (priority) parsed.priority = priority;
    if (iteration === 'unplanned') parsed.unplanned = true;
    else if (iteration) parsed.iterationId = iteration;
    if (assignee === 'unassigned') parsed.unassigned = true;
    else if (assignee) parsed.assigneeId = assignee;
    if (code) parsed.code = code;
    return parsed;
  }, [status, priority, iteration, assignee, code, requirementFilter, unlinked]);
  const query = useInfiniteQuery({
    ...taskListQuery(tenantId, projectId, filters),
    enabled: view === 'list' && contextReady,
  });
  const iterations = useQuery(projectIterationsQuery(tenantId, projectId));
  const iterationNames = useMemo(
    () => new Map((iterations.data?.items ?? []).map((item) => [item.id, item.name])),
    [iterations.data],
  );
  const filtered = Object.keys(filters).length > 0;
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
  const searchSubmit = useQuerySubmit();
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
      if ('requirement' in next) values.delete('requirementId');
      for (const [key, value] of Object.entries(next)) {
        if (value) values.set(key, value);
        else values.delete(key);
      }
      return values;
    });
  }
  const loading = !contextReady || query.isPending || iterations.isPending;
  const { pageError, refreshError, nextPageError } = listReadFeedback(query);
  const boardSkeleton = <TaskBoardSkeleton status={status || undefined} />;
  if (!validRequirement)
    return (
      <ProjectEmpty
        title="需求筛选参数无效"
        description="请清除该筛选条件，或从需求详情重新打开关联任务。"
        action={
          <Button size="sm" variant="secondary" onClick={() => update({ requirement: null })}>
            清除需求筛选
          </Button>
        }
      />
    );
  if (linkedRequirementId && requirement.isError)
    return (
      <div>
        <ProjectError
          error={requirement.error}
          title="所选需求不可用"
          onRetry={() => void requirement.refetch()}
        />
        <Button size="sm" variant="secondary" onClick={() => update({ requirement: null })}>
          清除需求筛选
        </Button>
      </div>
    );
  return (
    <Tabs
      value={view}
      onValueChange={(value) => update({ view: value === 'board' ? 'board' : null })}
      className="flex min-h-0 min-w-0 w-full flex-1 flex-col gap-4"
    >
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <RequirementSearchSelect
          mode="filter"
          showOptionDetails
          tenantId={tenantId}
          projectId={projectId}
          value={requirementFilter}
          selectedLabel={requirement.data?.title}
          onChange={(value) => update({ requirement: value })}
        />
        <IterationSearchSelect
          popupClassName={searchFilterPopupClassName}
          tenantId={tenantId}
          projectId={projectId}
          value={iteration}
          selectedLabel={iterationNames.get(iteration)}
          onChange={(value) => update({ iteration: value })}
        />
        <DropdownMenu>
          <DropdownMenuTrigger render={<FilterTrigger aria-label="按状态筛选" />}>
            {status ? <StatusBadge status={status} /> : '全部状态'}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuRadioGroup
              value={status || 'all'}
              onValueChange={(value: unknown) => {
                if (typeof value === 'string') update({ status: value === 'all' ? null : value });
              }}
            >
              <DropdownMenuRadioItem value="all">全部状态</DropdownMenuRadioItem>
              {Object.entries(taskStatusLabels).map(([value, label]) => (
                <DropdownMenuRadioItem key={value} value={value}>
                  <StatusBadge status={value} label={label} />
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger render={<FilterTrigger aria-label="按优先级筛选" />}>
            {priority ? <PriorityBadge priority={priority} /> : '全部优先级'}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuRadioGroup
              value={priority || 'all'}
              onValueChange={(value: unknown) => {
                if (typeof value === 'string') update({ priority: value === 'all' ? null : value });
              }}
            >
              <DropdownMenuRadioItem value="all">全部优先级</DropdownMenuRadioItem>
              {Object.keys(priorityLabels).map((value) => (
                <DropdownMenuRadioItem key={value} value={value}>
                  <PriorityBadge priority={value} />
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <ProjectMemberSearchSelect
          popupClassName={searchFilterPopupClassName}
          tenantId={tenantId}
          projectId={projectId}
          value={assignee}
          selectedLabel={rows.find((task) => task.assignee?.id === assignee)?.assignee?.displayName}
          onChange={(value) => update({ assignee: value })}
        />
        <form
          className="flex min-w-0 max-w-full items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!contextReady) return;
            const next = codeDraft.trim();
            const nextFilters = { ...filters, code: next || undefined };
            const options =
              view === 'board'
                ? boardStatuses
                    .filter((column) => !nextFilters.status || nextFilters.status === column)
                    .map((status) => ({
                      ...taskListQuery(
                        tenantId,
                        projectId,
                        { ...nextFilters, status },
                        30,
                        'board',
                      ),
                      maxPages: 10,
                      gcTime: 0,
                    }))
                : [taskListQuery(tenantId, projectId, nextFilters)];
            searchSubmit.submit(
              (client) =>
                Promise.allSettled(
                  options.map((option) => client.fetchInfiniteQuery({ ...option, staleTime: 0 })),
                ),
              next !== code ? () => update({ code: next || null }) : undefined,
            );
          }}
        >
          <Input
            value={codeDraft}
            onChange={(event) => setCodeDraft(event.target.value)}
            placeholder="按编码，如 T-0001"
            aria-label="按业务编码查询"
            className="w-auto min-w-[min(12ch,50%)] field-sizing-content text-xs"
          />
          <QuerySubmitButton pending={searchSubmit.pending} />
        </form>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => {
            setCodeDraft('');
            update({
              status: null,
              priority: null,
              iteration: null,
              assignee: null,
              code: null,
              requirement: null,
              requirementId: null,
            });
          }}
        >
          <RotateCcw data-icon="inline-start" />
          重置
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <header className="flex min-h-8 shrink-0 flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
              {view === 'list' ? (
                <ListTodo className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              ) : (
                <Columns3 className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              )}
              <span className="shrink-0">{view === 'list' ? '任务列表' : '任务看板'}</span>
              <span className="truncate text-xs font-normal text-muted-foreground">
                ·任务可手动创建，也可通过 SpecFlow 拆解需求后确认创建
              </span>
            </h2>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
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
              label="Excel"
            />
            {!contextReady && <Skeleton aria-hidden="true" className="h-7 w-24" />}
            {contextReady && requirement.data?.status !== 'cancelled' && (
              <CreateTaskDialog
                key={`${requirementFilter || 'all'}:${params.get('newTask') ?? ''}`}
                autoOpen={params.get('newTask') === '1'}
                onClosed={() => {
                  if (!params.has('newTask')) return;
                  setParams(
                    (previous) => {
                      const next = new URLSearchParams(previous);
                      next.delete('newTask');
                      return next;
                    },
                    { replace: true },
                  );
                }}
                tenantId={tenantId}
                projectId={projectId}
                requirement={requirement.data}
              />
            )}
          </div>
        </header>
        <TabsContent value="board" className="flex min-h-0 flex-1 flex-col">
          <Suspense fallback={boardSkeleton}>
            {contextReady ? (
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
            ) : (
              boardSkeleton
            )}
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
          <FeedbackDialog
            title="任务刷新失败"
            message={refreshError ? '已保留当前任务。' : null}
            eventKey={refreshError}
          />
          {pageError ? (
            <ProjectError
              error={pageError}
              pending={query.isFetching}
              onRetry={() => void query.refetch()}
            />
          ) : loading || rows.length > 0 ? (
            <DataTable
              label="任务列表"
              showHeading={false}
              fitContent
              columns={columns}
              data={rows}
              isLoading={loading}
              isRefreshing={query.isRefetching}
              getRowId={(task) => task.id}
              resetKey={JSON.stringify(filters)}
              storageKey="aiflow.table.tasks.v1"
              growColumnId="title"
              bordered
              stickyLastColumn
              totalCount={query.data?.pages[0]?.total}
              hasMore={hasMore}
              isLoadingMore={query.isFetchingNextPage}
              loadMoreError={nextPageError}
              onLoadMore={() => {
                void query.fetchNextPage();
              }}
            />
          ) : (
            <ProjectEmpty
              title={filtered ? '当前筛选下没有任务' : '还没有任务'}
              description={
                filtered
                  ? '可调整或重置筛选条件后重试。'
                  : '创建第一条任务；可关联需求，由需求拆解交付。'
              }
            />
          )}
          {query.isSuccess && rows.length === 0 && (query.data.pages[0]?.total ?? 0) > 0 && (
            <FeedbackDialog
              type="warning"
              message="列表数据与统计不一致，请刷新重试。"
              eventKey={query.data}
            />
          )}
        </TabsContent>
      </div>
    </Tabs>
  );
}
