import { canEditDefect } from './permissions';
import { priorityLabels } from '@/lib/work-item-definitions';
import { PriorityBadge } from '@/components/business/priority-badge';
import { Badge } from '@/components/ui/badge';
import { useCallback, useMemo, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { DataTable } from '@/components/common/data-table';
import type { ColumnDef } from '@tanstack/react-table';
import { TableCellEdit } from '@/components/common/table-cell-edit';
import { useProjectAccess } from '@/features/projects';
import { useQueryClient } from '@tanstack/react-query';
import { updateDefect } from './api';
import {
  defectPrioritySchema,
  defectSeveritySchema,
  defectSceneSchema,
  defectSceneLabels,
  type DefectSummary,
} from './schemas';
import { Search, Users } from 'lucide-react';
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
} from '@/components/common/option-dropdown';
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
  ready_for_retest: '已修复',
  closed: '已关闭',
  reopened: '已重开',
};
const severityLabels = { critical: '致命', high: '高', medium: '中', low: '低' } as const;

const resolutionLabels: Record<DefectResolution, string> = {
  fixed: '已修复',
  not_a_bug: '不是问题',
  duplicate: '重复缺陷',
  cannot_reproduce: '无法复现',
  wont_fix: '拒绝修复',
  design_change_required: '需求/设计调整',
};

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
  const sceneResult = defectSceneSchema.safeParse(params.get('scene'));
  const scene = sceneResult.success ? sceneResult.data : '';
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
      ...(scene ? { scene: [scene] } : {}),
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
      scene,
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
  const cache = useQueryClient();
  const { canWrite, canManage, userId, leaderId } = useProjectAccess(tenantId, projectId);
  const access = useMemo(
    () => ({ canWrite, canManage, userId, leaderId }),
    [canWrite, canManage, userId, leaderId],
  );
  const refresh = useCallback(
    () => cache.invalidateQueries({ queryKey: ['tenant', tenantId, 'project', projectId] }),
    [cache, tenantId, projectId],
  );
  const tableColumns = useMemo<ColumnDef<DefectSummary>[]>(
    () => [
      { id: 'code', header: '编码', accessorKey: 'code', size: 130, enableHiding: false },
      {
        id: 'title',
        header: '标题',
        size: 340,
        enableHiding: false,
        cell: ({ row }) => (
          <Button
            variant="link"
            className="min-w-0 truncate"
            onClick={() => void navigate(paths.defect(tenantId, projectId, row.original.id))}
          >
            {row.original.title}
          </Button>
        ),
      },
      {
        id: 'status',
        header: '状态',
        size: 130,
        cell: ({ row }) => (
          <StatusBadge status={row.original.status} label={statusLabels[row.original.status]} />
        ),
      },
      {
        id: 'scene',
        header: '场景',
        size: 110,
        cell: ({ row }) => (
          <TableCellEdit
            variant="compact"
            label={`修改缺陷 ${row.original.code} 的场景`}
            value={row.original.scene}
            display={defectSceneLabels[row.original.scene]}
            options={defectSceneSchema.options.map((value) => ({
              value,
              label: defectSceneLabels[value],
            }))}
            disabled={!canEditDefect(row.original, access)}
            onRefresh={refresh}
            onSave={async (value) => {
              await updateDefect(tenantId, projectId, row.original.id, {
                version: row.original.version,
                scene: defectSceneSchema.parse(value),
              });
              await refresh();
            }}
          />
        ),
      },
      {
        id: 'priority',
        header: '优先级',
        size: 148,
        cell: ({ row }) => (
          <TableCellEdit
            variant="compact"
            label={`修改缺陷 ${row.original.code} 的优先级`}
            value={row.original.priority}
            triggerContent={<PriorityBadge priority={row.original.priority} />}
            options={defectPrioritySchema.options.map((value) => ({ value, label: value }))}
            disabled={!canEditDefect(row.original, access)}
            onRefresh={refresh}
            onSave={async (value) => {
              await updateDefect(tenantId, projectId, row.original.id, {
                version: row.original.version,
                priority: defectPrioritySchema.parse(value),
              });
              await refresh();
            }}
          />
        ),
      },
      {
        id: 'severity',
        header: '严重程度',
        size: 140,
        cell: ({ row }) => (
          <TableCellEdit
            variant="compact"
            label={`修改缺陷 ${row.original.code} 的严重程度`}
            value={row.original.severity}
            display={severityLabels[row.original.severity]}
            options={defectSeveritySchema.options.map((value) => ({
              value,
              label: severityLabels[value],
            }))}
            disabled={!canEditDefect(row.original, access)}
            onRefresh={refresh}
            onSave={async (value) => {
              await updateDefect(tenantId, projectId, row.original.id, {
                version: row.original.version,
                severity: defectSeveritySchema.parse(value),
              });
              await refresh();
            }}
          />
        ),
      },
      {
        id: 'assignee',
        header: '负责人',
        size: 140,
        cell: ({ row }) => row.original.assignee?.displayName ?? '未分配',
      },
      {
        id: 'requirement',
        header: '关联需求',
        size: 170,
        cell: ({ row }) =>
          row.original.requirement?.code ?? row.original.requirementSnapshot?.code ?? '未关联需求',
      },
    ],
    [access, tenantId, projectId, navigate, refresh],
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
  const exportFilters = defectFilterQuery(filters);
  return (
    <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col gap-4">
      <div className="flex shrink-0 flex-wrap items-center gap-3">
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
            <DropdownMenuTrigger render={<Button type="button" variant="secondary" />}>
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
          value={scene || 'all'}
          onValueChange={(value) => update({ scene: value === 'all' ? null : value })}
        >
          <SelectTrigger className="w-32" aria-label="缺陷场景">
            <SelectValue>{scene ? defectSceneLabels[scene] : '全部场景'}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部场景</SelectItem>
            {defectSceneSchema.options.map((value) => (
              <SelectItem key={value} value={value}>
                {defectSceneLabels[value]}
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
          <SelectTrigger className="w-32" aria-label="缺陷优先级">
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
          <Button type="submit" size="sm" aria-label="搜索">
            <Search />
            查询
          </Button>
        </form>
      </div>
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          缺陷列表{' '}
          <Badge variant="secondary" className="font-bold text-foreground">
            {query.data?.pages[0]?.total ?? 0}
          </Badge>
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <ExportExcelButton
            tenantId={tenantId}
            projectId={projectId}
            kind="defects"
            filters={exportFilters}
            label="Excel"
            disabled={incompletePeopleSelection}
          />
          <CreateDefectDialog
            key={`${tenantId}:${projectId}`}
            tenantId={tenantId}
            projectId={projectId}
            onCreated={(defect) => void navigate(paths.defect(tenantId, projectId, defect.id))}
          />
        </div>
      </header>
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
        <DataTable
          label="缺陷表格"
          showHeading={false}
          fitContent
          columns={tableColumns}
          data={rows}
          getRowId={(row) => row.id}
          resetKey={`${tenantId}:${projectId}:${JSON.stringify(filters)}`}
          storageKey="krflow:defects:columns"
          growColumnId="title"
          bordered
          stickyLastColumn
          totalCount={query.data?.pages[0]?.total ?? rows.length}
          hasMore={query.hasNextPage}
          isLoadingMore={query.isFetchingNextPage}
          loadMoreError={query.isFetchNextPageError}
          onLoadMore={() => void query.fetchNextPage()}
        />
      ) : (
        <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          当前筛选下没有缺陷。
        </div>
      )}
    </div>
  );
}
