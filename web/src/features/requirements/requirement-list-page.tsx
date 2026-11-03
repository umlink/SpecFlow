import { useUrlDraft } from '@/hooks/use-url-draft';
import { withDetailReturn } from '@/lib/detail-navigation';
import { requirementFilterQuery } from './api';
import { LabelFilter } from '@/features/labels';
import { useCallback, useMemo } from 'react';
import { TableCellEdit } from '@/components/common/table-cell-edit';
import { useQueryClient } from '@tanstack/react-query';
import { useProjectAccess } from '@/features/projects';
import { updateRequirementFields } from './api';
import { prioritySchema } from './schemas';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useNavigate, useLocation, useParams, useSearchParams } from 'react-router';
import { Search, TriangleAlert } from 'lucide-react';
import { StatusBadge } from '@/components/business/status-badge';
import { PriorityBadge } from '@/components/business/priority-badge';
import { Button } from '@/components/ui/button';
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
import { ApiError } from '@/lib/api/client';
import { paths } from '@/lib/paths';
import { ExportExcelButton } from '@/features/exports/export-excel-button';
import { ProjectEmpty, ProjectError } from '@/features/projects/project-feedback';
import { priorityLabels, requirementStatusLabels } from '@/features/projects';
import { projectCandidatesQuery } from '@/features/projects';
import { projectIterationsQuery } from '@/features/iterations';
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
    <div role="status" aria-label="正在加载需求" className="flex flex-col gap-2">
      {Array.from({ length: 8 }, (_, index) => (
        <Skeleton key={index} className="h-12 w-full rounded-lg" />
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
    if (assignee) parsed.assigneeId = assignee;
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
              options={prioritySchema.options.map((value) => ({ value, label: value }))}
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
    <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col gap-6">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="mr-auto min-w-0">
          <p className="text-sm text-muted-foreground">
            需求可先留在未规划；进入实现中前需排入计划中或进行中的迭代。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ExportExcelButton
            tenantId={tenantId}
            projectId={projectId}
            kind="requirements"
            filters={requirementFilterQuery(filters)}
            label="导出需求 Excel"
          />
          <CreateRequirementDialog
            tenantId={tenantId}
            projectId={projectId}
            onCreated={(requirement) =>
              void navigate(`${paths.project(tenantId, projectId)}/requirements/${requirement.id}`)
            }
          />
        </div>
      </header>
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
            <SelectValue>
              {status ? (
                <StatusBadge status={status} label={requirementStatusLabels[status]} />
              ) : (
                '全部状态'
              )}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部状态</SelectItem>
            {Object.entries(requirementStatusLabels).map(([value, label]) => (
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
                ? '未规划'
                : iteration
                  ? (iterationNames.get(iteration) ?? '所选迭代')
                  : '全部迭代'}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部迭代</SelectItem>
            <SelectItem value="unplanned">未规划</SelectItem>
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
              {assignee
                ? (members.data?.items.find((item) => item.userId === assignee)?.displayName ??
                  '所选成员')
                : '全部负责人'}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部负责人</SelectItem>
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
            placeholder="按编码精确查询，如 R-0001"
            aria-label="按业务编码查询"
            className="w-56"
          />
          <Button type="submit" variant="outline">
            <Search data-icon="inline-start" />
            查询
          </Button>
        </form>
      </div>
      {loading ? (
        <ListSkeleton />
      ) : loadError ? (
        <ProjectError error={loadError} onRetry={() => void query.refetch()} />
      ) : rows.length ? (
        <DataTable
          key={`${tenantId}:${projectId}`}
          label="需求列表"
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
            code
              ? '没有匹配该编码的需求；请确认编码输入是否完整。'
              : '先描述需求目标与可选验收标准，再手工建任务或用 AI 生成待确认草稿；开始实现前排入迭代。'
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
