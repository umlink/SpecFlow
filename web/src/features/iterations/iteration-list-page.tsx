import { useUrlDraft } from '@/hooks/use-url-draft';
import { withDetailReturn } from '@/lib/detail-navigation';
import { lazy, Suspense, useCallback, useMemo } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useNavigate, useLocation, useParams, useSearchParams } from 'react-router';
import { DataTable } from '@/components/common/data-table';
import type { ColumnDef } from '@tanstack/react-table';
import { TableCellEdit } from '@/components/common/table-cell-edit';
import { useProjectAccess } from '@/features/projects';
import { useQueryClient } from '@tanstack/react-query';
import { updateIterationName } from './api';
import { ChevronDown, RotateCcw, Search } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { StatusBadge } from '@/components/business/status-badge';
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

import { paths } from '@/lib/paths';
import { ProjectEmpty, ProjectError } from '@/features/projects/project-feedback';
import { dateLabel } from '@/features/projects/format';
import { iterationListQuery } from './queries';
import { CreateIterationDialog } from './iteration-create-dialog';
import { iterationStatusLabels } from './format';
import type { IterationFilters } from './api';
import type { IterationOption } from './schemas';

const VelocityChart = lazy(() =>
  import('./velocity-chart').then((module) => ({ default: module.VelocityChart })),
);
const iterationStatuses = ['planned', 'active', 'completed'] as const;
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
      aria-label="正在加载迭代"
      className="flex min-h-64 flex-1 flex-col overflow-hidden rounded-lg border"
    >
      {Array.from({ length: 6 }, (_, index) => (
        <Skeleton key={index} className="h-11 w-full shrink-0 rounded-none" />
      ))}
      <span className="sr-only">正在加载迭代</span>
    </div>
  );
}
export function IterationListPage() {
  const { tenantId = '', projectId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const sourcePath = location.pathname + location.search;
  const navigate = useNavigate();
  const [codeDraft, setCodeDraft] = useUrlDraft(parseParam(params.get('code')));
  const status = parseEnum(params.get('status'), iterationStatuses);
  const code = parseParam(params.get('code'));
  const filters: IterationFilters = useMemo(() => {
    const parsed: IterationFilters = {};
    if (status) parsed.status = status;
    if (code) parsed.code = code;
    return parsed;
  }, [status, code]);
  const query = useInfiniteQuery(iterationListQuery(tenantId, projectId, filters));
  const cache = useQueryClient();
  const { canManage, canWrite } = useProjectAccess(tenantId, projectId);
  const refresh = useCallback(
    () => cache.invalidateQueries({ queryKey: ['tenant', tenantId, 'project', projectId] }),
    [cache, tenantId, projectId],
  );
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
  const hasMore = query.hasNextPage;
  const tableColumns = useMemo<ColumnDef<IterationOption>[]>(
    () => [
      { id: 'code', header: '编码', accessorKey: 'code', size: 130, enableHiding: false },
      {
        id: 'name',
        header: '名称',
        size: 280,
        enableHiding: false,
        cell: ({ row }) => (
          <Button
            variant="link"
            className="h-7 min-w-0 max-w-full justify-start px-0 text-[13px] text-foreground"
            aria-label={`打开迭代 ${row.original.name}`}
            onClick={() =>
              void navigate(
                withDetailReturn(paths.iteration(tenantId, projectId, row.original.id), sourcePath),
              )
            }
          >
            <Tooltip>
              <TooltipTrigger render={<span className="block truncate" />}>
                {row.original.name}
              </TooltipTrigger>
              <TooltipContent className="max-w-sm break-words">{row.original.name}</TooltipContent>
            </Tooltip>
          </Button>
        ),
      },
      {
        id: 'editName',
        header: '快捷更新',
        size: 170,
        cell: ({ row }) => (
          <TableCellEdit
            label={`修改迭代 ${row.original.code} 的名称`}
            value={row.original.name}
            display="修改名称"
            variant="compact"
            maxLength={120}
            disabled={!canManage || !canWrite}
            onRefresh={refresh}
            onSave={async (name) => {
              await updateIterationName(
                tenantId,
                projectId,
                row.original.id,
                name,
                row.original.version,
              );
              await refresh();
            }}
          />
        ),
      },
      {
        id: 'status',
        header: '状态',
        size: 120,
        cell: ({ row }) => (
          <StatusBadge
            status={row.original.status}
            label={iterationStatusLabels[row.original.status]}
          />
        ),
      },
      {
        id: 'dates',
        header: '计划起止',
        size: 220,
        cell: ({ row }) =>
          `${dateLabel(row.original.plannedStartDate)} – ${dateLabel(row.original.plannedEndDate)}`,
      },
      {
        id: 'started',
        header: '实际开始',
        size: 160,
        cell: ({ row }) =>
          row.original.actualStartedAt
            ? dateLabel(row.original.actualStartedAt.slice(0, 10))
            : '未开始',
      },
      {
        id: 'requirements',
        header: '需求数',
        size: 90,
        cell: ({ row }) => (
          <strong className="font-bold tabular-nums">{row.original.requirementCount}</strong>
        ),
      },
      {
        id: 'tasks',
        header: '任务数',
        size: 90,
        cell: ({ row }) => (
          <strong className="font-bold tabular-nums">{row.original.taskCount}</strong>
        ),
      },
    ],
    [canManage, canWrite, tenantId, projectId, navigate, sourcePath, refresh],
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
  return (
    <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col gap-4">
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="secondary"
                size="sm"
                className="h-7 min-w-32 justify-between border-0 shadow-none"
                aria-label="按状态筛选"
              />
            }
          >
            {status ? (
              <StatusBadge status={status} label={iterationStatusLabels[status]} />
            ) : (
              '全部状态'
            )}
            <ChevronDown className="size-3.5 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuRadioGroup
              value={status || 'all'}
              onValueChange={(value: unknown) => {
                if (typeof value === 'string') update({ status: value === 'all' ? null : value });
              }}
            >
              <DropdownMenuRadioItem value="all">全部状态</DropdownMenuRadioItem>
              {Object.entries(iterationStatusLabels).map(([value, label]) => (
                <DropdownMenuRadioItem key={value} value={value}>
                  <StatusBadge status={value} label={label} />
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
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
            placeholder="按编码精确查询，如 I-0001"
            aria-label="按业务编码查询"
            className="h-7 w-56 border-transparent bg-secondary text-[13px] shadow-none"
          />
          <Button type="submit" size="sm" className="h-7">
            <Search data-icon="inline-start" />
            查询
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-7"
            onClick={() => {
              setCodeDraft('');
              update({ status: null, code: null });
            }}
          >
            <RotateCcw data-icon="inline-start" />
            重置
          </Button>
        </form>
      </div>
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-medium">迭代列表</h2>
          <span className="rounded-md bg-secondary px-1.5 py-0.5 text-xs font-bold text-foreground tabular-nums">
            {query.data?.pages[0]?.total ?? '—'}
          </span>
        </div>
        <CreateIterationDialog
          tenantId={tenantId}
          projectId={projectId}
          onCreated={(iteration) =>
            void navigate(
              withDetailReturn(paths.iteration(tenantId, projectId, iteration.id), sourcePath),
            )
          }
        />
      </header>
      {query.isPending ? (
        <ListSkeleton />
      ) : query.isError ? (
        <ProjectError error={query.error} onRetry={() => void query.refetch()} />
      ) : rows.length ? (
        <DataTable
          label="迭代表格"
          showHeading={false}
          columns={tableColumns}
          data={rows}
          getRowId={(row) => row.id}
          resetKey={`${tenantId}:${projectId}:${JSON.stringify(filters)}`}
          storageKey="krflow:iterations:columns"
          growColumnId="name"
          bordered
          stickyLastColumn
          totalCount={query.data?.pages[0]?.total ?? rows.length}
          hasMore={hasMore}
          isLoadingMore={query.isFetchingNextPage}
          loadMoreError={query.isFetchNextPageError}
          onLoadMore={() => void query.fetchNextPage()}
        />
      ) : (
        <ProjectEmpty
          title="还没有迭代"
          description={
            code || status
              ? '没有匹配当前筛选的迭代，可重置筛选后查看全部。'
              : '创建第一个迭代，把需求排入后按节奏交付。'
          }
        />
      )}
      <Suspense fallback={<Skeleton className="h-9 w-full shrink-0" />}>
        <VelocityChart tenantId={tenantId} projectId={projectId} />
      </Suspense>
    </div>
  );
}
