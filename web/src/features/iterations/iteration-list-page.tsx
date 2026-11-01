import { useUrlDraft } from '@/hooks/use-url-draft';
import { withDetailReturn } from '@/lib/detail-navigation';
import { lazy, Suspense, useMemo, useRef } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useNavigate, useLocation, useParams, useSearchParams } from 'react-router';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Search } from 'lucide-react';
import { StatusBadge } from '@/components/business/status-badge';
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
import { cn } from '@/lib/utils';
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
const ROW_HEIGHT = 52;
const columns = 'grid grid-cols-[92px_minmax(0,1fr)_88px_180px_180px_88px_88px] items-center gap-3';
const iterationStatuses = ['planned', 'active', 'completed'] as const;
function parseEnum<T extends string>(value: string | null, options: readonly T[]): T | '' {
  return options.find((option) => option === value) ?? '';
}
function parseParam(value: string | null): string {
  return value ?? '';
}
function ListSkeleton() {
  return (
    <div role="status" aria-label="正在加载迭代" className="flex flex-col gap-2">
      {Array.from({ length: 6 }, (_, index) => (
        <Skeleton key={index} className="h-12 w-full rounded-lg" />
      ))}
      <span className="sr-only">正在加载迭代</span>
    </div>
  );
}
function IterationRow({
  iteration,
  onSelect,
}: {
  iteration: IterationOption;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        columns,
        'h-full w-full rounded-lg px-3 text-left text-sm transition-colors hover:bg-accent/60',
      )}
      aria-label={`打开迭代 ${iteration.name}`}
    >
      <span className="font-mono text-xs text-muted-foreground">{iteration.code}</span>
      <span className="truncate font-medium">{iteration.name}</span>
      <StatusBadge status={iteration.status} label={iterationStatusLabels[iteration.status]} />
      <span className="truncate text-xs text-muted-foreground">
        {dateLabel(iteration.plannedStartDate)} – {dateLabel(iteration.plannedEndDate)}
      </span>
      <span className="truncate text-xs text-muted-foreground">
        {iteration.actualStartedAt
          ? `实际开始 ${new Intl.DateTimeFormat('zh-CN', {
              month: 'short',
              day: 'numeric',
              timeZone: 'UTC',
            }).format(new Date(iteration.actualStartedAt))}`
          : '未开始'}
      </span>
      <span className="text-xs text-muted-foreground tabular-nums">
        需求 {iteration.requirementCount}
      </span>
      <span className="text-xs text-muted-foreground tabular-nums">任务 {iteration.taskCount}</span>
    </button>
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
  return (
    <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col gap-6">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="mr-auto min-w-0">
          <p className="text-sm text-muted-foreground">
            同一项目同时最多一个进行中迭代；完成迭代会移出未完成需求与执行态任务并保留关闭快照。
          </p>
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
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <Select
          value={status || 'all'}
          onValueChange={(value) => update({ status: value === 'all' ? null : value })}
        >
          <SelectTrigger className="w-32" aria-label="按状态筛选">
            <SelectValue>
              {status ? (
                <StatusBadge status={status} label={iterationStatusLabels[status]} />
              ) : (
                '全部状态'
              )}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部状态</SelectItem>
            {Object.entries(iterationStatusLabels).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                <StatusBadge status={value} label={label} />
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
            placeholder="按编码精确查询，如 I-0001"
            aria-label="按业务编码查询"
            className="w-56"
          />
          <Button type="submit" variant="outline">
            <Search data-icon="inline-start" />
            查询
          </Button>
        </form>
      </div>
      {query.isPending ? (
        <ListSkeleton />
      ) : query.isError ? (
        <ProjectError error={query.error} onRetry={() => void query.refetch()} />
      ) : rows.length ? (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
          <div
            className={cn(
              columns,
              'shrink-0 px-4 text-[11px] font-medium uppercase tracking-wide text-muted-foreground',
            )}
          >
            <span>编码</span>
            <span>名称</span>
            <span>状态</span>
            <span>计划起止</span>
            <span>实际开始</span>
            <span>需求数</span>
            <span>任务数</span>
          </div>
          <div
            ref={scrollRef}
            onScroll={onScroll}
            className="min-h-0 min-w-0 flex-1 overflow-y-auto rounded-xl border bg-card shadow-sm shadow-black/[0.03]"
          >
            <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
              {virtualizer.getVirtualItems().map((virtualRow) => {
                const iteration = rows[virtualRow.index];
                if (!iteration) return null;
                return (
                  <div
                    key={iteration.id}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: virtualRow.size,
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                  >
                    <IterationRow
                      iteration={iteration}
                      onSelect={() =>
                        void navigate(
                          withDetailReturn(
                            paths.iteration(tenantId, projectId, iteration.id),
                            sourcePath,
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
                正在加载更多迭代…
              </p>
            )}
          </div>
          <p className="text-xs text-muted-foreground" aria-live="polite">
            共 {query.data?.pages[0]?.total ?? rows.length} 个迭代 · 已加载 {rows.length} 个
            {hasMore && '，向下滚动继续加载'}
          </p>
        </div>
      ) : (
        <ProjectEmpty
          title="还没有迭代"
          description={
            code
              ? '没有匹配该编码的迭代；请确认编码输入是否完整。'
              : '创建第一个迭代，把需求排入后按节奏交付。'
          }
        />
      )}
      <Suspense fallback={<Skeleton className="h-64 w-full shrink-0" />}>
        <VelocityChart tenantId={tenantId} projectId={projectId} />
      </Suspense>
    </div>
  );
}
