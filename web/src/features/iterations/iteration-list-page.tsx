import { listReadFeedback } from '@/lib/api/list-read-feedback';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { TruncatedText } from '@/components/common/truncated-text';
import { iterationStatusValues } from './schemas';
import { FilterTrigger } from '@/components/common/filter-trigger';
import { useQuerySubmit, useUrlDraft } from '@/hooks/use-url-draft';
import { QuerySubmitButton } from '@/components/common/query-submit-button';
import { withDetailReturn } from '@/lib/detail-navigation';
import { useMemo } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useNavigate, useLocation, useParams, useSearchParams } from 'react-router';
import { DataTable } from '@/components/common/data-table';
import type { ColumnDef } from '@tanstack/react-table';
import { CalendarRange, RotateCcw } from 'lucide-react';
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
import { paths } from '@/lib/paths';
import { ProjectEmpty, ProjectError } from '@/features/projects/project-feedback';
import { dateLabel } from '@/features/projects/format';
import { iterationListQuery } from './queries';
import { CreateIterationDialog } from './iteration-create-dialog';
import { iterationStatusLabels } from './format';
import type { IterationFilters } from './api';
import type { IterationOption } from './schemas';

function parseEnum<T extends string>(value: string | null, options: readonly T[]): T | '' {
  return options.find((option) => option === value) ?? '';
}
function parseParam(value: string | null): string {
  return value ?? '';
}
export function IterationListPage() {
  const { tenantId = '', projectId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const sourcePath = location.pathname + location.search;
  const navigate = useNavigate();
  const [codeDraft, setCodeDraft] = useUrlDraft(parseParam(params.get('code')));
  const status = parseEnum(params.get('status'), iterationStatusValues);
  const code = parseParam(params.get('code'));
  const filters: IterationFilters = useMemo(() => {
    const parsed: IterationFilters = {};
    if (status) parsed.status = status;
    if (code) parsed.code = code;
    return parsed;
  }, [status, code]);
  const query = useInfiniteQuery(iterationListQuery(tenantId, projectId, filters));
  const searchSubmit = useQuerySubmit();
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
  const { pageError, refreshError, nextPageError } = listReadFeedback(query);
  const hasMore = query.hasNextPage;
  const tableColumns = useMemo<ColumnDef<IterationOption>[]>(
    () => [
      {
        id: 'code',
        header: '编码',
        accessorKey: 'code',
        size: 130,
        enableHiding: false,
        meta: { copy: true },
        cell: ({ row }) => (
          <TruncatedText
            text={row.original.code}
            className="flex-1 font-mono text-[11px] font-semibold text-muted-foreground"
          />
        ),
      },
      {
        id: 'name',
        header: '名称',
        size: 280,
        enableHiding: false,
        cell: ({ row }) => (
          <TruncatedText
            text={row.original.name}
            render={
              <Button
                variant="link"
                className="h-7 min-w-0 max-w-full justify-start px-0 text-[13px] text-foreground"
                aria-label={`打开迭代 ${row.original.name}`}
                onClick={() =>
                  void navigate(
                    withDetailReturn(
                      paths.iteration(tenantId, projectId, row.original.id),
                      sourcePath,
                    ),
                  )
                }
              />
            }
          >
            <span data-overflow-text className="block min-w-0 truncate">
              {row.original.name}
            </span>
          </TruncatedText>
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
    [tenantId, projectId, navigate, sourcePath],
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
          <DropdownMenuTrigger render={<FilterTrigger aria-label="按状态筛选" />}>
            {status ? (
              <StatusBadge status={status} label={iterationStatusLabels[status]} />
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
              {Object.entries(iterationStatusLabels).map(([value, label]) => (
                <DropdownMenuRadioItem key={value} value={value}>
                  <StatusBadge status={value} label={label} />
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <form
          className="flex min-w-0 max-w-full items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const next = codeDraft.trim();
            const options = iterationListQuery(tenantId, projectId, {
              ...filters,
              code: next || undefined,
            });
            searchSubmit.submit(
              (client) => client.fetchInfiniteQuery({ ...options, staleTime: 0 }),
              next !== code ? () => update({ code: next || null }) : undefined,
            );
          }}
        >
          <Input
            value={codeDraft}
            onChange={(event) => setCodeDraft(event.target.value)}
            placeholder="按编码，如 DEMO-I-1"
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
            update({ status: null, code: null });
          }}
        >
          <RotateCcw data-icon="inline-start" />
          重置
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <header className="flex min-h-8 shrink-0 flex-wrap items-center justify-between gap-4">
          <h2 className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
            <CalendarRange className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            迭代列表
          </h2>
          <CreateIterationDialog
            key={JSON.stringify([tenantId, projectId])}
            tenantId={tenantId}
            projectId={projectId}
            onCreated={(iteration) =>
              void navigate(
                withDetailReturn(paths.iteration(tenantId, projectId, iteration.id), sourcePath),
              )
            }
          />
        </header>
        <FeedbackDialog
          title="迭代刷新失败"
          message={refreshError ? '已保留当前迭代。' : null}
          eventKey={refreshError}
        />
        {pageError ? (
          <ProjectError
            error={pageError}
            pending={query.isFetching}
            onRetry={() => void query.refetch()}
          />
        ) : query.isPending || rows.length > 0 ? (
          <DataTable
            label="迭代表格"
            showHeading={false}
            fitContent
            columns={tableColumns}
            data={rows}
            isLoading={query.isPending}
            isRefreshing={query.isRefetching}
            getRowId={(row) => row.id}
            resetKey={`${tenantId}:${projectId}:${JSON.stringify(filters)}`}
            storageKey="krflow:iterations:columns"
            growColumnId="name"
            bordered
            stickyLastColumn
            totalCount={query.data?.pages[0]?.total ?? rows.length}
            hasMore={hasMore}
            isLoadingMore={query.isFetchingNextPage}
            loadMoreError={nextPageError}
            onLoadMore={() => void query.fetchNextPage()}
          />
        ) : (
          <ProjectEmpty
            title={code || status ? '当前筛选下没有迭代' : '还没有迭代'}
            description={
              code || status
                ? '可调整或重置筛选条件后重试。'
                : '创建第一个迭代，把需求排入后按节奏交付。'
            }
          />
        )}
      </div>
    </div>
  );
}
