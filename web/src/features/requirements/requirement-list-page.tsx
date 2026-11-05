import { FilterTrigger } from '@/components/common/filter-trigger';
import { useUrlDraft } from '@/hooks/use-url-draft';
import { withDetailReturn } from '@/lib/detail-navigation';
import { requirementFilterQuery } from './api';
import { LabelFilter } from '@/features/labels';
import { useCallback, useMemo } from 'react';
import { TableCellEdit } from '@/components/common/table-cell-edit';
import { useQueryClient } from '@tanstack/react-query';
import { ProjectMemberSearchSelect, useProjectAccess } from '@/features/projects';
import { updateRequirementFields } from './api';
import { prioritySchema } from './schemas';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useNavigate, useLocation, useParams, useSearchParams } from 'react-router';
import { RotateCcw, Search, TriangleAlert } from 'lucide-react';
import { StatusBadge } from '@/components/business/status-badge';
import { PriorityBadge } from '@/components/business/priority-badge';
import { Button } from '@/components/ui/button';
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
import { ApiError } from '@/lib/api/client';
import { paths } from '@/lib/paths';
import { ExportExcelButton } from '@/features/exports/export-excel-button';
import { ProjectEmpty, ProjectError } from '@/features/projects/project-feedback';
import { priorityLabels, requirementStatusLabels } from '@/features/projects';
import { projectCandidatesQuery } from '@/features/projects';
import { IterationSearchSelect, projectIterationsQuery } from '@/features/iterations';
import { requirementListQuery } from './queries';
import { CreateRequirementDialog } from './requirement-create-dialog';
import type { RequirementFilters } from './api';
import { requirementTableColumns } from './requirement-table-columns';

const requirementStatuses = ['draft', 'confirmed', 'in_progress', 'done', 'cancelled'] as const;
const priorities = ['P0', 'P1', 'P2', 'P3'] as const;
function parseEnum<T extends string>(value: string | null, options: readonly T[]): T | '' {
  return options.find((option) => option === value) ?? '';
}
function parseParam(value: string | null): string {
  return value ?? '';
}
function ListSkeleton() {
  return (
    <div
      role="status"
      aria-label="正在加载需求"
      className="flex min-h-64 flex-1 flex-col overflow-hidden rounded-lg border"
    >
      {Array.from({ length: 8 }, (_, index) => (
        <Skeleton key={index} className="h-11 w-full shrink-0 rounded-none" />
      ))}
      <span className="sr-only">正在加载需求</span>
    </div>
  );
}
export function RequirementListPage() {
  const { tenantId = '', projectId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const sourcePath = location.pathname + location.search;
  const navigate = useNavigate();
  const [codeDraft, setCodeDraft] = useUrlDraft(parseParam(params.get('code')));
  const status = parseEnum(params.get('status'), requirementStatuses);
  const priority = parseEnum(params.get('priority'), priorities);
  const iteration = parseParam(params.get('iteration'));
  const assignee = parseParam(params.get('assignee'));
  const code = parseParam(params.get('code'));
  const labelId = parseParam(params.get('labelId'));
  const filters: RequirementFilters = useMemo(() => {
    const parsed: RequirementFilters = {};
    if (status) parsed.status = status;
    if (priority) parsed.priority = priority;
    if (iteration === 'unplanned') parsed.unplanned = true;
    else if (iteration) parsed.iterationId = iteration;
    if (assignee === 'unassigned') parsed.unassigned = true;
    else if (assignee) parsed.assigneeId = assignee;
    if (code) parsed.code = code;
    if (labelId) parsed.labelId = labelId;
    return parsed;
  }, [status, priority, iteration, assignee, code, labelId]);
  const query = useInfiniteQuery(requirementListQuery(tenantId, projectId, filters));
  const iterations = useQuery(projectIterationsQuery(tenantId, projectId));
  const members = useQuery(projectCandidatesQuery(tenantId, projectId, '', true));
  const iterationNames = useMemo(
    () => new Map((iterations.data?.items ?? []).map((item) => [item.id, item.name])),
    [iterations.data],
  );
  const cache = useQueryClient();
  const { canWrite } = useProjectAccess(tenantId, projectId);
  const refresh = useCallback(
    () => cache.invalidateQueries({ queryKey: ['tenant', tenantId, 'project', projectId] }),
    [cache, tenantId, projectId],
  );
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
  const hasMore = query.hasNextPage;
  const columns = useMemo(
    () =>
      requirementTableColumns(
        iterationNames,
        (requirement) => {
          void navigate(
            withDetailReturn(
              `${paths.project(tenantId, projectId)}/requirements/${requirement.id}`,
              sourcePath,
            ),
          );
        },
        {
          priority: (row) => (
            <TableCellEdit
              label={`修改需求 ${row.code} 的优先级`}
              value={row.priority}
              variant="compact"
              triggerContent={<PriorityBadge priority={row.priority} />}
              options={prioritySchema.options.map((value) => ({
                value,
                label: `${value} ${priorityLabels[value]}`,
              }))}
              disabled={!canWrite}
              onRefresh={refresh}
              onSave={async (value) => {
                await updateRequirementFields(
                  tenantId,
                  projectId,
                  row.id,
                  { priority: prioritySchema.parse(value) },
                  row.version,
                );
                await refresh();
              }}
            />
          ),
          assignee: (row) => (
            <TableCellEdit
              label={`修改需求 ${row.code} 的负责人`}
              variant="compact"
              value={row.assignee?.id ?? 'unassigned'}
              display={row.assignee?.displayName ?? '未分配'}
              options={[
                { value: 'unassigned', label: '未分配' },
                ...(members.data?.items ?? []).map((member) => ({
                  value: member.userId,
                  label: member.displayName,
                })),
              ]}
              disabled={!canWrite || members.isPending || members.isError}
              onRefresh={refresh}
              onSave={async (value) => {
                await updateRequirementFields(
                  tenantId,
                  projectId,
                  row.id,
                  { assigneeId: value === 'unassigned' ? null : value },
                  row.version,
                );
                await refresh();
              }}
            />
          ),
        },
      ),
    [
      iterationNames,
      navigate,
      tenantId,
      projectId,
      sourcePath,
      members.data,
      members.isError,
      members.isPending,
      canWrite,
      refresh,
    ],
  );
  function update(next: Record<string, string | null>): void {
    setParams((previous) => {
      const values = new URLSearchParams(previous);
      for (const [key, value] of Object.entries(next)) {
        if (value) values.set(key, value);
        else values.delete(key);
      }
      return values;
    });
  }
  const loading = query.isPending || iterations.isPending;
  const mayRetryNextPage =
    query.isFetchNextPageError &&
    (!(query.error instanceof ApiError) ||
      query.error.status === null ||
      query.error.status >= 500 ||
      query.error.status === 429);
  const loadError = mayRetryNextPage ? null : query.error;
  return (
    <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col gap-4">
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <DropdownMenu>
          <DropdownMenuTrigger render={<FilterTrigger className="w-32" aria-label="按状态筛选" />}>
            {status ? (
              <StatusBadge status={status} label={requirementStatusLabels[status]} />
            ) : (
              '全部状态'
            )}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuRadioGroup
              value={status || 'all'}
              onValueChange={(value: unknown) => {
                if (typeof value === 'string') update({ status: value === 'all' ? null : value });
              }}
            >
              <DropdownMenuRadioItem value="all">全部状态</DropdownMenuRadioItem>
              {Object.entries(requirementStatusLabels).map(([value, label]) => (
                <DropdownMenuRadioItem key={value} value={value}>
                  <StatusBadge status={value} label={label} />
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<FilterTrigger className="w-28" aria-label="按优先级筛选" />}
          >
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
        <LabelFilter
          tenantId={tenantId}
          projectId={projectId}
          value={labelId}
          variant="dropdown"
          onChange={(id) => update({ labelId: id })}
        />
        <IterationSearchSelect
          tenantId={tenantId}
          projectId={projectId}
          value={iteration}
          selectedLabel={iterationNames.get(iteration)}
          onChange={(value) => update({ iteration: value })}
        />
        <ProjectMemberSearchSelect
          tenantId={tenantId}
          projectId={projectId}
          value={assignee}
          selectedLabel={rows.find((row) => row.assignee?.id === assignee)?.assignee?.displayName}
          onChange={(value) => update({ assignee: value })}
        />
        <form
          className="flex min-w-0 flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            update({ code: codeDraft.trim() || null });
          }}
        >
          <Input
            value={codeDraft}
            onChange={(event) => setCodeDraft(event.target.value)}
            placeholder="按编码精确查询，如 R-0001"
            aria-label="按业务编码查询"
            className="h-7 w-56 border-transparent bg-secondary text-xs"
          />
          <Button type="submit" size="sm">
            <Search data-icon="inline-start" />
            查询
          </Button>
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
              labelId: null,
              iteration: null,
              assignee: null,
              code: null,
            });
          }}
        >
          <RotateCcw data-icon="inline-start" />
          重置
        </Button>
      </div>
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-medium">需求列表</h2>
          {query.data && (
            <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground tabular-nums">
              {query.data.pages[0]?.total ?? 0}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ExportExcelButton
            tenantId={tenantId}
            projectId={projectId}
            kind="requirements"
            filters={requirementFilterQuery(filters)}
            label="Excel"
          />
          <CreateRequirementDialog
            tenantId={tenantId}
            projectId={projectId}
            onCreated={(requirement) =>
              void navigate(
                withDetailReturn(
                  `${paths.project(tenantId, projectId)}/requirements/${requirement.id}`,
                  sourcePath,
                ),
              )
            }
          />
        </div>
      </header>
      {loading ? (
        <ListSkeleton />
      ) : loadError ? (
        <ProjectError error={loadError} onRetry={() => void query.refetch()} />
      ) : rows.length ? (
        <DataTable
          key={`${tenantId}:${projectId}`}
          label="需求列表"
          showHeading={false}
          bordered
          columns={columns}
          data={rows}
          getRowId={(requirement) => requirement.id}
          resetKey={sourcePath}
          storageKey="aiflow.table.requirements.v1"
          growColumnId="title"
          totalCount={query.data?.pages[0]?.total}
          hasMore={hasMore}
          isLoadingMore={query.isFetchingNextPage}
          loadMoreError={query.isFetchNextPageError}
          onLoadMore={() => {
            void query.fetchNextPage();
          }}
        />
      ) : (
        <ProjectEmpty
          title="还没有需求"
          description={
            Object.keys(filters).length
              ? '没有匹配当前筛选的需求，可重置筛选后查看全部。'
              : '创建第一个需求，描述目标与验收标准。'
          }
        />
      )}
      {query.isSuccess && rows.length === 0 && (query.data.pages[0]?.total ?? 0) > 0 && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <TriangleAlert className="size-3.5" aria-hidden="true" />
          列表数据与统计不一致，请刷新重试。
        </p>
      )}
    </div>
  );
}
