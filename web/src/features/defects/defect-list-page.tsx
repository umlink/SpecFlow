import { useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Search, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusBadge } from '@/components/business/status-badge';
import { ProjectError } from '@/features/projects/project-feedback';
import { projectCandidatesQuery } from '@/features/projects';
import { projectIterationsQuery } from '@/features/iterations';
import { requirementOptionsQuery } from '@/features/requirements';
import { ExportExcelButton } from '@/features/exports/export-excel-button';
import { paths } from '@/lib/paths';
import { defectFilterQuery } from './api';
import { CreateDefectDialog } from './create-defect-dialog';
import { defectListQuery } from './queries';
import type { DefectFilters } from './api';
import type { DefectResolution, DefectSeverity, DefectStatus, DefectPriority } from './schemas';

const statusLabels: Record<DefectStatus, string> = {
  reported: '待处理',
  in_progress: '处理中',
  waiting_design: '待需求设计',
  ready_for_retest: '待回归',
  closed: '已关闭',
  reopened: '已重开',
};
const severityLabels = { critical: '致命', high: '高', medium: '中', low: '低' } as const;
const priorityLabels = { P0: 'P0', P1: 'P1', P2: 'P2', P3: 'P3' } as const;
const resolutionLabels: Record<DefectResolution, string> = {
  fixed: '已修复',
  not_a_bug: '不是问题',
  duplicate: '重复缺陷',
  cannot_reproduce: '无法复现',
  wont_fix: '拒绝修复',
  design_change_required: '需求/设计调整',
};
const rowHeight = 64;

function parseIds(value: string | null): string[] {
  return (
    value
      ?.split(',')
      .map((item) => item.trim())
      .filter(Boolean) ?? []
  );
}

export function DefectListPage() {
  const { tenantId = '', projectId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const personScope =
    (params.get('personScope') as DefectFilters['personScope'] | null) ?? 'assigned_to_me';
  const personField =
    (params.get('personField') as DefectFilters['personField'] | null) ?? undefined;
  const personIds = parseIds(params.get('personIds'));
  const status = (params.get('status') as DefectStatus | null) ?? '';
  const resolution = (params.get('resolution') as DefectResolution | null) ?? '';
  const severity = (params.get('severity') as DefectSeverity | null) ?? '';
  const priority = (params.get('priority') as DefectPriority | null) ?? '';
  const requirementIds = parseIds(params.get('requirementIds'));
  const iterationIds = parseIds(params.get('iterationIds'));
  const keyword = params.get('keyword') ?? '';
  const [peopleOpen, setPeopleOpen] = useState(false);
  const filters: DefectFilters = useMemo(
    () => ({
      personScope,
      ...(personScope === 'selected' ? { personField: personField ?? 'assignee', personIds } : {}),
      ...(status ? { status: [status] } : {}),
      ...(resolution ? { resolution: [resolution] } : {}),
      ...(severity ? { severity: [severity] } : {}),
      ...(priority ? { priority: [priority] } : {}),
      ...(requirementIds.length ? { requirementIds } : {}),
      ...(iterationIds.length ? { iterationIds } : {}),
      ...(keyword.trim() ? { keyword: keyword.trim() } : {}),
    }),
    [
      iterationIds,
      keyword,
      personField,
      personIds,
      personScope,
      priority,
      requirementIds,
      resolution,
      severity,
      status,
    ],
  );
  const incompletePeopleSelection = personScope === 'selected' && personIds.length === 0;
  const query = useInfiniteQuery(
    defectListQuery(tenantId, projectId, filters, 30, !incompletePeopleSelection),
  );
  const members = useQuery(projectCandidatesQuery(tenantId, projectId, '', peopleOpen));
  const requirements = useQuery(requirementOptionsQuery(tenantId, projectId, true));
  const iterations = useQuery(projectIterationsQuery(tenantId, projectId));
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
  const scrollRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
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
  function togglePerson(id: string): void {
    const next = personIds.includes(id)
      ? personIds.filter((value) => value !== id)
      : [...personIds, id];
    update({
      personScope: next.length ? 'selected' : null,
      personField: next.length ? (personField ?? 'assignee') : null,
      personIds: next.length ? next.join(',') : null,
    });
  }
  function onScroll(): void {
    const element = scrollRef.current;
    if (!element || !query.hasNextPage || query.isFetchingNextPage) return;
    if (element.scrollHeight - element.scrollTop - element.clientHeight < 240)
      void query.fetchNextPage();
  }
  const exportFilters = defectFilterQuery(filters);
  return (
    <div className="flex min-w-0 w-full flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">缺陷</h1>
          <p className="text-sm text-muted-foreground">
            测试发现后直接进入处理队列；修复完成后进入待回归。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ExportExcelButton
            tenantId={tenantId}
            projectId={projectId}
            kind="defects"
            filters={exportFilters}
            label="导出缺陷 Excel"
            disabled={incompletePeopleSelection}
          />
          <CreateDefectDialog
            tenantId={tenantId}
            projectId={projectId}
            onCreated={(defect) => void navigate(paths.defect(tenantId, projectId, defect.id))}
          />
        </div>
      </header>
      <div className="flex flex-wrap items-center gap-3">
        <Select
          value={personScope}
          onValueChange={(value) =>
            update({
              personScope: value === 'assigned_to_me' ? null : value,
              personIds: value === 'selected' ? params.get('personIds') : null,
              personField: value === 'selected' ? (personField ?? 'assignee') : null,
            })
          }
        >
          <SelectTrigger className="w-36" aria-label="人员范围">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="assigned_to_me">指派给我</SelectItem>
            <SelectItem value="reported_by_me">我提交的</SelectItem>
            <SelectItem value="all">全部人员</SelectItem>
            <SelectItem value="selected">指定人员</SelectItem>
          </SelectContent>
        </Select>
        {personScope === 'selected' && (
          <DropdownMenu open={peopleOpen} onOpenChange={setPeopleOpen}>
            <DropdownMenuTrigger render={<Button type="button" variant="outline" />}>
              <Users data-icon="inline-start" />
              {personIds.length ? `已选 ${personIds.length} 人` : '选择人员'}
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-72">
              <DropdownMenuLabel>按负责人或报告人</DropdownMenuLabel>
              <Select
                value={personField ?? 'assignee'}
                onValueChange={(value) => update({ personField: value })}
              >
                <SelectTrigger className="mx-2 mb-2 w-[calc(100%-1rem)]" aria-label="人员字段">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="assignee">负责人</SelectItem>
                  <SelectItem value="reporter">报告人</SelectItem>
                </SelectContent>
              </Select>
              <DropdownMenuSeparator />
              {members.data?.items.map((member) => (
                <DropdownMenuCheckboxItem
                  key={member.userId}
                  checked={personIds.includes(member.userId)}
                  onCheckedChange={() => togglePerson(member.userId)}
                >
                  {member.displayName}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Select
          value={status || 'all'}
          onValueChange={(value) => update({ status: value === 'all' ? null : value })}
        >
          <SelectTrigger className="w-36" aria-label="缺陷状态">
            <SelectValue>{status ? statusLabels[status] : '全部状态'}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部状态</SelectItem>
            {Object.entries(statusLabels).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={resolution || 'all'}
          onValueChange={(value) => update({ resolution: value === 'all' ? null : value })}
        >
          <SelectTrigger className="w-36" aria-label="缺陷处理结论">
            <SelectValue>{resolution ? resolutionLabels[resolution] : '全部结论'}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部结论</SelectItem>
            {Object.entries(resolutionLabels).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={severity || 'all'}
          onValueChange={(value) => update({ severity: value === 'all' ? null : value })}
        >
          <SelectTrigger className="w-28" aria-label="缺陷严重程度">
            <SelectValue>{severity ? severityLabels[severity] : '全部严重度'}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部严重度</SelectItem>
            {Object.entries(severityLabels).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={priority || 'all'}
          onValueChange={(value) => update({ priority: value === 'all' ? null : value })}
        >
          <SelectTrigger className="w-24" aria-label="缺陷优先级">
            <SelectValue>{priority || '全部优先级'}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部优先级</SelectItem>
            {Object.entries(priorityLabels).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={requirementIds[0] ?? 'all'}
          onValueChange={(value) => update({ requirementIds: value === 'all' ? null : value })}
        >
          <SelectTrigger className="w-48" aria-label="按需求筛选">
            <SelectValue placeholder="全部需求" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部需求</SelectItem>
            {requirements.data?.items.map((requirement) => (
              <SelectItem key={requirement.id} value={requirement.id}>
                {requirement.code} · {requirement.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={iterationIds[0] ?? 'all'}
          onValueChange={(value) => update({ iterationIds: value === 'all' ? null : value })}
        >
          <SelectTrigger className="w-44" aria-label="按迭代筛选">
            <SelectValue placeholder="全部迭代" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部迭代</SelectItem>
            {iterations.data?.items.map((iteration) => (
              <SelectItem key={iteration.id} value={iteration.id}>
                {iteration.code} · {iteration.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            update({ keyword: keyword.trim() || null });
          }}
        >
          <Input
            value={keyword}
            onChange={(event) => update({ keyword: event.target.value || null })}
            placeholder="编码或标题"
            aria-label="搜索缺陷"
            className="w-48"
          />
          <Button type="submit" variant="outline" size="icon" aria-label="搜索">
            <Search />
          </Button>
        </form>
      </div>
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>共 {query.data?.pages[0]?.total ?? 0} 条</span>
        <Badge variant="outline">默认：指派给我</Badge>
      </div>
      {incompletePeopleSelection ? (
        <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          请选择至少一名人员后查看缺陷。
        </div>
      ) : query.isPending ? (
        <div role="status" className="flex flex-col gap-2">
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-14 w-full" />
          ))}
        </div>
      ) : query.isError ? (
        <ProjectError error={query.error} onRetry={() => void query.refetch()} />
      ) : rows.length ? (
        <div
          ref={scrollRef}
          onScroll={onScroll}
          className="max-h-[620px] overflow-y-auto rounded-xl ring-1 ring-border"
        >
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const defect = rows[virtualRow.index];
              if (!defect) return null;
              return (
                <Link
                  key={defect.id}
                  to={paths.defect(tenantId, projectId, defect.id)}
                  className="absolute inset-x-0 flex items-center gap-3 border-b px-4 py-3 text-sm hover:bg-accent/40"
                  style={{
                    height: virtualRow.size,
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                >
                  <span className="w-28 shrink-0 font-mono text-xs text-muted-foreground">
                    {defect.code}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">{defect.title}</span>
                  <StatusBadge status={defect.status} label={statusLabels[defect.status]} />
                  <Badge variant="outline">{severityLabels[defect.severity]}</Badge>
                  <span className="hidden w-32 truncate text-xs text-muted-foreground md:block">
                    {defect.assignee?.displayName ?? '未分配'}
                  </span>
                  <span className="hidden w-36 truncate text-xs text-muted-foreground lg:block">
                    {defect.requirement?.code ?? defect.requirementSnapshot?.code ?? '未关联需求'}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          当前筛选下没有缺陷。
        </div>
      )}
    </div>
  );
}
