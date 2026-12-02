import { TruncatedText } from '@/components/common/truncated-text';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { detailSectionHeadingClassName } from '@/components/common/section-heading';
import { cn } from '@/lib/utils';
import { isPriority } from '@/lib/work-item-definitions';
import { priorityValues } from '@/lib/work-item-definitions';
import { ConflictReview } from '@/components/business/conflict-review';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router';
import { Bug, CirclePause, CirclePlay, Plus, Save, TestTube2, Trash2, X } from 'lucide-react';
import { DataTable } from '@/components/common/data-table';
import { EditIcon } from '@/components/common/edit-icon';
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Button } from '@/components/ui/button';
import { detailTitleClassName, InlineTitleInput } from '@/components/common/title-input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@/components/common/option-dropdown';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { PriorityBadge } from '@/components/business/priority-badge';
import { CopyForAiButton } from '@/components/business/copy-for-ai-button';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { useProjectAccess } from '@/features/projects';
import { listDefects } from '@/features/defects/api';
import { statusLabels as defectStatusLabels } from '@/features/defects/defect-definitions';
import { defectScope } from '@/features/defects/queries';
import type { DefectSummary } from '@/features/defects/schemas';
import { requirementDetailQuery } from '@/features/requirements';
import { defectDialogPath, withoutDefectDialog } from '@/lib/defect-navigation';
import { ApiError } from '@/lib/api/client';
import { Textarea } from '@/components/ui/textarea';
import { TestCaseModuleSelect } from './test-case-module-select';
import { TestCaseAssigneeSelect } from './test-case-assignee-select';
import { testCaseQuery, testingScope } from './queries';
import {
  getTestCase,
  retireTestCase,
  setTestCaseExecutionStatus,
  setTestCaseSmokeStatus,
  updateTestCase,
} from './api';
import {
  executionStatusLabels,
  smokeStatusLabels,
  TestCaseSmokeBadge,
  TestCaseStatus,
} from './test-case-status';
import {
  testCaseBasisInputSchema,
  testCaseSmokeStatusSchema,
  testCaseStepInputSchema,
  type TestCase,
  type TestCaseSmokeStatus,
} from './schemas';

const smokeNotePrompts = {
  mock_passed: '哪些依赖用了 Mock？实际验证了哪些结果？',
  failed: '哪一步失败？实际结果和预期有什么差异？',
  blocked: '卡在哪一步？需要什么条件才能继续？',
};
// One to five 20px lines, with 6px padding above and below.
const compactTextarea = 'min-h-8 max-h-28 resize-none overflow-y-auto py-1.5 leading-5';
const stepColumns = [
  ['action', '操作步骤'],
  ['expected', '预期结果'],
] as const;

function relatedDefectColumns(
  tenantId: string,
  projectId: string,
  source: string,
): ColumnDef<DefectSummary>[] {
  return [
    {
      id: 'code',
      header: '编码',
      size: 112,
      cell: ({ row: { original } }) => (
        <span className="truncate font-mono text-[11px] text-muted-foreground">
          {original.code}
        </span>
      ),
    },
    {
      id: 'title',
      header: '缺陷标题',
      size: 220,
      cell: ({ row: { original } }) => (
        <TruncatedText
          text={original.title}
          render={
            <Link
              to={defectDialogPath(tenantId, projectId, original.id, source)}
              preventScrollReset
              className="truncate rounded-sm font-medium outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            />
          }
        />
      ),
    },
    {
      id: 'status',
      header: '状态',
      size: 96,
      accessorFn: (row) => defectStatusLabels[row.status],
    },
    {
      id: 'assignee',
      header: '负责人',
      size: 100,
      accessorFn: (row) => row.assignee?.displayName ?? '未分配',
    },
  ];
}

function requiresSmokeNote(status: TestCaseSmokeStatus): status is keyof typeof smokeNotePrompts {
  return status === 'mock_passed' || status === 'failed' || status === 'blocked';
}

function smokeReviewText(status: TestCaseSmokeStatus, note: string | null) {
  return [smokeStatusLabels[status], note].filter(Boolean).join('\n\n');
}

function smokeBasis({ method, preconditionMd, steps }: TestCase) {
  return JSON.stringify([
    method,
    preconditionMd,
    steps.map(({ action, expected }) => [action, expected]),
  ]);
}

type Field = 'title' | 'basisText' | 'preconditionMd' | 'steps';
type SmokeDraft = {
  field: 'smoke';
  status: TestCaseSmokeStatus;
  value: string;
  version: number;
  basis: string;
};
type Draft =
  | {
      field: Field;
      value: string;
      steps: TestCase['steps'];
      version: number;
    }
  | SmokeDraft;
type EditBody = Parameters<typeof updateTestCase>[3];
type Request =
  | { kind: 'edit'; body: EditBody; key: string }
  | { kind: 'execution'; body: Parameters<typeof setTestCaseExecutionStatus>[3]; key: string }
  | { kind: 'smoke'; body: Parameters<typeof setTestCaseSmokeStatus>[3]; key: string }
  | {
      kind: 'lifecycle';
      body: Parameters<typeof retireTestCase>[3];
      action: 'retire' | 'restore';
      key: string;
    };
export function TestCaseDetailSheet(props: {
  tenantId: string;
  projectId: string;
  caseId: string | null;
  onClose: () => void;
  onCreateDefect: (testCase: TestCase) => void;
}) {
  return (
    <Sheet
      open={Boolean(props.caseId)}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <SheetContent
        aria-label="测试用例详情"
        showCloseButton={false}
        style={{ width: 'min(100vw, clamp(800px, 70vw, 1200px))', maxWidth: '100vw' }}
        className="gap-0 overflow-hidden"
      >
        {props.caseId && (
          <ScopedDetail
            key={`${props.tenantId}:${props.projectId}:${props.caseId}`}
            {...props}
            caseId={props.caseId}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
function ScopedDetail({
  tenantId,
  projectId,
  caseId,
  onCreateDefect,
}: {
  tenantId: string;
  projectId: string;
  caseId: string;
  onCreateDefect: (testCase: TestCase) => void;
}) {
  const query = useQuery(testCaseQuery(tenantId, projectId, caseId));
  const requirementId = query.data?.requirementId;
  const requirement = useQuery({
    ...requirementDetailQuery(tenantId, projectId, requirementId ?? ''),
    enabled: Boolean(requirementId),
  });
  const location = useLocation();
  const source = withoutDefectDialog(location.pathname + location.search + location.hash);
  const access = useProjectAccess(tenantId, projectId);
  const client = useQueryClient();
  const [draft, setDraft] = useState<Draft | null>(null);
  const smokeNoteId = useId();
  const titleRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (draft?.field === 'title') titleRef.current?.focus();
  }, [draft?.field]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [conflicted, setConflicted] = useState(false);
  const reviewed = useRef<TestCase | null>(null);
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const request = useRef<Request | null>(null);
  const lock = useRef(false);
  const defects = useInfiniteQuery({
    queryKey: [...defectScope(tenantId, projectId), 'case', caseId],
    queryFn: ({ pageParam, signal }) =>
      listDefects(
        tenantId,
        projectId,
        { personScope: 'all', sourceTestCaseId: caseId },
        pageParam,
        10,
        signal,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.pageInfo.nextCursor,
    enabled: query.isSuccess,
  });
  const defectColumns = useMemo(
    () => relatedDefectColumns(tenantId, projectId, source),
    [tenantId, projectId, source],
  );
  const defectRows = defects.data?.pages.flatMap((page) => page.items) ?? [];
  const readonly = !access.canWrite;
  const smokeDraft = draft?.field === 'smoke' ? draft : null;
  const stepDraft = draft?.field === 'steps' ? draft : null;
  const smokeBasisChanged =
    !!smokeDraft && !!query.data && smokeBasis(query.data) !== smokeDraft.basis;
  const canSaveSmoke =
    !readonly && !conflicted && !smokeBasisChanged && query.data?.state === 'active';
  const canChangeSmoke = canSaveSmoke && !busy && !uncertain && (!draft || !!smokeDraft);
  function submit(pending: Request) {
    switch (pending.kind) {
      case 'edit':
        return updateTestCase(tenantId, projectId, caseId, pending.body, pending.key);
      case 'execution':
        return setTestCaseExecutionStatus(tenantId, projectId, caseId, pending.body, pending.key);
      case 'smoke':
        return setTestCaseSmokeStatus(tenantId, projectId, caseId, pending.body, pending.key);
      case 'lifecycle':
        return retireTestCase(
          tenantId,
          projectId,
          caseId,
          pending.body,
          pending.action,
          pending.key,
        );
    }
  }
  async function send(next: Request): Promise<TestCase | null> {
    if (lock.current || readonly) return null;
    lock.current = true;
    setBusy(true);
    setError(null);
    setLocalError(null);
    request.current ??= next;
    const pending = request.current;
    try {
      const row = await submit(pending);
      request.current = null;
      setUncertain(false);
      setConflicted(false);
      setError(null);
      setLocalError(null);
      client.setQueryData(testCaseQuery(tenantId, projectId, caseId).queryKey, row);
      await client.invalidateQueries({ queryKey: testingScope(tenantId, projectId) });
      return row;
    } catch (cause) {
      const rejected =
        cause instanceof ApiError &&
        cause.status !== null &&
        cause.status >= 400 &&
        cause.status < 500;
      if (rejected) request.current = null;
      setUncertain(!rejected);
      setConflicted(cause instanceof ApiError && cause.status === 409);
      setError(cause instanceof ApiError ? cause.message : '保存结果尚未确认，请重试原提交。');
      return null;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function saveSmoke(next: SmokeDraft) {
    if (!canSaveSmoke) return;
    const { status, version } = next;
    const note = next.value.trim();
    if (requiresSmokeNote(status) && !note) {
      setLocalError('请填写冒烟说明。');
      return;
    }
    const body = requiresSmokeNote(status) ? { version, status, note } : { version, status };
    const row = await send({ kind: 'smoke', body, key: crypto.randomUUID() });
    if (row) setDraft(null);
  }
  function beginSmoke(status: TestCaseSmokeStatus) {
    const row = query.data;
    if (!row || !canChangeSmoke) return;
    const next: SmokeDraft = {
      field: 'smoke',
      status,
      value: status === row.smokeStatus ? (row.smokeNote ?? '') : '',
      version: smokeDraft?.version ?? row.version,
      basis: smokeDraft?.basis ?? smokeBasis(row),
    };
    setDraft(next);
    setLocalError(null);
    if (!requiresSmokeNote(status)) void saveSmoke(next);
  }
  async function save() {
    if (!draft || !query.data) return;
    if (draft.field === 'smoke') {
      await saveSmoke(draft);
      return;
    }
    if (draft.field === 'title' && draft.value.trim() === query.data.title) {
      setDraft(null);
      return;
    }
    if (draft.field === 'title' && !draft.value.trim()) {
      setLocalError('请输入用例名称。');
      return;
    }
    if (draft.field === 'basisText') {
      const result = testCaseBasisInputSchema.safeParse(draft.value);
      if (!result.success) {
        setLocalError(result.error.issues[0]?.message ?? '请检查依据内容。');
        return;
      }
      const basisText = result.data || null;
      if (basisText === query.data.basisText && draft.version === query.data.version) {
        setDraft(null);
        return;
      }
      const row = await send({
        kind: 'edit',
        body: { version: draft.version, basisText },
        key: crypto.randomUUID(),
      });
      if (row) setDraft(null);
      return;
    }
    if (draft.field === 'steps') {
      for (const [index, step] of draft.steps.entries()) {
        const result = testCaseStepInputSchema.safeParse(step);
        if (result.success) continue;
        const message = result.error.issues[0]?.message ?? '请检查操作步骤和预期结果';
        setLocalError(`第 ${index + 1} 步：${message}`);
        return;
      }
    }
    const body: EditBody = {
      version: draft.version,
      ...(draft.field === 'steps'
        ? { steps: draft.steps }
        : { [draft.field]: draft.field === 'title' ? draft.value.trim() : draft.value || null }),
    };
    const row = await send({ kind: 'edit', body, key: crypto.randomUUID() });
    if (row) setDraft(null);
  }
  async function changeStatus(status: 'pending' | 'passed' | 'failed') {
    if (!query.data || draft || busy || uncertain || query.data.executionStatus === status) return;
    const row = await send({
      kind: 'execution',
      body: { version: query.data.version, status },
      key: crypto.randomUUID(),
    });
    if (row?.executionStatus === 'failed') onCreateDefect(row);
  }
  function begin(field: Field) {
    if (!query.data || draft || busy || readonly || uncertain) return;
    setDraft({
      field,
      value: field === 'steps' ? '' : (query.data[field] ?? ''),
      steps: query.data.steps.map((step) => ({ ...step })),
      version: query.data.version,
    });
  }
  const editButton = (field: Field, label: string) =>
    !readonly && (
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={label}
              disabled={Boolean(draft) || busy || uncertain}
              onClick={() => begin(field)}
            />
          }
        >
          <EditIcon className="size-3.5" />
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    );
  const controls = (
    <div className="flex gap-2">
      <Button
        size="sm"
        disabled={
          busy ||
          uncertain ||
          (draft?.field === 'smoke' && !canSaveSmoke) ||
          (draft?.field === 'basisText' && conflicted)
        }
        onClick={() => void save()}
      >
        <Save data-icon="inline-start" />
        保存
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={busy || uncertain}
        onClick={() => {
          if (draft?.field === 'smoke' || draft?.field === 'basisText') {
            if (conflicted) {
              setBusy(true);
              void query.refetch().finally(() => setBusy(false));
            }
            setConflicted(false);
          }
          setDraft(null);
          setError(null);
          setLocalError(null);
        }}
      >
        取消
      </Button>
    </div>
  );
  return (
    <>
      <UnsavedNavigation
        dirty={Boolean(draft) || uncertain || busy}
        saving={busy}
        allowDefectDialog
      />
      <SheetHeader className="shrink-0 flex-row flex-wrap items-center justify-end gap-2 border-b">
        <SheetTitle className="flex h-8 min-w-0 flex-[1_1_10rem] items-center gap-2 leading-8">
          <span className="sr-only">测试用例详情：</span>
          <TestTube2 className="size-6 shrink-0 text-theme-emphasis" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            {draft?.field === 'title' ? (
              <InlineTitleInput
                ref={titleRef}
                className={detailTitleClassName}
                fullWidth
                aria-label="用例名称"
                value={draft.value}
                disabled={busy || uncertain}
                maxLength={200}
                onChange={(event) => setDraft({ ...draft, value: event.target.value })}
                onBlur={() => {
                  if (!lock.current && !uncertain && !conflicted) void save();
                }}
                onSave={() => void save()}
                onCancel={() => setDraft(null)}
              />
            ) : (
              <button
                type="button"
                className={`block w-full truncate border-b border-transparent p-0 text-left enabled:hover:underline ${detailTitleClassName}`}
                disabled={!query.data || readonly || Boolean(draft) || busy || uncertain}
                onClick={() => begin('title')}
              >
                {query.data?.title ?? '测试用例详情'}
              </button>
            )}
          </span>
        </SheetTitle>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
          {query.isSuccess && (
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={readonly || busy || uncertain}
                onClick={() => onCreateDefect(query.data)}
              >
                <Bug data-icon="inline-start" className="text-destructive" />
                新建缺陷
              </Button>
              {!readonly && query.data.state === 'active' && (
                <>
                  <CopyForAiButton
                    reference={{ tenantId, projectId, type: 'test_case', id: caseId }}
                    label="复制正式测试"
                    successFeedback="button"
                  />
                  <CopyForAiButton
                    reference={{ tenantId, projectId, type: 'test_case', id: caseId }}
                    intent="smoke_test"
                    label="复制冒烟自测"
                    successFeedback="button"
                  />
                </>
              )}
            </>
          )}
          <SheetClose render={<Button variant="ghost" size="icon" aria-label="关闭" />}>
            <X className="size-5" aria-hidden="true" />
          </SheetClose>
        </div>
      </SheetHeader>
      <ScrollArea className="min-h-0 flex-1" scrollbarVisibility="scroll" contentClassName="p-4">
        {query.isPending ? (
          <Skeleton className="h-64" />
        ) : query.isError ? (
          <>
            <FeedbackDialog
              title="用例加载失败"
              message="用例加载失败"
              eventKey={query.errorUpdatedAt}
            />
            <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
              重试
            </Button>
          </>
        ) : (
          <div className="flex min-w-0 flex-col gap-6">
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={query.data.executionStatus}
                open={statusMenuOpen}
                onOpenChange={setStatusMenuOpen}
                disabled={
                  readonly || busy || Boolean(draft) || uncertain || query.data.state !== 'active'
                }
                onValueChange={(value) => {
                  if (value === 'pending' || value === 'passed' || value === 'failed') {
                    setStatusMenuOpen(false);
                    void changeStatus(value);
                  }
                }}
              >
                <SelectTrigger aria-label="测试状态">
                  <SelectValue>
                    <TestCaseStatus status={query.data.executionStatus} />
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(executionStatusLabels).map(([value, label]) => (
                    <SelectItem value={value} key={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="flex items-center gap-1">
                <Select
                  value={smokeDraft?.status ?? query.data.smokeStatus}
                  disabled={!canChangeSmoke}
                  onValueChange={(value) => {
                    const parsed = testCaseSmokeStatusSchema.safeParse(value);
                    if (!parsed.success || parsed.data === smokeDraft?.status) return;
                    if (parsed.data === query.data.smokeStatus) {
                      if (smokeDraft) {
                        setDraft(null);
                        setLocalError(null);
                      }
                      return;
                    }
                    beginSmoke(parsed.data);
                  }}
                >
                  <SelectTrigger aria-label="冒烟状态" tooltip="冒烟状态">
                    <SelectValue>
                      <TestCaseSmokeBadge status={smokeDraft?.status ?? query.data.smokeStatus} />
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent align="start">
                    {Object.entries(smokeStatusLabels).map(([value, label]) => (
                      <SelectItem key={value} value={value} closeOnClick>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {!readonly &&
                  query.data.state === 'active' &&
                  !smokeDraft &&
                  requiresSmokeNote(query.data.smokeStatus) && (
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label="编辑冒烟说明"
                            disabled={!canChangeSmoke}
                            onClick={() => beginSmoke(query.data.smokeStatus)}
                          />
                        }
                      >
                        <EditIcon className="size-3.5" />
                      </TooltipTrigger>
                      <TooltipContent>编辑冒烟说明</TooltipContent>
                    </Tooltip>
                  )}
              </div>
              <TestCaseModuleSelect
                tenantId={tenantId}
                projectId={projectId}
                requirementId={query.data.requirementId}
                value={
                  query.data.businessModule
                    ? { value: query.data.businessModule.id, label: query.data.businessModule.name }
                    : null
                }
                disabled={readonly || busy || Boolean(draft) || uncertain}
                onChange={(option) => {
                  if (option?.value)
                    void send({
                      kind: 'edit',
                      body: {
                        version: query.data.version,
                        businessModuleId: option.value,
                      },
                      key: crypto.randomUUID(),
                    });
                }}
              />
              <TestCaseAssigneeSelect
                tenantId={tenantId}
                projectId={projectId}
                value={
                  query.data.assignee
                    ? { value: query.data.assignee.id, label: query.data.assignee.displayName }
                    : null
                }
                disabled={readonly || busy || Boolean(draft) || uncertain}
                onChange={(option) => {
                  if (option?.value)
                    void send({
                      kind: 'edit',
                      body: {
                        version: query.data.version,
                        assigneeId: option.value,
                      },
                      key: crypto.randomUUID(),
                    });
                }}
              />
              <Select
                value={query.data.priority}
                disabled={readonly || busy || Boolean(draft) || uncertain}
                onValueChange={(value) => {
                  if (isPriority(value))
                    void send({
                      kind: 'edit',
                      body: {
                        version: query.data.version,
                        priority: value,
                      },
                      key: crypto.randomUUID(),
                    });
                }}
              >
                <SelectTrigger aria-label="优先级">
                  <SelectValue>
                    <PriorityBadge priority={query.data.priority} />
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {priorityValues.map((value) => (
                    <SelectItem value={value} key={value}>
                      <PriorityBadge priority={value} />
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={query.data.method}
                disabled={readonly || busy || Boolean(draft) || uncertain}
                onValueChange={(value) => {
                  if (
                    value === 'manual' ||
                    value === 'api' ||
                    value === 'browser' ||
                    value === 'script'
                  )
                    void send({
                      kind: 'edit',
                      body: {
                        version: query.data.version,
                        method: value,
                      },
                      key: crypto.randomUUID(),
                    });
                }}
              >
                <SelectTrigger aria-label="测试方式">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="manual">人工</SelectItem>
                  <SelectItem value="api">接口</SelectItem>
                  <SelectItem value="browser">浏览器</SelectItem>
                  <SelectItem value="script">脚本</SelectItem>
                </SelectContent>
              </Select>
              <Button
                size="sm"
                variant="outline"
                disabled={readonly || busy || Boolean(draft) || uncertain}
                onClick={() =>
                  void send({
                    kind: 'lifecycle',
                    body: {
                      version: query.data.version,
                    },
                    action: query.data.state === 'active' ? 'retire' : 'restore',
                    key: crypto.randomUUID(),
                  })
                }
              >
                {query.data.state === 'active' ? (
                  <CirclePause data-icon="inline-start" className="text-destructive" />
                ) : (
                  <CirclePlay data-icon="inline-start" className="text-status-done" />
                )}
                {query.data.state === 'active' ? '停用' : '启用'}
              </Button>
            </div>
            {smokeDraft && (requiresSmokeNote(smokeDraft.status) || !busy) ? (
              <div className="flex flex-col items-start gap-3">
                {requiresSmokeNote(smokeDraft.status) && (
                  <div className="w-full space-y-1">
                    <label htmlFor={smokeNoteId} className="text-sm font-medium">
                      冒烟说明
                    </label>
                    <Textarea
                      id={smokeNoteId}
                      value={smokeDraft.value}
                      required
                      maxLength={1000}
                      rows={3}
                      placeholder={smokeNotePrompts[smokeDraft.status]}
                      disabled={busy || uncertain}
                      onChange={(event) => {
                        setDraft({ ...smokeDraft, value: event.target.value });
                        setLocalError(null);
                      }}
                    />
                  </div>
                )}
                {localError && (
                  <p role="alert" className="text-sm text-destructive">
                    {localError}
                  </p>
                )}
                {smokeBasisChanged && (
                  <p role="status" className="text-sm text-muted-foreground">
                    用例验证内容已更新。当前说明可供参考，请取消本次编辑并按最新用例重新验证。
                  </p>
                )}
                {controls}
              </div>
            ) : (
              query.data.smokeNote && (
                <p className="text-sm whitespace-pre-wrap wrap-break-word">
                  {query.data.smokeNote}
                </p>
              )
            )}
            {query.data.latestExecution && (
              <section className="space-y-1 text-sm">
                <h3 className="font-medium">最近一次正式执行</h3>
                <time dateTime={query.data.latestExecution.at}>
                  {new Date(query.data.latestExecution.at).toLocaleString()}
                </time>
                <p className="whitespace-pre-wrap wrap-break-word">
                  {query.data.latestExecution.summaryMd ?? '本次未填写执行摘要。'}
                </p>
              </section>
            )}
            <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
              <span className="shrink-0 text-muted-foreground">需求：</span>
              {requirement.isError ? (
                <>
                  <FeedbackDialog
                    message="关联需求加载失败，请重试。"
                    eventKey={requirement.errorUpdatedAt}
                  />
                  <Button size="sm" variant="secondary" onClick={() => void requirement.refetch()}>
                    重试加载需求
                  </Button>
                </>
              ) : requirement.data ? (
                <span className="min-w-0 wrap-break-word">{requirement.data.title}</span>
              ) : (
                <Skeleton role="status" aria-label="正在加载关联需求" className="h-4 w-28" />
              )}
            </div>
            {localError && !smokeDraft && !stepDraft && draft?.field !== 'basisText' && (
              <p role="alert" className="text-sm text-destructive">
                {localError}
              </p>
            )}
            {error && (
              <div className="flex flex-wrap gap-2">
                <FeedbackDialog type={uncertain ? 'warning' : 'error'} message={error} />
                {conflicted && !draft && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      setBusy(true);
                      void query
                        .refetch()
                        .then((result) => {
                          if (result.isSuccess) {
                            setConflicted(false);
                            setError(null);
                            setLocalError(null);
                          }
                        })
                        .finally(() => setBusy(false));
                    }}
                  >
                    加载最新数据
                  </Button>
                )}
                {uncertain && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      if (request.current) {
                        const failedStatus =
                          request.current.kind === 'execution' &&
                          request.current.body.status === 'failed';
                        void send(request.current).then((row) => {
                          if (!row) return;
                          setDraft(null);
                          if (failedStatus && row.executionStatus === 'failed') onCreateDefect(row);
                        });
                      }
                    }}
                  >
                    重试原提交
                  </Button>
                )}
              </div>
            )}
            {draft && conflicted && (
              <ConflictReview
                draft={
                  draft.field === 'smoke'
                    ? smokeReviewText(draft.status, draft.value)
                    : draft.field === 'steps'
                      ? JSON.stringify(draft.steps, null, 2)
                      : draft.value
                }
                load={async () => {
                  const row = await getTestCase(
                    tenantId,
                    projectId,
                    caseId,
                    new AbortController().signal,
                  );
                  reviewed.current = row;
                  return {
                    version: row.version,
                    content:
                      draft.field === 'smoke'
                        ? smokeReviewText(row.smokeStatus, row.smokeNote)
                        : draft.field === 'steps'
                          ? JSON.stringify(row.steps, null, 2)
                          : (row[draft.field] ?? ''),
                  };
                }}
                onReviewed={(version) => {
                  const row = reviewed.current;
                  if (!row) return;
                  client.setQueryData(testCaseQuery(tenantId, projectId, caseId).queryKey, row);
                  if (draft.field !== 'smoke' || smokeBasis(row) === draft.basis) {
                    setDraft({ ...draft, version });
                  }
                  setConflicted(false);
                  setError(null);
                  setLocalError(null);
                }}
              />
            )}
            <section className="min-w-0">
              <div className="mb-2 flex items-center gap-1">
                <h3 className={detailSectionHeadingClassName}>依据</h3>
                {editButton('basisText', '编辑依据')}
              </div>
              {draft?.field === 'basisText' ? (
                <div className="flex flex-col gap-3">
                  <Textarea
                    aria-label="依据"
                    aria-invalid={Boolean(localError)}
                    value={draft.value}
                    disabled={busy || uncertain}
                    className={compactTextarea}
                    placeholder="填写资料位置和本用例采用的规则"
                    rows={1}
                    onChange={(event) => {
                      setLocalError(null);
                      setDraft({ ...draft, value: event.target.value });
                    }}
                  />
                  {localError && (
                    <p role="alert" className="text-sm text-destructive">
                      {localError}
                    </p>
                  )}
                  {controls}
                </div>
              ) : query.data.basisText ? (
                <p className="text-sm whitespace-pre-wrap wrap-break-word">
                  {query.data.basisText}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">尚未填写</p>
              )}
            </section>
            <section className="min-w-0">
              <div className="mb-2 flex items-center gap-1">
                <h3 className={detailSectionHeadingClassName}>前置条件</h3>
                {editButton('preconditionMd', '编辑前置条件')}
              </div>
              {draft?.field === 'preconditionMd' ? (
                <div className="flex flex-col gap-3">
                  <Textarea
                    aria-label="前置条件"
                    placeholder="填写执行所需的账号、设备或环境"
                    value={draft.value}
                    disabled={busy || uncertain}
                    rows={3}
                    onChange={(event) => setDraft({ ...draft, value: event.target.value })}
                  />
                  {controls}
                </div>
              ) : query.data.preconditionMd ? (
                <MarkdownPreview source={query.data.preconditionMd} />
              ) : (
                <p className="text-xs text-muted-foreground">尚未填写</p>
              )}
            </section>
            <section className="@container min-w-0">
              <div className="mb-2 flex items-center gap-1">
                <h3 className={detailSectionHeadingClassName}>步骤与预期</h3>
                {editButton('steps', '编辑步骤与预期')}
              </div>
              <div className="overflow-hidden rounded-lg border">
                <Table
                  role="table"
                  aria-label="步骤与预期"
                  className="table-fixed @max-md:block @md:[&_tr>*+*]:border-l"
                >
                  <TableHeader role="rowgroup" className="bg-muted @max-md:sr-only">
                    <TableRow role="row" className="hover:bg-transparent">
                      <TableHead scope="col" className="w-14 text-center">
                        序号
                      </TableHead>
                      {stepColumns.map(([field, label]) => (
                        <TableHead key={field} scope="col">
                          {label}
                        </TableHead>
                      ))}
                      {stepDraft && (
                        <TableHead scope="col" className="w-12">
                          <span className="sr-only">步骤操作</span>
                        </TableHead>
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody role="rowgroup" className="@max-md:block">
                    {(stepDraft?.steps ?? query.data.steps).map((step, index) => (
                      <TableRow
                        key={step.stepId}
                        role="row"
                        className="hover:bg-transparent @max-md:grid @max-md:grid-cols-[minmax(0,1fr)_auto]"
                      >
                        <TableCell
                          role="cell"
                          className="text-center align-middle text-muted-foreground tabular-nums @max-md:col-span-full @max-md:row-start-1"
                        >
                          <span className="@md:hidden">步骤 </span>
                          {index + 1}
                        </TableCell>
                        {stepColumns.map(([field, label]) => (
                          <TableCell
                            key={field}
                            role="cell"
                            className="min-w-0 align-top whitespace-normal [overflow-wrap:anywhere] @max-md:col-span-full @max-md:pt-0"
                          >
                            <span className="mb-1 block text-xs font-medium text-muted-foreground @md:hidden">
                              {label}
                            </span>
                            {stepDraft ? (
                              <Textarea
                                aria-label={`步骤 ${index + 1} ${label}`}
                                placeholder={
                                  field === stepColumns[0][0]
                                    ? '描述具体操作'
                                    : '说明应观察到的结果'
                                }
                                value={step[field]}
                                disabled={busy || uncertain}
                                rows={1}
                                className={compactTextarea}
                                onChange={(event) => {
                                  const { value } = event.target;
                                  setLocalError(null);
                                  setDraft({
                                    ...stepDraft,
                                    steps: stepDraft.steps.map((item, stepIndex) =>
                                      stepIndex === index ? { ...item, [field]: value } : item,
                                    ),
                                  });
                                }}
                              />
                            ) : (
                              <MarkdownPreview source={step[field]} />
                            )}
                          </TableCell>
                        ))}
                        {stepDraft && (
                          <TableCell
                            role="cell"
                            className="text-center align-middle @max-md:col-span-full @max-md:pt-0"
                          >
                            <Tooltip>
                              <TooltipTrigger
                                render={
                                  <Button
                                    size="icon-sm"
                                    variant="ghost"
                                    className="text-destructive hover:text-destructive"
                                    aria-label={`删除步骤 ${index + 1}`}
                                    disabled={busy || uncertain || stepDraft.steps.length <= 1}
                                    onClick={() => {
                                      setLocalError(null);
                                      setDraft({
                                        ...stepDraft,
                                        steps: stepDraft.steps.filter(
                                          (_, stepIndex) => stepIndex !== index,
                                        ),
                                      });
                                    }}
                                  />
                                }
                              >
                                <Trash2 className="size-4" aria-hidden="true" />
                              </TooltipTrigger>
                              <TooltipContent>删除</TooltipContent>
                            </Tooltip>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {stepDraft && localError && (
                <p role="alert" className="mt-2 text-sm text-destructive">
                  {localError}
                </p>
              )}
              {stepDraft && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || uncertain || stepDraft.steps.length >= 30}
                    onClick={() =>
                      setDraft({
                        ...stepDraft,
                        steps: [
                          ...stepDraft.steps,
                          { stepId: crypto.randomUUID(), action: '', expected: '' },
                        ],
                      })
                    }
                  >
                    <Plus data-icon="inline-start" className="text-theme-emphasis" />
                    添加步骤
                  </Button>
                  {controls}
                </div>
              )}
            </section>
            <section className="min-w-0">
              <h3 className={cn('mb-3', detailSectionHeadingClassName)}>关联缺陷</h3>
              {defects.isError && !defects.isFetchNextPageError ? (
                <>
                  <FeedbackDialog
                    message="缺陷加载失败，请重试。"
                    eventKey={defects.errorUpdatedAt}
                  />
                  <Button variant="outline" size="sm" onClick={() => void defects.refetch()}>
                    重试
                  </Button>
                </>
              ) : (
                <DataTable
                  label="关联缺陷"
                  showHeading={false}
                  columns={defectColumns}
                  data={defectRows}
                  isLoading={defects.isPending}
                  getRowId={(defect) => defect.id}
                  resetKey={caseId}
                  growColumnId="title"
                  maxVisibleRows={5}
                  totalCount={defects.data?.pages[0]?.total}
                  hasMore={defects.hasNextPage}
                  isLoadingMore={defects.isFetchingNextPage}
                  loadMoreError={defects.isFetchNextPageError}
                  onLoadMore={() => void defects.fetchNextPage()}
                  emptyState="尚无关联缺陷"
                />
              )}
            </section>
          </div>
        )}
      </ScrollArea>
    </>
  );
}
