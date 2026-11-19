import { FeedbackDialog } from '@/components/common/error-dialog';
import { isPriority } from '@/lib/work-item-definitions';
import { priorityValues } from '@/lib/work-item-definitions';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { Plus, RefreshCw, RotateCcw, TestTube2, Upload } from 'lucide-react';
import { DataTable, DataTableValue } from '@/components/common/data-table';
import {
  RemoteSearchSelect,
  type SearchSelectOption,
  type SearchSelectRequest,
} from '@/components/common/remote-search-select';
import { PriorityBadge } from '@/components/business/priority-badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { listRequirements } from '@/features/requirements/api';
import { requirementDetailQuery } from '@/features/requirements/queries';
import { testCaseListInfiniteQuery, testCaseQuery } from './queries';
import { testCaseExecutionStatusSchema, type TestCase, type TestCaseSummary } from './schemas';
import { executionStatusLabels } from './test-case-status';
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
  const [selectedRequirement, setSelectedRequirement] = useState<SearchSelectOption | null>(null);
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
  const method = params.get('method');
  const priority = params.get('priority');
  const code = params.get('code') ?? '';
  // 编号输入保持非受控：只在点击「查询」或回车时写入 URL，避免逐字触发请求。
  const codeInput = useRef<HTMLInputElement>(null);
  function update(key: string, value: string | null) {
    setParams((old) => {
      const next = new URLSearchParams(old);
      if (value && value !== 'all') next.set(key, value);
      else next.delete(key);
      return next;
    });
  }
  function submitFilters() {
    update('code', codeInput.current?.value.trim() || null);
  }
  const filters: Omit<TestCaseListQuery, 'limit' | 'cursor'> = {
    ...(businessModuleId ? { businessModuleId } : {}),
    ...(assigneeId ? { assigneeId } : {}),
    ...(requirementId ? { requirementId } : {}),
    ...(state ? { state } : {}),
    ...(status.success ? { executionStatus: status.data } : {}),
    ...(method === 'manual' || method === 'api' || method === 'browser' || method === 'script'
      ? { method }
      : {}),
    ...(isPriority(priority) ? { priority } : {}),
    ...(code.trim() ? { code: code.trim() } : {}),
  };
  const query = useInfiniteQuery(
    testCaseListInfiniteQuery(tenantId, projectId, { ...filters, limit: 50 }),
  );
  const cases = useMemo(
    () => query.data?.pages.flatMap((page) => page.items) ?? [],
    [query.data?.pages],
  );
  const requirement = useQuery({
    ...requirementDetailQuery(tenantId, projectId, requirementId ?? ''),
    enabled: Boolean(requirementId),
  });
  const loadRequirements = useCallback(
    async ({ search, cursor, limit, signal }: SearchSelectRequest) => {
      const page = await listRequirements(
        tenantId,
        projectId,
        { q: search },
        cursor ?? null,
        limit,
        signal,
      );
      return {
        items: page.items.map((item) => ({
          value: item.id,
          label: `${item.code} · ${item.title}`,
        })),
        total: page.total,
        nextCursor: page.pageInfo.nextCursor,
      };
    },
    [tenantId, projectId],
  );
  const columns: ColumnDef<TestCaseSummary>[] = [
    { id: 'code', header: '编码', accessorKey: 'code', size: 140, enableHiding: false },
    {
      id: 'title',
      header: '用例名称',
      size: 320,
      enableHiding: false,
      cell: DataTableValue,
      accessorFn: (row) => (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="link"
                className="h-auto min-w-0 max-w-full justify-start truncate p-0 text-foreground"
                onClick={() => update('caseId', row.id)}
              />
            }
          >
            <span className="truncate">{row.title}</span>
          </TooltipTrigger>
          <TooltipContent>{row.title}</TooltipContent>
        </Tooltip>
      ),
    },
    {
      id: 'businessModule',
      header: '业务模块',
      size: 160,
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
      id: 'assignee',
      header: '责任人',
      size: 120,
      accessorFn: (row) => row.assignee?.displayName ?? '未指定',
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
      <div
        role="group"
        aria-label="用例筛选"
        className="flex shrink-0 flex-wrap items-center gap-2"
      >
        <RemoteSearchSelect
          label="需求范围"
          placeholder="全部需求"
          searchPlaceholder="搜索需求名称或编号"
          className="w-60 max-w-full"
          loadOptions={loadRequirements}
          queryKey={['tenant', tenantId, 'project', projectId, 'testing', 'requirements']}
          pinnedOptions={[{ value: '', label: '全部需求' }]}
          value={
            requirementId
              ? {
                  value: requirementId,
                  label:
                    selectedRequirement?.value === requirementId
                      ? selectedRequirement.label
                      : requirement.data
                        ? `${requirement.data.code} · ${requirement.data.title}`
                        : '所选需求',
                }
              : null
          }
          onChange={(next) => {
            setSelectedRequirement(next);
            setSelectedModule(null);
            setParams((old) => {
              const updated = new URLSearchParams(old);
              if (next?.value) updated.set('requirementId', next.value);
              else updated.delete('requirementId');
              updated.delete('businessModuleId');
              return updated;
            });
          }}
        />
        <TestCaseModuleSelect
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
        <TestCaseAssigneeSelect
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
                      cases.find((row) => row.assignee?.id === assigneeId)?.assignee?.displayName ??
                      '所选责任人',
                  }
              : null
          }
          onChange={(option) => {
            setSelectedAssignee(option);
            update('assigneeId', option?.value ?? null);
          }}
        />
        <Select
          value={status.success ? status.data : 'all'}
          onValueChange={(value) => update('executionStatus', value)}
        >
          <SelectTrigger aria-label="测试状态">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部测试状态</SelectItem>
            {Object.entries(executionStatusLabels).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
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
          <SelectTrigger aria-label="用例状态">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="active">有效用例</SelectItem>
            <SelectItem value="retired">已停用</SelectItem>
            <SelectItem value="all">全部用例</SelectItem>
          </SelectContent>
        </Select>
        <Select value={priority ?? 'all'} onValueChange={(value) => update('priority', value)}>
          <SelectTrigger aria-label="优先级">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部优先级</SelectItem>
            {priorityValues.map((value) => (
              <SelectItem key={value} value={value}>
                <PriorityBadge priority={value} />
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={method ?? 'all'} onValueChange={(value) => update('method', value)}>
          <SelectTrigger aria-label="测试方式">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部方式</SelectItem>
            {Object.entries(methodLabels).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          key={code}
          ref={codeInput}
          aria-label="按用例编号筛选"
          placeholder="按用例编号筛选"
          defaultValue={code}
          className="h-7 w-40 border-transparent bg-secondary text-xs"
          onKeyDown={(event) => {
            if (event.key === 'Enter') submitFilters();
          }}
        />
        <Button size="sm" onClick={submitFilters}>
          查询
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            setSelectedRequirement(null);
            setSelectedModule(null);
            setSelectedAssignee(null);
            if (codeInput.current) codeInput.current.value = '';
            setParams((old) => {
              const next = new URLSearchParams(old);
              for (const key of [
                'executionStatus',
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
      </div>
      <header className="flex min-h-8 shrink-0 flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <TestTube2 className="size-4 text-muted-foreground" />
          测试用例
          <span className="font-normal tabular-nums text-muted-foreground">
            {query.data?.pages[0]?.total ?? 0}
          </span>
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {!requirementId && (
            <span className="text-xs text-muted-foreground">导入或导出前请选择需求</span>
          )}
          <TestCaseExportMenu
            tenantId={tenantId}
            projectId={projectId}
            disabled={!requirementId || requirement.isError}
            filters={{ ...filters, requirementId: requirementId ?? '' }}
          />
          <Button
            size="sm"
            variant="secondary"
            disabled={!requirementId || requirement.isError}
            onClick={() => setImportOpen(true)}
          >
            <Upload data-icon="inline-start" />
            导入
          </Button>
          <Button
            size="sm"
            variant="outline"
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
          failure && (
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
      {failureDismissed && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => void inlineEdit.refresh(failure.caseId)}
        >
          回查该用例
        </Button>
      )}
      {query.isPending ? (
        <Skeleton className="min-h-80" />
      ) : query.isError && !query.isFetchNextPageError ? (
        <>
          <FeedbackDialog
            title="用例加载失败"
            message="请检查项目权限或刷新重试。"
            eventKey={query.errorUpdatedAt}
          />
          <Button variant="secondary" onClick={() => void query.refetch()}>
            重新加载
          </Button>
        </>
      ) : (
        <DataTable
          label="测试用例"
          showHeading={false}
          columns={columns}
          data={cases}
          getRowId={(row) => row.id}
          resetKey={`${tenantId}:${projectId}:${params.toString()}`}
          storageKey="aiflow:test-cases:v2"
          growColumnId="title"
          fitContent
          totalCount={query.data?.pages[0]?.total}
          hasMore={query.hasNextPage}
          isLoadingMore={query.isFetchingNextPage}
          loadMoreError={query.isFetchNextPageError}
          onLoadMore={() => void query.fetchNextPage()}
          emptyState="当前范围还没有测试用例。"
        />
      )}
      <TestCaseDetailSheet
        tenantId={tenantId}
        projectId={projectId}
        caseId={caseId}
        onClose={() => update('caseId', null)}
        onCreateDefect={(testCase) => setDefectTarget((current) => current ?? testCase)}
      />
      <TestCaseEditorDialog
        tenantId={tenantId}
        projectId={projectId}
        requirementId={requirementId}
        testCase={editingCase}
        open={editorOpen}
        onOpenChange={setEditorOpen}
      />
      <TestCaseImportDialog
        key={`${tenantId}:${projectId}:${requirementId ?? ''}`}
        tenantId={tenantId}
        projectId={projectId}
        requirementId={requirementId}
        open={importOpen}
        onOpenChange={setImportOpen}
      />
      <CreateDefectDialog
        tenantId={tenantId}
        projectId={projectId}
        keepRequestsOnSearchChange
        open={Boolean(defectTarget && defectCase)}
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
