import { FeedbackDialog } from '@/components/common/error-dialog';
import { isPriority } from '@/lib/work-item-definitions';
import { priorityValues } from '@/lib/work-item-definitions';
import { ConflictReview } from '@/components/business/conflict-review';
import { useEffect, useId, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Bug, Save, RotateCcw } from 'lucide-react';
import { EditIcon } from '@/components/common/edit-icon';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Button } from '@/components/ui/button';
import { InlineTitleInput } from '@/components/common/title-input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@/components/common/option-dropdown';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { PriorityBadge } from '@/components/business/priority-badge';
import { CopyForAiButton } from '@/components/business/copy-for-ai-button';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { useProjectAccess } from '@/features/projects';
import { listDefects, getDefect } from '@/features/defects/api';
import { defectScope } from '@/features/defects/queries';
import { paths } from '@/lib/paths';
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
import { testCaseSmokeStatusSchema, type TestCase, type TestCaseSmokeStatus } from './schemas';

const smokeNotePrompts = {
  mock_passed: '哪些依赖用了 Mock？实际验证了哪些结果？',
  failed: '哪一步失败？实际结果和预期有什么差异？',
  blocked: '卡在哪一步？需要什么条件才能继续？',
};

function requiresSmokeNote(status: TestCaseSmokeStatus): status is keyof typeof smokeNotePrompts {
  return status === 'mock_passed' || status === 'failed' || status === 'blocked';
}

function smokeReviewText(status: TestCaseSmokeStatus, note: string | null) {
  return [smokeStatusLabels[status], note].filter(Boolean).join('\n\n');
}

function smokeBasis({ method, preconditionMd, applicabilityMd, steps }: TestCase) {
  return JSON.stringify([
    method,
    preconditionMd,
    applicabilityMd,
    steps.map(({ action, expected }) => [action, expected]),
  ]);
}

type Field = 'title' | 'preconditionMd' | 'applicabilityMd' | 'steps';
type Draft =
  | {
      field: Field;
      value: string;
      steps: TestCase['steps'];
      version: number;
    }
  | { field: 'smoke'; status: TestCaseSmokeStatus; value: string; version: number; basis: string };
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
        style={{ width: 'min(100vw, clamp(600px, 50vw, 1000px))', maxWidth: '100vw' }}
        className="w-[min(100vw,clamp(600px,50vw,1000px))] max-w-none gap-0 overflow-hidden sm:max-w-none"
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
  const readonly = !access.canWrite;
  const smokeBasisChanged =
    draft?.field === 'smoke' && !!query.data && smokeBasis(query.data) !== draft.basis;
  const canSaveSmoke =
    !readonly && !conflicted && !smokeBasisChanged && query.data?.state === 'active';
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
  async function save() {
    if (!draft || !query.data) return;
    if (draft.field === 'smoke') {
      if (!canSaveSmoke) return;
      const { status, version } = draft;
      const note = draft.value.trim();
      if (requiresSmokeNote(status) && !note) {
        setLocalError('请填写冒烟说明。');
        return;
      }
      const body = requiresSmokeNote(status) ? { version, status, note } : { version, status };
      const row = await send({ kind: 'smoke', body, key: crypto.randomUUID() });
      if (row) setDraft(null);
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
        disabled={busy || uncertain || (draft?.field === 'smoke' && !canSaveSmoke)}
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
          if (draft?.field === 'smoke') {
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
      <UnsavedNavigation dirty={Boolean(draft) || uncertain || busy} saving={busy} />
      <SheetHeader className="shrink-0 gap-2 border-b p-4 pr-14">
        <SheetTitle className="min-w-0">
          <span className="sr-only">测试用例详情：</span>
          {draft?.field === 'title' ? (
            <InlineTitleInput
              ref={titleRef}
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
            <Button
              variant="ghost"
              className="group h-8 w-full justify-start px-0 text-lg font-semibold hover:bg-transparent"
              disabled={!query.data || readonly || Boolean(draft) || busy || uncertain}
              onClick={() => begin('title')}
            >
              <span className="truncate">{query.data?.title ?? '测试用例详情'}</span>
              <EditIcon className="size-3.5 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
            </Button>
          )}
        </SheetTitle>
        <SheetDescription className="font-mono text-xs">
          {query.data?.code ?? '正在加载'}
        </SheetDescription>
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
                <RotateCcw data-icon="inline-start" />
                {query.data.state === 'active' ? '停用' : '恢复'}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={readonly || busy || uncertain}
                onClick={() => onCreateDefect(query.data)}
              >
                <Bug data-icon="inline-start" />
                新建缺陷
              </Button>
            </div>
            {localError && (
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
            <section className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold">冒烟状态</h3>
                {draft?.field !== 'smoke' && <TestCaseSmokeBadge status={query.data.smokeStatus} />}
                {!readonly && query.data.state === 'active' && draft?.field !== 'smoke' && (
                  <>
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label="编辑冒烟状态"
                            disabled={Boolean(draft) || busy || uncertain}
                            onClick={() =>
                              setDraft({
                                field: 'smoke',
                                status: query.data.smokeStatus,
                                value: query.data.smokeNote ?? '',
                                version: query.data.version,
                                basis: smokeBasis(query.data),
                              })
                            }
                          />
                        }
                      >
                        <EditIcon className="size-3.5" />
                      </TooltipTrigger>
                      <TooltipContent>编辑冒烟状态</TooltipContent>
                    </Tooltip>
                    <CopyForAiButton
                      reference={{ tenantId, projectId, type: 'test_case', id: caseId }}
                      intent="smoke_test"
                      label="复制冒烟自测"
                      successFeedback="button"
                    />
                  </>
                )}
              </div>
              {draft?.field === 'smoke' ? (
                <div className="flex flex-col items-start gap-3">
                  <Select
                    value={draft.status}
                    onValueChange={(value) => {
                      const parsed = testCaseSmokeStatusSchema.safeParse(value);
                      if (!parsed.success || parsed.data === draft.status) return;
                      setDraft({ ...draft, status: parsed.data, value: '' });
                      setLocalError(null);
                    }}
                    disabled={busy || uncertain}
                  >
                    <SelectTrigger aria-label="冒烟状态">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(smokeStatusLabels).map(([value, label]) => (
                        <SelectItem key={value} value={value} closeOnClick>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {requiresSmokeNote(draft.status) && (
                    <div className="w-full space-y-1">
                      <label htmlFor={smokeNoteId} className="text-sm font-medium">
                        冒烟说明
                      </label>
                      <Textarea
                        id={smokeNoteId}
                        value={draft.value}
                        required
                        maxLength={1000}
                        rows={3}
                        placeholder={smokeNotePrompts[draft.status]}
                        disabled={busy || uncertain}
                        onChange={(event) => {
                          setDraft({ ...draft, value: event.target.value });
                          setLocalError(null);
                        }}
                      />
                    </div>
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
            </section>
            {(
              [
                ['preconditionMd', '前置条件'],
                ['applicabilityMd', '适用说明'],
              ] as const
            ).map(([field, label]) => (
              <section key={field} className="min-w-0">
                <div className="mb-2 flex items-center gap-1">
                  <h3 className="text-sm font-semibold">{label}</h3>
                  {editButton(field, `编辑${label}`)}
                </div>
                {draft?.field === field ? (
                  <div className="flex flex-col gap-3">
                    {field === 'preconditionMd' ? (
                      <Textarea
                        aria-label={label}
                        value={draft.value}
                        disabled={busy || uncertain}
                        rows={3}
                        onChange={(event) => setDraft({ ...draft, value: event.target.value })}
                      />
                    ) : (
                      <MarkdownEditor
                        ariaLabel={label}
                        value={draft.value}
                        disabled={busy || uncertain}
                        height={200}
                        onChange={(value) => setDraft({ ...draft, value })}
                      />
                    )}
                    {controls}
                  </div>
                ) : query.data[field] ? (
                  <MarkdownPreview source={query.data[field]} />
                ) : (
                  <p className="text-xs text-muted-foreground">尚未填写</p>
                )}
              </section>
            ))}
            <section>
              <div className="mb-2 flex items-center gap-1">
                <h3 className="text-sm font-semibold">步骤与预期</h3>
                {editButton('steps', '编辑步骤与预期')}
              </div>
              {draft?.field === 'steps' ? (
                <div className="flex flex-col gap-3">
                  {draft.steps.map((step, index) => (
                    <div
                      key={step.stepId}
                      className="flex flex-col gap-2 border-b py-3 last:border-b-0"
                    >
                      <h4 className="text-xs font-semibold">步骤 {index + 1}</h4>
                      <MarkdownEditor
                        ariaLabel={`步骤 ${index + 1} 操作`}
                        value={step.action}
                        disabled={busy || uncertain}
                        height={140}
                        onChange={(value) =>
                          setDraft({
                            ...draft,
                            steps: draft.steps.map((item, i) =>
                              i === index ? { ...item, action: value } : item,
                            ),
                          })
                        }
                      />
                      <MarkdownEditor
                        ariaLabel={`步骤 ${index + 1} 预期`}
                        value={step.expected}
                        disabled={busy || uncertain}
                        height={140}
                        onChange={(value) =>
                          setDraft({
                            ...draft,
                            steps: draft.steps.map((item, i) =>
                              i === index ? { ...item, expected: value } : item,
                            ),
                          })
                        }
                      />
                      <Button
                        size="sm"
                        variant="destructive"
                        className="self-end"
                        disabled={busy || uncertain || draft.steps.length <= 1}
                        onClick={() =>
                          setDraft({ ...draft, steps: draft.steps.filter((_, i) => i !== index) })
                        }
                      >
                        删除步骤
                      </Button>
                    </div>
                  ))}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || uncertain || draft.steps.length >= 30}
                    onClick={() =>
                      setDraft({
                        ...draft,
                        steps: [
                          ...draft.steps,
                          { stepId: crypto.randomUUID(), action: '', expected: '' },
                        ],
                      })
                    }
                  >
                    添加步骤
                  </Button>
                  {controls}
                </div>
              ) : (
                <ol>
                  {query.data.steps.map((step, index) => (
                    <li key={step.stepId} className="border-b py-3 last:border-b-0">
                      <h4 className="mb-2 text-xs font-semibold text-muted-foreground">
                        步骤 {index + 1}
                      </h4>
                      <MarkdownPreview source={step.action} />
                      <p className="mt-3 mb-1 text-xs font-semibold text-muted-foreground">预期</p>
                      <MarkdownPreview source={step.expected} />
                    </li>
                  ))}
                </ol>
              )}
            </section>
            <section className="min-w-0">
              <h3 className="mb-3 text-sm font-semibold">关联缺陷</h3>
              {defects.isPending ? (
                <Skeleton className="h-20" />
              ) : defects.isError && !defects.isFetchNextPageError ? (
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
                (defects.data?.pages ?? [])
                  .flatMap((page) => page.items)
                  .map((defect) => (
                    <RelatedDefect
                      key={defect.id}
                      tenantId={tenantId}
                      projectId={projectId}
                      id={defect.id}
                    />
                  ))
              )}
              {defects.isSuccess && defects.data.pages[0]?.total === 0 && (
                <p className="text-xs text-muted-foreground">尚无关联缺陷</p>
              )}
              {defects.isFetchNextPageError && (
                <FeedbackDialog
                  message="更多缺陷加载失败，已加载内容已保留。"
                  eventKey={defects.errorUpdatedAt}
                />
              )}
              {defects.hasNextPage && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={defects.isFetchingNextPage}
                  onClick={() => void defects.fetchNextPage()}
                >
                  加载更多缺陷
                </Button>
              )}
            </section>
          </div>
        )}
      </ScrollArea>
    </>
  );
}
function RelatedDefect({
  tenantId,
  projectId,
  id,
}: {
  tenantId: string;
  projectId: string;
  id: string;
}) {
  const query = useQuery({
    queryKey: [...testingScope(tenantId, projectId), 'related-defect', id],
    queryFn: ({ signal }) => getDefect(tenantId, projectId, id, signal),
  });
  return (
    <article className="min-w-0 border-b py-3 last:border-b-0">
      {query.isPending ? (
        <Skeleton className="h-16" />
      ) : query.isError ? (
        <>
          <FeedbackDialog message="缺陷读取失败，请重试。" eventKey={query.errorUpdatedAt} />
          <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
            重试
          </Button>
        </>
      ) : (
        <>
          <Link
            className="text-sm font-medium underline underline-offset-4"
            to={`${paths.project(tenantId, projectId)}/defects/${id}`}
          >
            {query.data.code} · {query.data.title}
          </Link>
          <MarkdownPreview
            source={query.data.descriptionMd ?? '尚未填写问题说明'}
            document={query.data.documents?.descriptionMd}
          />
        </>
      )}
    </article>
  );
}
