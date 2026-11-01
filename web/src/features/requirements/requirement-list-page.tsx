import { useUrlDraft } from '@/hooks/use-url-draft';
import { withDetailReturn } from '@/lib/detail-navigation';
import { requirementFilterQuery } from './api';
import { LabelFilter, LabelBadges } from '@/features/labels';
import { useMemo, useRef } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useNavigate, useLocation, useParams, useSearchParams } from 'react-router';
import { useVirtualizer } from '@tanstack/react-virtual';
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
import { cn } from '@/lib/utils';
import { paths } from '@/lib/paths';
import { ExportExcelButton } from '@/features/exports/export-excel-button';
import { ProjectEmpty, ProjectError } from '@/features/projects/project-feedback';
import { priorityLabels, requirementStatusLabels } from '@/features/projects';
import { projectCandidatesQuery } from '@/features/projects';
import { projectIterationsQuery } from '@/features/iterations';
import { requirementListQuery } from './queries';
import { CreateRequirementDialog } from './requirement-create-dialog';
import type { RequirementFilters } from './api';
import type { RequirementSummary } from './schemas';

const ROW_HEIGHT = 52;
const columns =
  'grid grid-cols-[92px_minmax(0,1fr)_84px_64px_108px_150px_112px] items-center gap-3';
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
function RequirementRow({
  requirement,
  iterationNames,
  onSelect,
}: {
  requirement: RequirementSummary;
  iterationNames: Map<string, string>;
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
      aria-label={`打开需求 ${requirement.title}`}
    >
      <span className="font-mono text-xs text-muted-foreground">{requirement.code}</span>
      <span className="flex min-w-0 items-center gap-2">
        <span className="truncate font-medium">{requirement.title}</span>
        <LabelBadges labels={(requirement.labels ?? []).slice(0, 1)} />
      </span>
      <StatusBadge
        status={requirement.status}
        label={requirementStatusLabels[requirement.status]}
      />
      <PriorityBadge priority={requirement.priority} compact />
      <span className="truncate text-xs text-muted-foreground">
        {requirement.assignee?.displayName ?? '未分配'}
      </span>
      <span className="truncate text-xs text-muted-foreground">
        {requirement.iterationId
          ? (iterationNames.get(requirement.iterationId) ?? '迭代')
          : '未规划'}
      </span>
      <span className="text-right text-xs text-muted-foreground tabular-nums">
        {new Intl.DateTimeFormat('zh-CN', {
          month: 'short',
          day: 'numeric',
          timeZone: 'UTC',
        }).format(new Date(requirement.updatedAt))}
      </span>
    </button>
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
  const loading = query.isPending || iterations.isPending;
  const loadError = query.error;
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
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
          <div
            className={cn(
              columns,
              'shrink-0 px-4 text-[11px] font-medium uppercase tracking-wide text-muted-foreground',
            )}
          >
            <span>编码</span>
            <span>标题</span>
            <span>状态</span>
            <span>优先级</span>
            <span>负责人</span>
            <span>所属迭代</span>
            <span className="text-right">更新时间</span>
          </div>
          <div
            ref={scrollRef}
            onScroll={onScroll}
            className="min-h-0 min-w-0 flex-1 overflow-y-auto rounded-xl border bg-card shadow-sm shadow-black/[0.03]"
          >
            <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
              {virtualizer.getVirtualItems().map((virtualRow) => {
                const requirement = rows[virtualRow.index];
                if (!requirement) return null;
                return (
                  <div
                    key={requirement.id}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: virtualRow.size,
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                  >
                    <RequirementRow
                      requirement={requirement}
                      iterationNames={iterationNames}
                      onSelect={() =>
                        void navigate(
                          withDetailReturn(
                            `${paths.project(tenantId, projectId)}/requirements/${requirement.id}`,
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
                正在加载更多需求…
              </p>
            )}
          </div>
          <p className="text-xs text-muted-foreground" aria-live="polite">
            共 {query.data?.pages[0]?.total ?? rows.length} 条需求 · 已加载 {rows.length} 条
            {hasMore && '，向下滚动继续加载'}
          </p>
        </div>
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
