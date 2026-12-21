import { z } from 'zod';
import { listReadFeedback } from '@/lib/api/list-read-feedback';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { TruncatedText } from '@/components/common/truncated-text';
import { canEditDefect } from './permissions';
import { priorityLabels } from '@/lib/work-item-definitions';
import { useCallback, useMemo, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router';
import { DataTable } from '@/components/common/data-table';
import { FilterTrigger } from '@/components/common/filter-trigger';
import type { ColumnDef } from '@tanstack/react-table';
import { useProjectAccess } from '@/features/projects';
import { useQueryClient } from '@tanstack/react-query';
import {
  defectCategoryFilterSchema,
  defectPrioritySchema,
  defectResolutionSchema,
  defectSeveritySchema,
  defectStatusSchema,
  defectCategoryLabels,
  defectCategorySchema,
  defectSceneSchema,
  defectSceneLabels,
  unclassifiedDefectLabel,
  type DefectSummary,
} from './schemas';
import { ArrowUpRight, Bug, ChevronDown, RotateCcw } from 'lucide-react';
import { DefectInlineField } from './defect-inline-field';
import { statusLabels, severityLabels, resolutionLabels } from './defect-definitions';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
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
import { ProjectEmpty, ProjectError } from '@/features/projects/project-feedback';
import { projectCandidatesQuery } from '@/features/projects';
import { RequirementSearchSelect, requirementDetailQuery } from '@/features/requirements';
import { ExportExcelButton } from '@/features/exports/export-excel-button';
import { useQuerySubmit, useUrlDraft } from '@/hooks/use-url-draft';
import { QuerySubmitButton } from '@/components/common/query-submit-button';
import { defectFilterQuery } from './api';
import { CreateDefectDialog } from './create-defect-dialog';
import { defectListQuery, recheckDefectRecord, syncDefectRecord } from './queries';
import type { DefectFilters } from './api';
import type { DefectDetail } from './schemas';

const personScopeSchema = z.enum(['assigned_to_me', 'reported_by_me', 'all', 'selected']);
const defaultPersonScope = 'all';
const personFieldSchema = z.enum(['assignee', 'reporter']);
const idSchema = z.uuid();
function parseIds(value: string | null): string[] {
  return Array.from(
    new Set(
      value
        ?.split(',')
        .map((item) => item.trim())
        .filter((item) => idSchema.safeParse(item).success),
    ),
  );
}

export function DefectListPage() {
  const { tenantId = '', projectId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const personScope =
    personScopeSchema.safeParse(params.get('personScope')).data ?? defaultPersonScope;
  const personField = personFieldSchema.safeParse(params.get('personField')).data;
  const peopleParam = params.get('personIds');
  const personIds = useMemo(() => parseIds(peopleParam), [peopleParam]);
  const status = defectStatusSchema.safeParse(params.get('status')).data;
  const resolution = defectResolutionSchema.safeParse(params.get('resolution')).data;
  const severity = defectSeveritySchema.safeParse(params.get('severity')).data;
  const scene = defectSceneSchema.safeParse(params.get('scene')).data;
  const category = defectCategoryFilterSchema.safeParse(params.get('category')).data;
  const priority = defectPrioritySchema.safeParse(params.get('priority')).data;
  const requirementsParam = params.get('requirementIds');
  const requirementIds = useMemo(() => parseIds(requirementsParam), [requirementsParam]);
  const keyword = params.get('keyword') ?? '';
  const [keywordDraft, setKeywordDraft] = useUrlDraft(keyword);
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const moreFiltersCount = [scene, resolution, severity, priority].filter(Boolean).length;
  const update = useCallback(
    (next: Record<string, string | null>): void => {
      setParams((previous) => {
        const values = new URLSearchParams(previous);
        for (const [key, value] of Object.entries(next)) {
          if (value) values.set(key, value);
          else values.delete(key);
        }
        return values;
      });
    },
    [setParams],
  );
  const filters: DefectFilters = useMemo(
    () => ({
      personScope,
      ...(personScope === 'selected' ? { personField: personField ?? 'assignee', personIds } : {}),
      ...(status ? { status: [status] } : {}),
      ...(resolution ? { resolution: [resolution] } : {}),
      ...(severity ? { severity: [severity] } : {}),
      ...(scene ? { scene: [scene] } : {}),
      ...(category ? { category } : {}),
      ...(priority ? { priority: [priority] } : {}),
      ...(requirementIds.length ? { requirementIds } : {}),
      ...(keyword.trim() ? { keyword: keyword.trim() } : {}),
    }),
    [
      category,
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
  const searchSubmit = useQuerySubmit();
  const members = useQuery(projectCandidatesQuery(tenantId, projectId, '', peopleOpen));
  const selectedRequirement = useQuery({
    ...requirementDetailQuery(tenantId, projectId, requirementIds[0] ?? ''),
    enabled: Boolean(requirementIds[0]),
  });
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
  const { pageError, refreshError, nextPageError } = listReadFeedback(query);
  const cache = useQueryClient();
  const { canWrite, canManage, userId, leaderId } = useProjectAccess(tenantId, projectId);
  const access = useMemo(
    () => ({ canWrite, canManage, userId, leaderId }),
    [canWrite, canManage, userId, leaderId],
  );
  const refresh = useCallback(
    (defectId: string) => recheckDefectRecord(cache, tenantId, projectId, defectId),
    [cache, tenantId, projectId],
  );
  const applySavedDefect = useCallback(
    (saved: DefectDetail) => syncDefectRecord(cache, tenantId, projectId, saved),
    [cache, tenantId, projectId],
  );
  const tableColumns = useMemo<ColumnDef<DefectSummary>[]>(
    () => [
      {
        id: 'code',
        header: '编码',
        accessorKey: 'code',
        meta: { copy: true },
        size: 128,
        minSize: 112,
        enableHiding: false,
        cell: ({ row }) => (
          <TruncatedText
            text={row.original.code}
            className="font-mono text-[11px] text-muted-foreground"
          />
        ),
      },
      {
        id: 'title',
        header: '缺陷',
        size: 360,
        minSize: 260,
        enableHiding: false,
        cell: ({ row }) => (
          <TruncatedText
            text={row.original.title}
            render={
              <button
                type="button"

                aria-label={`打开缺陷 ${row.original.title}`}
                className="flex h-full min-w-0 flex-1 items-center gap-3 rounded-sm text-left outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                onClick={() => update({ defectId: row.original.id })}
              />
            }
          >
            <span data-overflow-text className="min-w-0 flex-1 truncate font-medium">
              {row.original.title}
            </span>
            <ArrowUpRight
              className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
              aria-hidden="true"
            />
          </TruncatedText>
        ),
      },
      {
        id: 'status',
        header: '状态',
        size: 128,
        minSize: 112,
        cell: ({ row }) => (
          <DefectInlineField
            tenantId={tenantId}
            projectId={projectId}
            defect={row.original}
            field="status"
            disabled={!canEditDefect(row.original, access)}
            onRefresh={refresh}
            onSaved={applySavedDefect}
          />
        ),
      },
      {
        id: 'assignee',
        header: '处理人',
        size: 140,
        cell: ({ row }) => (
          <TruncatedText
            text={row.original.assignee?.displayName ?? '未分配'}
            className="text-xs text-muted-foreground"
          />
        ),
      },
      {
        id: 'scene',
        header: '场景',
        size: 112,
        minSize: 112,
        cell: ({ row }) => (
          <DefectInlineField
            tenantId={tenantId}
            projectId={projectId}
            defect={row.original}
            field="scene"
            disabled={row.original.status === 'closed' || !canEditDefect(row.original, access)}
            onRefresh={refresh}
            onSaved={applySavedDefect}
          />
        ),
      },
      {
        id: 'category',
        header: '类型',
        size: 112,
        minSize: 96,
        cell: ({ row }) =>
          row.original.category
            ? defectCategoryLabels[row.original.category]
            : unclassifiedDefectLabel,
      },
      {
        id: 'priority',
        header: '优先级',
        size: 120,
        minSize: 112,
        cell: ({ row }) => (
          <DefectInlineField
            tenantId={tenantId}
            projectId={projectId}
            defect={row.original}
            field="priority"
            disabled={row.original.status === 'closed' || !canEditDefect(row.original, access)}
            onRefresh={refresh}
            onSaved={applySavedDefect}
          />
        ),
      },
      {
        id: 'severity',
        header: '严重程度',
        size: 128,
        minSize: 112,
        cell: ({ row }) => (
          <DefectInlineField
            tenantId={tenantId}
            projectId={projectId}
            defect={row.original}
            field="severity"
            disabled={row.original.status === 'closed' || !canEditDefect(row.original, access)}
            onRefresh={refresh}
            onSaved={applySavedDefect}
          />
        ),
      },
      {
        id: 'requirement',
        header: '关联需求',
        size: 170,
        cell: ({ row }) => (
          <span className="truncate text-xs text-muted-foreground">
            {row.original.requirement?.code ??
              row.original.requirementSnapshot?.code ??
              '未关联需求'}
          </span>
        ),
      },
    ],
    [access, applySavedDefect, tenantId, projectId, refresh, update],
  );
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
      <Collapsible
        role="group"
        aria-label="缺陷筛选"
        className="flex shrink-0 flex-col gap-3"
        open={moreFiltersOpen}
        onOpenChange={setMoreFiltersOpen}
      >
        <div className="flex flex-wrap items-center gap-3">
          <RequirementSearchSelect
            tenantId={tenantId}
            projectId={projectId}
            mode="filter"
            includeUnlinked={false}
            showOptionDetails
            value={requirementIds[0] ?? ''}
            selectedLabel={selectedRequirement.data?.title}
            onChange={(value) => update({ requirementIds: value })}
          />
          <Select
            value={personScope}
            onValueChange={(value) =>
              update({
                personScope: value === defaultPersonScope ? null : value,
                personIds: value === 'selected' ? params.get('personIds') : null,
                personField: value === 'selected' ? (personField ?? 'assignee') : null,
              })
            }
          >
            <SelectTrigger aria-label="人员范围">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="assigned_to_me" closeOnClick>
                指派给我
              </SelectItem>
              <SelectItem value="reported_by_me" closeOnClick>
                我提交的
              </SelectItem>
              <SelectItem value="all" closeOnClick>
                全部人员
              </SelectItem>
              <SelectItem value="selected" closeOnClick>
                指定人员
              </SelectItem>
            </SelectContent>
          </Select>
          {personScope === 'selected' && (
            <DropdownMenu open={peopleOpen} onOpenChange={setPeopleOpen}>
              <DropdownMenuTrigger render={<FilterTrigger />}>
                <span className="truncate">
                  {personIds.length ? `已选 ${personIds.length} 人` : '选择人员'}
                </span>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-72">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>按负责人或报告人</DropdownMenuLabel>
                  <Select
                    value={personField ?? 'assignee'}
                    onValueChange={(value) => update({ personField: value })}
                  >
                    <SelectTrigger className="mx-2 mb-2 w-[calc(100%-1rem)]" aria-label="人员字段">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="assignee" closeOnClick>
                        负责人
                      </SelectItem>
                      <SelectItem value="reporter" closeOnClick>
                        报告人
                      </SelectItem>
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
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Select
            value={status || 'all'}
            onValueChange={(value) => update({ status: value === 'all' ? null : value })}
          >
            <SelectTrigger aria-label="缺陷状态">
              <SelectValue>{status ? statusLabels[status] : '全部状态'}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" closeOnClick>
                全部状态
              </SelectItem>
              {Object.entries(statusLabels).map(([value, label]) => (
                <SelectItem key={value} value={value} closeOnClick>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={category ?? 'all'}
            onValueChange={(value) => update({ category: value === 'all' ? null : value })}
          >
            <SelectTrigger aria-label="缺陷类型">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" closeOnClick>
                全部类型
              </SelectItem>
              <SelectItem value="UNCLASSIFIED" closeOnClick>
                {unclassifiedDefectLabel}
              </SelectItem>
              {defectCategorySchema.options.map((value) => (
                <SelectItem key={value} value={value} closeOnClick>
                  {defectCategoryLabels[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <form
            className="flex min-w-0 max-w-full items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (incompletePeopleSelection) return;
              const next = keywordDraft.trim();
              const options = defectListQuery(tenantId, projectId, {
                ...filters,
                keyword: next || undefined,
              });
              searchSubmit.submit(
                (client) => client.fetchInfiniteQuery({ ...options, staleTime: 0 }),
                next !== keyword ? () => update({ keyword: next || null }) : undefined,
              );
            }}
          >
            <Input
              value={keywordDraft}
              onChange={(event) => setKeywordDraft(event.target.value)}
              placeholder="编码或标题"
              aria-label="搜索缺陷"
              className="w-auto min-w-[min(12ch,50%)] field-sizing-content text-xs"
            />
            <QuerySubmitButton pending={searchSubmit.pending} />
          </form>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => {
              setKeywordDraft('');
              update({
                personScope: null,
                personField: null,
                personIds: null,
                status: null,
                scene: null,
                category: null,
                resolution: null,
                severity: null,
                priority: null,
                requirementIds: null,
                keyword: null,
              });
            }}
          >
            <RotateCcw data-icon="inline-start" />
            重置
          </Button>
          <CollapsibleTrigger render={<Button size="sm" variant="secondary" />}>
            {moreFiltersOpen ? '收起' : '展开'}
            {!moreFiltersOpen && moreFiltersCount > 0 && (
              <span className="rounded-full bg-background px-1.5 text-[10px] leading-4 tabular-nums">
                {moreFiltersCount}
              </span>
            )}
            <ChevronDown
              data-icon="inline-end"
              className={moreFiltersOpen ? 'rotate-180' : undefined}
            />
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
          <div className="flex flex-wrap items-center gap-3">
            <Select
              value={scene || 'all'}
              onValueChange={(value) => update({ scene: value === 'all' ? null : value })}
            >
              <SelectTrigger aria-label="缺陷场景">
                <SelectValue>{scene ? defectSceneLabels[scene] : '全部场景'}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" closeOnClick>
                  全部场景
                </SelectItem>
                {defectSceneSchema.options.map((value) => (
                  <SelectItem key={value} value={value} closeOnClick>
                    {defectSceneLabels[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={resolution || 'all'}
              onValueChange={(value) => update({ resolution: value === 'all' ? null : value })}
            >
              <SelectTrigger aria-label="缺陷处理结论">
                <SelectValue>{resolution ? resolutionLabels[resolution] : '全部结论'}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" closeOnClick>
                  全部结论
                </SelectItem>
                {Object.entries(resolutionLabels).map(([value, label]) => (
                  <SelectItem key={value} value={value} closeOnClick>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={severity || 'all'}
              onValueChange={(value) => update({ severity: value === 'all' ? null : value })}
            >
              <SelectTrigger aria-label="缺陷严重程度">
                <SelectValue>{severity ? severityLabels[severity] : '全部严重度'}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" closeOnClick>
                  全部严重度
                </SelectItem>
                {Object.entries(severityLabels).map(([value, label]) => (
                  <SelectItem key={value} value={value} closeOnClick>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={priority || 'all'}
              onValueChange={(value) => update({ priority: value === 'all' ? null : value })}
            >
              <SelectTrigger aria-label="缺陷优先级">
                <SelectValue>{priority || '全部优先级'}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" closeOnClick>
                  全部优先级
                </SelectItem>
                {Object.entries(priorityLabels).map(([value, label]) => (
                  <SelectItem key={value} value={value} closeOnClick>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CollapsibleContent>
      </Collapsible>
      <header className="flex min-h-8 shrink-0 flex-wrap items-center justify-between gap-4">
        <h2 className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
          <Bug className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="shrink-0">缺陷列表</span>
          <span className="truncate text-xs font-normal text-muted-foreground">
            ·跟踪缺陷处理与复测结果
          </span>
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
          />
        </div>
      </header>
      <FeedbackDialog
        title="缺陷刷新失败"
        message={refreshError ? '已保留当前缺陷。' : null}
        eventKey={refreshError}
      />
      {incompletePeopleSelection ? (
        <ProjectEmpty title="尚未选择人员" description="请选择至少一名人员后查看缺陷。" />
      ) : pageError ? (
        <ProjectError
          error={pageError}
          pending={query.isFetching}
          onRetry={() => void query.refetch()}
        />
      ) : query.isPending || rows.length > 0 ? (
        <DataTable
          label="缺陷表格"
          showHeading={false}
          fitContent
          columns={tableColumns}
          data={rows}
          isLoading={query.isPending}
          isRefreshing={query.isRefetching}
          getRowId={(row) => row.id}
          resetKey={`${tenantId}:${projectId}:${JSON.stringify(filters)}`}
          storageKey="krflow:defects:columns"
          growColumnId="title"
          bordered
          stickyLastColumn
          totalCount={query.data?.pages[0]?.total ?? rows.length}
          hasMore={query.hasNextPage}
          isLoadingMore={query.isFetchingNextPage}
          loadMoreError={nextPageError}
          onLoadMore={() => void query.fetchNextPage()}
        />
      ) : (
        <ProjectEmpty title="当前筛选下没有缺陷" description="可调整筛选条件后重试。" />
      )}
    </div>
  );
}
