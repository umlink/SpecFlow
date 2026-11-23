import { FeedbackDialog } from '@/components/common/error-dialog';
import {
  statusLabels,
  severityLabels,
  resolutionLabels,
  transitions,
  transitionNeedsResolution,
  transitionNeedsReason,
  resolutionOptionsFor,
} from './defect-definitions';
import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { ExternalLink, History, MessageSquare, Save, XIcon } from 'lucide-react';
import { EditIcon } from '@/components/common/edit-icon';
import { ConflictReview } from '@/components/business/conflict-review';
import { CopyForAiButton } from '@/components/business/copy-for-ai-button';
import { PriorityBadge } from '@/components/business/priority-badge';
import { StatusBadge } from '@/components/business/status-badge';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { FilterTrigger } from '@/components/common/filter-trigger';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';
import { DocumentCommentsCard } from '@/features/work-items/comments-card';
import { documentCommentsQuery } from '@/features/work-items/queries';
import { ProjectMemberSearchSelect, useProjectAccess } from '@/features/projects';
import { RequirementSearchSelect } from '@/features/requirements/requirement-search-select';
import {
  TaskDetailControlsSlot,
  TaskDetailFooterSlot,
  TaskDetailTitleSlot,
} from '@/features/tasks/task-detail-header-slot';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { paths } from '@/lib/paths';
import { transitionDefect, updateDefect } from './api';
import { defectHistoryQuery, defectDetailQuery, invalidateDefectScope } from './queries';
import { canEditDefect } from './permissions';
import type {
  DefectDetail,
  DefectPriority,
  DefectResolution,
  DefectScene,
  DefectSeverity,
  DefectStatus,
} from './schemas';
import { defectPrioritySchema, defectSceneLabels, defectSceneSchema } from './schemas';

const bodyFields = [
  { key: 'descriptionMd', label: '描述', ariaLabel: '缺陷描述' },
  { key: 'expectedMd', label: '期望结果', ariaLabel: '缺陷期望结果' },
  { key: 'actualMd', label: '实际结果', ariaLabel: '缺陷实际结果' },
  { key: 'reproStepsMd', label: '复现步骤', ariaLabel: '缺陷复现步骤' },
  { key: 'environmentMd', label: '环境信息', ariaLabel: '缺陷环境信息' },
] as const satisfies ReadonlyArray<{
  key: keyof NonNullable<DefectDetail['documents']>;
  label: string;
  ariaLabel: string;
}>;
type BodyFieldKey = (typeof bodyFields)[number]['key'];

/**
 * The defect detail body is a single flat column, mirroring the task detail
 * dialog: card rings and inner padding are removed so sections read as one
 * continuous document.
 */
const flatSections = [
  'flex min-w-0 w-full flex-col gap-4',
  '[&_[data-slot=card]]:rounded-none [&_[data-slot=card]]:bg-transparent [&_[data-slot=card]]:p-0 [&_[data-slot=card]]:ring-0',
  '[&_[data-slot=card-header]]:px-0 [&_[data-slot=card-content]]:px-0 [&_[data-slot=card-footer]]:px-0',
].join(' ');

/** 缺陷详情正文，在缺陷详情弹窗内渲染；标题、属性控件与底部汇总经插槽渲染进弹窗框架。 */
export function DefectDetailContent({
  tenantId,
  projectId,
  defectId,
  onDirtyChange,
  onMetaChange,
}: {
  tenantId: string;
  projectId: string;
  defectId: string;
  onDirtyChange: (dirty: boolean) => void;
  onMetaChange: (meta: { code: string; title: string } | null) => void;
}) {
  const queryClient = useQueryClient();
  const access = useProjectAccess(tenantId, projectId);
  const detail = useQuery(defectDetailQuery(tenantId, projectId, defectId));
  const actionLock = useRef(false);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [titleEditing, setTitleEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [titleOriginal, setTitleOriginal] = useState<{ title: string; version: number }>({
    title: '',
    version: 0,
  });
  const [editing, setEditing] = useState(false);
  const [bodyForm, setBodyForm] = useState<
    Record<BodyFieldKey, string> & { documents: DefectDetail['documents'] }
  >({ ...emptyBody(), documents: undefined });
  const [bodyOriginal, setBodyOriginal] = useState<{ version: number }>({ version: 0 });
  const [transitionOpen, setTransitionOpen] = useState(false);
  const [transitionTarget, setTransitionTarget] = useState<DefectStatus | null>(null);
  const [resolution, setResolution] = useState<DefectResolution | ''>('');
  const [reasonMd, setReasonMd] = useState('');
  useEffect(() => {
    if (titleEditing) titleInputRef.current?.focus();
  }, [titleEditing]);
  const defectTitle = detail.data?.title;
  const defectCode = detail.data?.code;
  useEffect(() => {
    if (defectTitle && defectCode) onMetaChange({ title: defectTitle, code: defectCode });
  }, [defectTitle, defectCode, onMetaChange]);
  const dirty =
    (titleEditing && titleDraft !== titleOriginal.title) ||
    (editing &&
      bodyFields.some((field) => bodyForm[field.key] !== (detail.data?.[field.key] ?? '')));
  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);
  function message(cause: unknown, fallback: string): string {
    if (cause instanceof ApiError) {
      if (cause.code === serverErrorCodes.VERSION_CONFLICT)
        return '缺陷已被他人更新，请核对最新内容后重试。';
      if (cause.code === serverErrorCodes.PROJECT_ARCHIVED)
        return '项目已归档；请先恢复项目再修改缺陷。';
      return cause.message || fallback;
    }
    return fallback;
  }
  async function run(action: () => Promise<DefectDetail>, fallback: string): Promise<boolean> {
    if (actionLock.current) return false;
    actionLock.current = true;
    setActing(true);
    setError(null);
    setLocalError(null);
    try {
      await action();
      await invalidateDefectScope(queryClient, tenantId, projectId, defectId);
      await queryClient.invalidateQueries({
        queryKey: ['tenant', tenantId, 'project', projectId, 'defects', 'history', defectId],
      });
      setConflict(false);
      return true;
    } catch (cause) {
      setConflict(cause instanceof ApiError && cause.code === serverErrorCodes.VERSION_CONFLICT);
      setError(message(cause, fallback));
      return false;
    } finally {
      actionLock.current = false;
      setActing(false);
    }
  }
  if (detail.isPending)
    return (
      <div role="status" className="flex flex-col gap-5">
        <div className="h-6 w-2/3 animate-pulse rounded-md bg-muted" />
        <div className="h-48 animate-pulse rounded-xl bg-muted" />
        <div className="h-64 animate-pulse rounded-xl bg-muted" />
      </div>
    );
  if (detail.isError || !detail.data)
    return (
      <>
        <FeedbackDialog
          title="缺陷详情加载失败"
          message={detail.error instanceof ApiError ? detail.error.message : '请稍后重试。'}
          eventKey={detail.errorUpdatedAt}
        />
        <Button variant="secondary" onClick={() => void detail.refetch()}>
          重新加载
        </Button>
      </>
    );
  const defect = detail.data;
  const canTransition = canEditDefect(defect, access);
  const canEdit = canTransition && defect.status !== 'closed';
  const nextStatuses = transitions[defect.status];
  async function submitTitle(): Promise<void> {
    if (!titleDraft.trim()) {
      setLocalError('标题不能为空。');
      return;
    }
    const saved = await run(
      () =>
        updateDefect(tenantId, projectId, defectId, {
          version: titleOriginal.version,
          title: titleDraft.trim(),
        }),
      '保存标题未完成，请重试。',
    );
    if (saved) {
      setTitleEditing(false);
      setError(null);
      setLocalError(null);
    }
  }
  function cancelTitleEdit(): void {
    setTitleEditing(false);
    setError(null);
    setLocalError(null);
  }
  function changeAssignee(value: string | null): void {
    if (value === (defect.assignee?.id ?? null)) return;
    void run(
      () =>
        updateDefect(tenantId, projectId, defectId, {
          version: defect.version,
          assigneeId: value || null,
        }),
      '更新负责人未完成，请重试。',
    );
  }
  function changeScene(value: DefectScene): void {
    if (value === defect.scene) return;
    void run(
      () => updateDefect(tenantId, projectId, defectId, { version: defect.version, scene: value }),
      '更新场景未完成，请重试。',
    );
  }
  function changeSeverity(value: DefectSeverity): void {
    if (value === defect.severity) return;
    void run(
      () =>
        updateDefect(tenantId, projectId, defectId, { version: defect.version, severity: value }),
      '更新严重程度未完成，请重试。',
    );
  }
  function changePriority(value: DefectPriority): void {
    if (value === defect.priority) return;
    void run(
      () =>
        updateDefect(tenantId, projectId, defectId, { version: defect.version, priority: value }),
      '更新优先级未完成，请重试。',
    );
  }
  function changeStatus(value: DefectStatus): void {
    if (!nextStatuses.includes(value)) return;
    if (transitionNeedsResolution(value) || transitionNeedsReason(value)) {
      const options = resolutionOptionsFor(value, defect.status);
      setResolution(options.length === 1 ? (options[0] as DefectResolution) : '');
      setReasonMd('');
      setError(null);
      setLocalError(null);
      setTransitionTarget(value);
      setTransitionOpen(true);
      return;
    }
    void run(
      () =>
        transitionDefect(
          tenantId,
          projectId,
          defectId,
          { version: defect.version, to: value },
          crypto.randomUUID(),
        ),
      '状态变更未完成，请重试。',
    );
  }
  async function submitTransition(): Promise<void> {
    if (!transitionTarget) return;
    const saved = await run(
      () =>
        transitionDefect(
          tenantId,
          projectId,
          defectId,
          {
            version: defect.version,
            to: transitionTarget,
            ...(resolution ? { resolution } : {}),
            ...(reasonMd.trim() ? { reasonMd: reasonMd.trim() } : {}),
          },
          crypto.randomUUID(),
        ),
      '状态变更未完成，请重试。',
    );
    if (saved) {
      setTransitionOpen(false);
      setTransitionTarget(null);
      setResolution('');
      setReasonMd('');
      setError(null);
      setLocalError(null);
    }
  }
  function openBodyEdit(): void {
    setBodyForm({
      ...emptyBody(),
      ...(Object.fromEntries(
        bodyFields.map((field) => [field.key, defect[field.key] ?? '']),
      ) as Record<BodyFieldKey, string>),
      documents: defect.documents,
    });
    setBodyOriginal({ version: defect.version });
    setError(null);
    setLocalError(null);
    setEditing(true);
  }
  function cancelBodyEdit(): void {
    setEditing(false);
    setError(null);
    setLocalError(null);
  }
  async function submitBodyEdit(): Promise<void> {
    const saved = await run(
      () =>
        updateDefect(tenantId, projectId, defectId, {
          version: bodyOriginal.version,
          ...Object.fromEntries(
            bodyFields.map((field) => [
              field.key,
              bodyForm[field.key].trim() ? bodyForm[field.key] : null,
            ]),
          ),
          ...(bodyForm.documents ? { documents: bodyForm.documents } : {}),
        }),
      '保存缺陷正文未完成，请重试。',
    );
    if (saved) {
      setEditing(false);
      setError(null);
      setLocalError(null);
    }
  }
  return (
    <div className="flex min-w-0 w-full flex-col gap-4">
      {conflict &&
        (titleEditing || editing ? (
          <ConflictReview
            draft={
              editing
                ? bodyFields.map((field) => `${field.label}：\n${bodyForm[field.key]}`).join('\n\n')
                : `标题：${titleDraft}`
            }
            load={async () => {
              const next = await detail.refetch();
              if (!next.data || next.isError) throw new Error('Latest defect unavailable');
              return {
                version: next.data.version,
                content: editing
                  ? bodyFields
                      .map((field) => `${field.label}：\n${next.data[field.key] ?? ''}`)
                      .join('\n\n')
                  : `标题：${next.data.title}`,
              };
            }}
            onReviewed={(version) => {
              setTitleOriginal((old) => ({ ...old, version }));
              setBodyOriginal({ version });
              setConflict(false);
              setError(null);
              setLocalError(null);
            }}
          />
        ) : (
          <Button
            variant="secondary"
            onClick={() => {
              void detail.refetch().then((next) => {
                if (!next.isError) {
                  setConflict(false);
                  setError(null);
                  setLocalError(null);
                }
              });
            }}
          >
            加载最新缺陷
          </Button>
        ))}
      {localError && (
        <Alert variant="destructive">
          <AlertTitle>操作未完成</AlertTitle>
          <AlertDescription>{localError}</AlertDescription>
        </Alert>
      )}
      {error && <FeedbackDialog title="操作未完成" message={error} />}
      <TaskDetailTitleSlot>
        {titleEditing ? (
          <span
            className="flex h-8 min-w-0 items-center gap-1"
            onBlur={(event) => {
              if (
                event.relatedTarget instanceof Node &&
                event.currentTarget.contains(event.relatedTarget)
              )
                return;
              // Moving focus into the leave confirmation must preserve the user's discard choice.
              if (
                event.relatedTarget instanceof Element &&
                event.relatedTarget.closest(
                  '[data-unsaved-navigation-confirmation], [data-defect-detail-navigation]',
                )
              )
                return;
              if (acting || actionLock.current || conflict) return;
              if (titleDraft === titleOriginal.title) setTitleEditing(false);
              else void submitTitle();
            }}
          >
            <Input
              ref={titleInputRef}
              aria-label="缺陷标题"
              className="h-8 text-[18px] font-semibold md:text-[18px]"
              disabled={acting || !canEdit}
              maxLength={200}
              value={titleDraft}
              onChange={(event) => setTitleDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void submitTitle();
                }
                if (event.key === 'Escape') {
                  event.stopPropagation();
                  cancelTitleEdit();
                }
              }}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="保存标题"
              disabled={acting || !canEdit}
              onClick={() => void submitTitle()}
            >
              <Save />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="取消编辑标题"
              onClick={cancelTitleEdit}
            >
              <XIcon />
            </Button>
          </span>
        ) : (
          <button
            type="button"
            title={canEdit ? '点击编辑标题' : undefined}
            disabled={acting || !canEdit}
            className="block h-8 min-w-0 w-full truncate rounded-sm text-left text-[18px] leading-8 font-semibold hover:underline"
            onClick={() => {
              if (!canEdit) return;
              setTitleOriginal({ title: defect.title, version: defect.version });
              setTitleDraft(defect.title);
              setError(null);
              setLocalError(null);
              setTitleEditing(true);
            }}
          >
            {defect.title}
          </button>
        )}
      </TaskDetailTitleSlot>
      <TaskDetailControlsSlot>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <ProjectMemberSearchSelect
            tenantId={tenantId}
            projectId={projectId}
            mode="assign"
            value={defect.assignee?.id ?? ''}
            selectedLabel={defect.assignee?.displayName}
            disabled={acting || !canEdit}
            onChange={changeAssignee}
          />
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <FilterTrigger
                  type="button"
                  aria-label="缺陷状态"
                  disabled={acting || !canTransition || nextStatuses.length === 0}
                />
              }
            >
              <StatusBadge status={defect.status} label={statusLabels[defect.status]} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {nextStatuses.map((value) => (
                <DropdownMenuItem key={value} onClick={() => changeStatus(value)}>
                  <StatusBadge status={value} label={statusLabels[value]} />
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <FilterTrigger type="button" aria-label="缺陷场景" disabled={acting || !canEdit} />
              }
            >
              <span className="text-[13px]">{defectSceneLabels[defect.scene]}</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {defectSceneSchema.options.map((value) => (
                <DropdownMenuItem key={value} onClick={() => changeScene(value)}>
                  {defectSceneLabels[value]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <FilterTrigger
                  type="button"
                  aria-label="缺陷严重程度"
                  disabled={acting || !canEdit}
                />
              }
            >
              <span className="text-[13px]">{severityLabels[defect.severity]}</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {(Object.keys(severityLabels) as DefectSeverity[]).map((value) => (
                <DropdownMenuItem key={value} onClick={() => changeSeverity(value)}>
                  {severityLabels[value]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <FilterTrigger
                  type="button"
                  aria-label="缺陷优先级"
                  disabled={acting || !canEdit}
                />
              }
            >
              <PriorityBadge priority={defect.priority} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {defectPrioritySchema.options.map((value) => (
                <DropdownMenuItem key={value} onClick={() => changePriority(value)}>
                  <PriorityBadge priority={value} />
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <CopyForAiButton
            successFeedback="button"
            reference={{
              tenantId,
              projectId,
              type: 'defect',
              id: defect.id,
            }}
          />
        </div>
      </TaskDetailControlsSlot>
      <div className={flatSections}>
        <div className="rounded-lg bg-muted/60 p-4">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-3">
                <CardTitle>缺陷详情</CardTitle>
                {editing ? (
                  <div className="flex items-center gap-1">
                    <Button
                      disabled={acting}
                      type="button"
                      size="sm"
                      onClick={() => void submitBodyEdit()}
                    >
                      <Save data-icon="inline-start" />
                      保存
                    </Button>
                    <Button
                      disabled={acting}
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={cancelBodyEdit}
                    >
                      取消
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="编辑缺陷正文"
                    title="编辑缺陷正文"
                    disabled={acting || !canEdit}
                    onClick={openBodyEdit}
                  >
                    <EditIcon />
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {editing
                ? bodyFields.map((field) => (
                    <section key={field.key} className="flex flex-col gap-2">
                      <h2 className="text-sm font-medium">{field.label}</h2>
                      <MarkdownEditor
                        value={bodyForm[field.key]}
                        onChange={(next, document) =>
                          setBodyForm((previous) => ({
                            ...previous,
                            [field.key]: next,
                            documents: { ...previous.documents, [field.key]: document },
                          }))
                        }
                        height={160}
                        ariaLabel={field.ariaLabel}
                        disabled={acting}
                      />
                    </section>
                  ))
                : bodyFields.map((field) => {
                    const source = defect[field.key];
                    return (
                      <section key={field.key}>
                        <h2 className="text-sm font-medium">{field.label}</h2>
                        <div className="mt-2 text-muted-foreground">
                          {source?.trim() ? (
                            <MarkdownPreview
                              document={defect.documents?.[field.key] ?? undefined}
                              source={source}
                            />
                          ) : (
                            <p>未填写</p>
                          )}
                        </div>
                      </section>
                    );
                  })}
            </CardContent>
          </Card>
        </div>
        <DefectTabs tenantId={tenantId} projectId={projectId} defect={defect} />
      </div>
      <TaskDetailFooterSlot>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-xs">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
            {canEdit ? (
              <RequirementSearchSelect
                tenantId={tenantId}
                projectId={projectId}
                required
                value={defect.requirement?.id ?? ''}
                selectedLabel={
                  defect.requirement
                    ? `${defect.requirement.code} · ${defect.requirement.title}`
                    : undefined
                }
                disabled={acting || Boolean(defect.source?.testCaseId)}
                onChange={(requirementId) => {
                  if (!requirementId || requirementId === defect.requirement?.id) return;
                  void run(
                    () =>
                      updateDefect(tenantId, projectId, defectId, {
                        version: defect.version,
                        requirementId,
                      }),
                    '更新关联需求未完成，请重试。',
                  );
                }}
              />
            ) : (
              <span>
                需求{' '}
                <strong className="font-bold text-foreground">
                  {defect.requirement?.code ?? defect.requirementSnapshot?.code ?? '未关联'}
                </strong>
              </span>
            )}
            <span>
              测试用例{' '}
              {defect.source?.testCaseId ? (
                <Link
                  to={{
                    pathname: paths.testCases(tenantId, projectId),
                    search: new URLSearchParams({ caseId: defect.source.testCaseId }).toString(),
                  }}
                  className="font-medium text-primary hover:underline"
                >
                  {defect.source.caseCode ?? '打开来源用例'}
                </Link>
              ) : (
                '无'
              )}
            </span>
          </span>
        </div>
      </TaskDetailFooterSlot>
      <Dialog
        open={transitionOpen}
        onOpenChange={(open) => {
          if (!open && !acting) {
            setTransitionOpen(false);
            setTransitionTarget(null);
            setError(null);
            setLocalError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{transitionTarget === 'closed' ? '关闭缺陷' : '状态流转'}</DialogTitle>
            <DialogDescription>
              {transitionTarget === 'closed'
                ? '按当前处理结论关闭；待复测缺陷应在人工确认复测通过后关闭。'
                : transitionTarget === 'reopened'
                  ? '请填写本次重开原因。'
                  : `转为「${transitionTarget ? statusLabels[transitionTarget] : ''}」需要选择处理结论。`}
            </DialogDescription>
          </DialogHeader>
          {transitionTarget && transitionNeedsResolution(transitionTarget) && (
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-medium">处理结论</h2>
              <Select
                disabled={acting}
                value={resolution}
                onValueChange={(value) => setResolution(value as DefectResolution)}
              >
                <SelectTrigger aria-label="处理结论">
                  <SelectValue placeholder="选择结论" />
                </SelectTrigger>
                <SelectContent>
                  {resolutionOptionsFor(transitionTarget ?? 'closed', defect.status).map(
                    (value) => (
                      <SelectItem key={value} value={value}>
                        {resolutionLabels[value]}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
            </section>
          )}
          <section className="flex flex-col gap-2">
            <h2 className="text-sm font-medium">说明</h2>
            <MarkdownEditor
              value={reasonMd}
              onChange={(next) => setReasonMd(next)}
              height={120}
              ariaLabel="处理说明"
              disabled={acting}
              placeholder={
                transitionTarget === 'reopened'
                  ? '本次重开原因（必填）'
                  : '补充处理原因或回归说明（可留空）'
              }
            />
          </section>
          <DialogFooter>
            <Button
              disabled={acting}
              type="button"
              variant="secondary"
              onClick={() => {
                setTransitionOpen(false);
                setTransitionTarget(null);
                setError(null);
                setLocalError(null);
              }}
            >
              取消
            </Button>
            <Button
              type="button"
              disabled={
                acting ||
                !transitionTarget ||
                (transitionNeedsResolution(transitionTarget) && !resolution) ||
                (transitionNeedsReason(transitionTarget) && !reasonMd.trim())
              }
              onClick={() => void submitTransition()}
            >
              {transitionTarget === 'closed' ? '确认关闭缺陷' : '确认流转'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function emptyBody(): Record<BodyFieldKey, string> {
  return {
    descriptionMd: '',
    expectedMd: '',
    actualMd: '',
    reproStepsMd: '',
    environmentMd: '',
  };
}

function DefectTabs({
  tenantId,
  projectId,
  defect,
}: {
  tenantId: string;
  projectId: string;
  defect: DefectDetail;
}) {
  const history = useInfiniteQuery(defectHistoryQuery(tenantId, projectId, defect.id));
  const records = history.data?.pages.flatMap((page) => page.items) ?? [];
  const historicalReport =
    history.isSuccess &&
    defect.latestFix &&
    !history.hasNextPage &&
    !records.some((record) => record.evidence && record.createdAt === defect.latestFix?.reportedAt)
      ? defect.latestFix
      : null;
  const comments = useInfiniteQuery(
    documentCommentsQuery(tenantId, projectId, 'defect', defect.id),
  );
  const count = (value: number | undefined) =>
    value === undefined ? null : <span className="text-xs text-muted-foreground">({value})</span>;
  return (
    <Tabs defaultValue="comments" className="gap-4">
      <div className="border-b border-border">
        <TabsList
          variant="line"
          className="h-auto! w-fit max-w-full flex-wrap p-0 [&_[data-slot=tabs-trigger]]:h-9 [&_[data-slot=tabs-trigger]]:rounded-none [&_[data-slot=tabs-trigger]]:after:-bottom-px!"
        >
          <TabsTrigger value="comments">
            <MessageSquare data-icon="inline-start" />
            评论 {count(comments.data?.pages[0]?.total)}
          </TabsTrigger>
          <TabsTrigger value="history">
            <History data-icon="inline-start" />
            处理记录 {count(history.data?.pages[0]?.total)}
          </TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="comments" keepMounted className="min-h-[360px]">
        <DocumentCommentsCard
          tenantId={tenantId}
          projectId={projectId}
          documentType="defect"
          documentId={defect.id}
          hideHints
        />
      </TabsContent>
      <TabsContent value="history" keepMounted className="min-h-[360px]">
        <div className="flex flex-col gap-3">
          {history.isPending && <p className="text-sm text-muted-foreground">正在加载处理记录…</p>}
          {history.isError && (
            <>
              <FeedbackDialog
                message={
                  history.isFetchNextPageError
                    ? '更多处理记录加载失败，已加载内容已保留。'
                    : '处理记录加载失败，请重试。'
                }
                eventKey={history.errorUpdatedAt}
              />
              <Button size="sm" variant="secondary" onClick={() => void history.refetch()}>
                重新加载处理记录
              </Button>
            </>
          )}
          {records.map((item) => (
            <div
              key={item.id}
              className="flex flex-col gap-1 border-l-2 border-border pl-3 text-sm"
            >
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={item.toStatus} label={statusLabels[item.toStatus]} />
                {item.action === 'edit' && <span>修改缺陷</span>}
                {item.action === 'not_fixed' && <span>未修复报告</span>}
                {item.action === 'fix_available' && <span>提交修复</span>}
                {item.fromStatus === 'ready_for_retest' && item.toStatus === 'closed' && (
                  <span>人工复测通过</span>
                )}
                {item.fromStatus === 'ready_for_retest' && item.toStatus === 'reopened' && (
                  <span>人工复测失败</span>
                )}
                <span className="text-muted-foreground">
                  {item.actor.displayName} · {new Date(item.createdAt).toLocaleString('zh-CN')}
                </span>
              </div>
              {item.resolution && (
                <div className="text-muted-foreground">
                  结论：{resolutionLabels[item.resolution]}
                </div>
              )}
              {item.reasonMd && <MarkdownPreview source={item.reasonMd} />}
              {item.evidence && <FixEvidenceDetails evidence={item.evidence} />}
              {item.evidence?.checks.map((check, index) => (
                <p key={`${index}:${check.name}`} className="text-muted-foreground">
                  {check.name}：{check.status}
                  {check.details ? ` · ${check.details}` : ''}
                </p>
              ))}
            </div>
          ))}
          {history.hasNextPage && (
            <Button
              size="sm"
              variant="secondary"
              disabled={history.isFetchingNextPage}
              onClick={() => void history.fetchNextPage()}
            >
              加载更多处理记录
            </Button>
          )}
          {historicalReport && (
            <div className="flex flex-col gap-1 border-l-2 border-border pl-3 text-sm">
              <strong>既有修复回报</strong>
              {historicalReport.reportedAt && (
                <span className="text-muted-foreground">
                  {new Date(historicalReport.reportedAt).toLocaleString('zh-CN')}
                </span>
              )}
              {historicalReport.summaryMd && (
                <MarkdownPreview source={historicalReport.summaryMd} />
              )}
              <FixEvidenceDetails evidence={historicalReport} />
            </div>
          )}
          {history.isSuccess && !records.length && !historicalReport && (
            <p className="text-sm text-muted-foreground">暂无处理记录。</p>
          )}
        </div>
      </TabsContent>
    </Tabs>
  );
}

function FixEvidenceDetails({
  evidence,
}: {
  evidence: Pick<
    NonNullable<DefectDetail['latestFix']>,
    'commitSha' | 'branch' | 'pullRequestUrl' | 'ciRunUrl'
  >;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
      {evidence.commitSha && <span>提交：{evidence.commitSha}</span>}
      {evidence.branch && <span>分支：{evidence.branch}</span>}
      {evidence.pullRequestUrl && /^https?:\/\//i.test(evidence.pullRequestUrl) && (
        <a
          className="inline-flex items-center gap-1 text-primary hover:underline"
          href={evidence.pullRequestUrl}
          target="_blank"
          rel="noreferrer"
        >
          PR <ExternalLink className="size-3" />
        </a>
      )}
      {evidence.ciRunUrl && /^https?:\/\//i.test(evidence.ciRunUrl) && (
        <a
          className="inline-flex items-center gap-1 text-primary hover:underline"
          href={evidence.ciRunUrl}
          target="_blank"
          rel="noreferrer"
        >
          CI <ExternalLink className="size-3" />
        </a>
      )}
    </div>
  );
}
