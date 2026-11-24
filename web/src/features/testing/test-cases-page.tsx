import { TruncatedText } from '@/components/common/truncated-text';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { listReadFeedback } from '@/lib/api/list-read-feedback';
import { ProjectError } from '@/features/projects/project-feedback';
import { isPriority, priorityValues } from '@/lib/work-item-definitions';
import { useMemo, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { ChevronDown, Plus, RefreshCw, RotateCcw, TestTube2, Upload } from 'lucide-react';
import { DataTable, DataTableValue } from '@/components/common/data-table';
import type { SearchSelectOption } from '@/components/common/remote-search-select';
import { CopyCodeButton } from '@/components/business/copy-code-button';
import { PriorityBadge } from '@/components/business/priority-badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { RequirementSearchSelect, requirementDetailQuery } from '@/features/requirements';
import { useQuerySubmit, useUrlDraft } from '@/hooks/use-url-draft';
import { QuerySubmitButton } from '@/components/common/query-submit-button';
import { withoutDefectDialog } from '@/lib/defect-navigation';
import { testCaseListInfiniteQuery, testCaseQuery } from './queries';
import {
  testCaseExecutionStatusSchema,
  testCaseSmokeStatusSchema,
  type TestCase,
  type TestCaseSummary,
} from './schemas';
import { executionStatusLabels, smokeStatusLabels, TestCaseSmokeBadge } from './test-case-status';
import { RequirementChangeNotice } from './requirement-change-notice';
import { CopyForAiButton } from '@/components/business/copy-for-ai-button';
import { TestCaseEditorDialog } from './test-case-editor-dialog';
import { TestCaseDetailSheet } from './test-case-detail-sheet';
import type { TestCaseListQuery } from './schemas';
import { TestCaseModuleSelect } from './test-case-module-select';
import { TestCaseAssigneeSelect } from './test-case-assignee-select';
import { TestCaseExportMenu } from './test-case-export-menu';
import { TestCaseImportDialog } from './test-case-import-dialog';
import {
  TestCaseExecutionStatusField,
  TestCaseModuleField,
  TestCasePriorityField,
  TestCaseStateField,
} from './test-case-inline-fields';
import { useTestCaseInlineEdit } from './use-test-case-inline-edit';
import { CreateDefectDialog } from '@/features/defects';
import { useProjectAccess } from '@/features/projects';

const methodLabels = { manual: '人工', api: '接口', browser: '浏览器', script: '脚本' };
const filterWidth = 'w-32 max-w-full';
const searchFilterWidths = {
  className: `${filterWidth} min-w-0`,
  popupClassName: 'min-w-[206px]',
};
export function TestCasesPage() {
  const { tenantId = '', projectId = '' } = useParams();
  return (
    <ScopedTestCasesPage
      key={`${tenantId}:${projectId}`}
      tenantId={tenantId}
      projectId={projectId}
    />
  );
}
function ScopedTestCasesPage({ tenantId, projectId }: { tenantId: string; projectId: string }) {
  const [params, setParams] = useSearchParams();
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const [selectedModule, setSelectedModule] = useState<SearchSelectOption | null>(null);
  const [selectedAssignee, setSelectedAssignee] = useState<SearchSelectOption | null>(null);
  const [editingCase, setEditingCase] = useState<TestCase>();
  const [editorOpen, setEditorOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [defectTarget, setDefectTarget] = useState<TestCaseSummary | TestCase | null>(null);
  const summarySelected = Boolean(defectTarget && !('steps' in defectTarget));
  const defectCaseQuery = useQuery({
    ...testCaseQuery(tenantId, projectId, defectTarget?.id ?? ''),
    enabled: summarySelected,
  });
  const defectCase = defectTarget && 'steps' in defectTarget ? defectTarget : defectCaseQuery.data;
  const { canWrite } = useProjectAccess(tenantId, projectId);
  const inlineEdit = useTestCaseInlineEdit({ tenantId, projectId, canWrite });
  const [dismissedFailure, setDismissedFailure] = useState(inlineEdit.failure);
  const failure = inlineEdit.failure;
  const failureDismissed = failure !== null && failure === dismissedFailure;
  const requirementId = params.get('requirementId') || undefined;
  const caseId = params.get('caseId');
  const businessModuleId = params.get('businessModuleId') || undefined;
  const assigneeId = params.get('assigneeId') || undefined;
  const state =
    params.get('state') === 'retired'
      ? 'retired'
      : params.get('state') === 'all'
        ? undefined
        : 'active';
  const status = testCaseExecutionStatusSchema.safeParse(params.get('executionStatus'));
  const smokeStatus = testCaseSmokeStatusSchema.safeParse(params.get('smokeStatus'));
  const method = params.get('method');
  const priority = params.get('priority');
  const code = params.get('code') ?? '';
  const [codeDraft, setCodeDraft] = useUrlDraft(code);
  function update(key: string, value: string | null) {
    setParams((old) => {
      const next = new URLSearchParams(old);
      if (value && value !== 'all') next.set(key, value);
      else next.delete(key);
      return next;
    });
  }
  const filters: Omit<TestCaseListQuery, 'limit' | 'cursor'> = {
    ...(businessModuleId ? { businessModuleId } : {}),
    ...(assigneeId ? { assigneeId } : {}),
    ...(requirementId ? { requirementId } : {}),
    ...(state ? { state } : {}),
    ...(status.success ? { executionStatus: status.data } : {}),
    ...(smokeStatus.success ? { smokeStatus: smokeStatus.data } : {}),
    ...(method === 'manual' || method === 'api' || method === 'browser' || method === 'script'
      ? { method }
      : {}),
    ...(isPriority(priority) ? { priority } : {}),
    ...(code.trim() ? { code: code.trim() } : {}),
  };
  const moreFiltersCount = [
    state !== 'active',
    filters.priority,
    filters.method,
    filters.assigneeId,
  ].filter(Boolean).length;
  const query = useInfiniteQuery(
    testCaseListInfiniteQuery(tenantId, projectId, { ...filters, limit: 50 }),
  );
  const searchSubmit = useQuerySubmit(
    code,
    codeDraft,
    query.isFetching && !query.isFetchingNextPage,
  );
  const { accessLost, pageError, refreshError, nextPageError } = listReadFeedback(query);
  const cases = useMemo(
    () => query.data?.pages.flatMap((page) => page.items) ?? [],
    [query.data?.pages],
  );
  const requirement = useQuery({
    ...requirementDetailQuery(tenantId, projectId, requirementId ?? ''),
    enabled: Boolean(requirementId),
  });
  const columns: ColumnDef<TestCaseSummary>[] = [
    {
      id: 'code',
      header: '编码',
      size: 140,
      enableHiding: false,
      cell: DataTableValue,
      accessorFn: (row) => (
        <span className="flex min-w-0 flex-1 items-center gap-1">
          <TruncatedText
            text={row.code}
            className="flex-1 font-mono text-[11px] font-semibold text-muted-foreground"
          />
          <CopyCodeButton code={row.code} />
        </span>
      ),
    },
    {
      id: 'title',
      header: '用例名称',
      size: 280,
      enableHiding: false,
      cell: DataTableValue,
      accessorFn: (row) => (
        <TruncatedText
          text={row.title}
          render={
            <Button
              variant="link"
              className="h-auto min-w-0 max-w-full justify-start truncate p-0 text-foreground"
              onClick={() => update('caseId', row.id)}
            />
          }
        >
          <span data-overflow-text className="min-w-0 truncate">
            {row.title}
          </span>
        </TruncatedText>
      ),
    },
    {
      id: 'businessModule',
      header: '业务模块',
      size: 220,
      cell: DataTableValue,
      accessorFn: (row) => (
        <TestCaseModuleField
          row={row}
          edit={inlineEdit}
          tenantId={tenantId}
          projectId={projectId}
        />
      ),
    },
    {
      id: 'executionStatus',
      header: '测试状态',
      size: 130,
      cell: DataTableValue,
      accessorFn: (row) => (
        <TestCaseExecutionStatusField
          row={row}
          edit={inlineEdit}
          tenantId={tenantId}
          projectId={projectId}
          onFailed={(updated) => setDefectTarget((current) => current ?? updated)}
        />
      ),
    },
    {
      id: 'smokeStatus',
      header: '冒烟状态',
      size: 120,
      cell: DataTableValue,
      accessorFn: (row) => <TestCaseSmokeBadge status={row.smokeStatus} />,
    },
    {
      id: 'priority',
      header: '优先级',
      size: 110,
      cell: DataTableValue,
      accessorFn: (row) => (
        <TestCasePriorityField
          row={row}
          edit={inlineEdit}
          tenantId={tenantId}
          projectId={projectId}
        />
      ),
    },
    { id: 'method', header: '测试方式', size: 110, accessorFn: (row) => methodLabels[row.method] },
    {
      id: 'state',
      header: '用例状态',
      size: 100,
      cell: DataTableValue,
      accessorFn: (row) => (
        <TestCaseStateField row={row} edit={inlineEdit} tenantId={tenantId} projectId={projectId} />
      ),
    },
    {
      id: 'assignee',
      header: '责任人',
      size: 120,
      accessorFn: (row) => row.assignee?.displayName ?? '未指定',
    },
    {
      id: 'actions',
      header: '操作',
      size: 110,
      enableSorting: false,
      cell: DataTableValue,
      accessorFn: (row) =>
        canWrite ? (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-primary"
            disabled={summarySelected && defectTarget?.id === row.id && defectCaseQuery.isFetching}
            onClick={() => setDefectTarget(row)}
          >
            添加缺陷
          </Button>
        ) : null,
    },
  ];
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4">
      <Collapsible
        role="group"
        aria-label="用例筛选"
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
            className={searchFilterWidths.className}
            value={requirementId ?? ''}
            selectedLabel={requirement.data?.title}
            onChange={(next) => {
              if ((next ?? '') === (requirementId ?? '')) return;
              setSelectedModule(null);
              setParams((old) => {
                const updated = new URLSearchParams(old);
                if (next) updated.set('requirementId', next);
                else updated.delete('requirementId');
                updated.delete('businessModuleId');
                return updated;
              });
            }}
          />
          <TestCaseModuleSelect
            {...searchFilterWidths}
            tenantId={tenantId}
            projectId={projectId}
            requirementId={requirementId}
            filter
            value={
              businessModuleId
                ? selectedModule?.value === businessModuleId
                  ? selectedModule
                  : {
                      value: businessModuleId,
                      label:
                        cases.find((row) => row.businessModule?.id === businessModuleId)
                          ?.businessModule?.name ?? '所选业务模块',
                    }
                : null
            }
            onChange={(option) => {
              setSelectedModule(option);
              update('businessModuleId', option?.value ?? null);
            }}
          />
          <Select
            value={status.success ? status.data : 'all'}
            onValueChange={(value) => update('executionStatus', value)}
          >
            <SelectTrigger className={filterWidth} aria-label="测试状态">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              <SelectItem value="all" closeOnClick>
                全部测试状态
              </SelectItem>
              {Object.entries(executionStatusLabels).map(([value, label]) => (
                <SelectItem key={value} value={value} closeOnClick>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={smokeStatus.success ? smokeStatus.data : 'all'}
            onValueChange={(value) => update('smokeStatus', value)}
          >
            <SelectTrigger className={filterWidth} aria-label="冒烟状态">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              <SelectItem value="all" closeOnClick>
                全部冒烟状态
              </SelectItem>
              {Object.entries(smokeStatusLabels).map(([value, label]) => (
                <SelectItem key={value} value={value} closeOnClick>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              searchSubmit.submit(() => update('code', codeDraft.trim() || null));
            }}
          >
            <Input
              value={codeDraft}
              onChange={(event) => setCodeDraft(event.target.value)}
              placeholder="按编码，如 C-0001"
              aria-label="按用例编号筛选"
              className="h-7 w-36 border-transparent bg-secondary text-xs"
            />
            <QuerySubmitButton pending={searchSubmit.pending} />
          </form>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => {
              setSelectedModule(null);
              setSelectedAssignee(null);
              setCodeDraft('');
              setParams((old) => {
                const next = new URLSearchParams(old);
                for (const key of [
                  'executionStatus',
                  'smokeStatus',
                  'state',
                  'priority',
                  'method',
                  'requirementId',
                  'businessModuleId',
                  'assigneeId',
                  'code',
                ])
                  next.delete(key);
                return next;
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
              value={state ?? 'all'}
              onValueChange={(value) => {
                if (value)
                  setParams((old) => {
                    const next = new URLSearchParams(old);
                    next.set('state', value);
                    return next;
                  });
              }}
            >
              <SelectTrigger className={filterWidth} aria-label="用例状态">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="start">
                <SelectItem value="active" closeOnClick>
                  有效用例
                </SelectItem>
                <SelectItem value="retired" closeOnClick>
                  已停用
                </SelectItem>
                <SelectItem value="all" closeOnClick>
                  全部用例
                </SelectItem>
              </SelectContent>
            </Select>
            <Select value={priority ?? 'all'} onValueChange={(value) => update('priority', value)}>
              <SelectTrigger className={filterWidth} aria-label="优先级">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="start">
                <SelectItem value="all" closeOnClick>
                  全部优先级
                </SelectItem>
                {priorityValues.map((value) => (
                  <SelectItem key={value} value={value} closeOnClick>
                    <PriorityBadge priority={value} />
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={method ?? 'all'} onValueChange={(value) => update('method', value)}>
              <SelectTrigger className={filterWidth} aria-label="测试方式">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="start">
                <SelectItem value="all" closeOnClick>
                  全部方式
                </SelectItem>
                {Object.entries(methodLabels).map(([value, label]) => (
                  <SelectItem key={value} value={value} closeOnClick>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <TestCaseAssigneeSelect
              {...searchFilterWidths}
              tenantId={tenantId}
              projectId={projectId}
              filter
              value={
                assigneeId
                  ? selectedAssignee?.value === assigneeId
                    ? selectedAssignee
                    : {
                        value: assigneeId,
                        label:
                          cases.find((row) => row.assignee?.id === assigneeId)?.assignee
                            ?.displayName ?? '所选责任人',
                      }
                  : null
              }
              onChange={(option) => {
                setSelectedAssignee(option);
                update('assigneeId', option?.value ?? null);
              }}
            />
          </div>
        </CollapsibleContent>
      </Collapsible>
      <header className="flex min-h-8 shrink-0 flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <TestTube2 className="size-4 text-muted-foreground" />
          测试用例
          <span className="font-normal tabular-nums text-muted-foreground">
            {pageError ? '—' : (query.data?.pages[0]?.total ?? 0)}
          </span>
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <TestCaseExportMenu
            tenantId={tenantId}
            projectId={projectId}
            disabled={!requirementId || requirement.isError}
            filters={{ ...filters, requirementId: requirementId ?? '' }}
          />
          <Tooltip disabled={Boolean(requirementId)}>
            <TooltipTrigger
              render={<span className="inline-flex" tabIndex={requirementId ? undefined : 0} />}
            >
              <Button
                size="sm"
                variant="secondary"
                disabled={!requirementId || requirement.isError}
                onClick={() => setImportOpen(true)}
              >
                <Upload data-icon="inline-start" />
                导入
              </Button>
            </TooltipTrigger>
            <TooltipContent>请先选择需求再导入</TooltipContent>
          </Tooltip>
          <Button
            size="sm"
            variant="outline"
            busy={query.isRefetching && !query.isFetchingNextPage}
            busyLabel="刷新中…"
            onClick={() => {
              void query.refetch();
            }}
          >
            <RefreshCw data-icon="inline-start" />
            刷新
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setEditingCase(undefined);
              setEditorOpen(true);
            }}
          >
            <Plus data-icon="inline-start" />
            新建用例
          </Button>
          {requirementId && requirement.data && (
            <CopyForAiButton
              reference={{ tenantId, projectId, type: 'requirement', id: requirementId }}
              successFeedback="button"
              intent="generate_cases"
              label="复制用例生成"
            />
          )}
        </div>
      </header>
      {requirementId && requirement.data && (
        <RequirementChangeNotice
          tenantId={tenantId}
          projectId={projectId}
          requirementId={requirementId}
        />
      )}
      <FeedbackDialog
        type={failure?.unknown ? 'warning' : 'error'}
        title={failure?.unknown ? '结果尚未确定' : '操作未完成'}
        eventKey={failure}
        message={failure && !failureDismissed ? failure.message : null}
        onClose={() => setDismissedFailure(failure)}
        actions={
          failure?.needsRefresh && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void inlineEdit.refresh(failure.caseId)}
            >
              回查该用例
            </Button>
          )
        }
      />
      <FeedbackDialog
        message={
          summarySelected && defectCaseQuery.isError ? '用例详情加载失败，请重新添加缺陷。' : null
        }
        eventKey={defectCaseQuery.errorUpdatedAt}
      />
      {failureDismissed && failure.needsRefresh && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => void inlineEdit.refresh(failure.caseId)}
        >
          回查该用例
        </Button>
      )}
      <FeedbackDialog
        title="用例刷新失败"
        message={refreshError ? '已保留当前用例。' : null}
        eventKey={refreshError}
      />
      {pageError ? (
        <ProjectError
          error={pageError}
          title="用例加载失败"
          pending={query.isFetching}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <DataTable
          label="测试用例"
          showHeading={false}
          columns={columns}
          data={cases}
          isLoading={query.isPending}
          isRefreshing={query.isRefetching && !query.isFetchingNextPage}
          getRowId={(row) => row.id}
          resetKey={`${tenantId}:${projectId}:${withoutDefectDialog(`?${params}`)}`}
          storageKey="aiflow:test-cases:v2"
          growColumnId="assignee"
          stickyLastColumn
          fitContent
          totalCount={query.data?.pages[0]?.total}
          hasMore={query.hasNextPage}
          isLoadingMore={query.isFetchingNextPage}
          loadMoreError={nextPageError}
          onLoadMore={() => void query.fetchNextPage()}
          emptyState="当前范围还没有测试用例。"
        />
      )}
      <TestCaseDetailSheet
        tenantId={tenantId}
        projectId={projectId}
        caseId={accessLost ? null : caseId}
        onClose={() => update('caseId', null)}
        onCreateDefect={(testCase) => setDefectTarget((current) => current ?? testCase)}
      />
      <TestCaseEditorDialog
        tenantId={tenantId}
        projectId={projectId}
        requirementId={requirementId}
        requirementLabel={requirement.data?.title}
        testCase={editingCase}
        open={editorOpen && !accessLost}
        onOpenChange={setEditorOpen}
      />
      <TestCaseImportDialog
        key={`${tenantId}:${projectId}:${requirementId ?? ''}`}
        tenantId={tenantId}
        projectId={projectId}
        requirementId={requirementId}
        open={importOpen && !accessLost}
        onOpenChange={setImportOpen}
      />
      <CreateDefectDialog
        tenantId={tenantId}
        projectId={projectId}
        keepRequestsOnSearchChange
        open={!accessLost && Boolean(defectTarget && defectCase)}
        onOpenChange={(next) => {
          if (!next) setDefectTarget(null);
        }}
        sourceTestCaseId={defectCase?.id}
        initialTitle={defectCase?.title}
        initialRequirementId={defectCase?.requirementId}
        initialReproStepsMd={defectCase?.steps
          .map((step, index) => `${index + 1}. ${step.action}`)
          .join('\n')}
        initialExpectedMd={defectCase?.steps
          .map((step, index) => `${index + 1}. ${step.expected}`)
          .join('\n')}
      />
    </div>
  );
}
