import { z } from 'zod';
import {
  createPendingWrite,
  isPendingWriteExpired,
  usePendingWrite,
} from '@/hooks/use-pending-write';
import type { PendingWrite } from '@/hooks/use-pending-write';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { requirementUnfinishedStatusValues } from '@/lib/work-item-definitions';
import { CopyForAiButton } from '@/components/business/copy-for-ai-button';
import type { RichDocuments } from '@/lib/rich-text';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { useProjectAccess } from '@/features/projects';
import { ConflictReview } from '@/components/business/conflict-review';
import { RequirementSectionTitle } from './requirement-section-title';
import { useEffect, useRef } from 'react';
import { useLocation, useSearchParams, useNavigate } from 'react-router';
import { detailReturnPath, requirementTasksPath } from '@/lib/detail-navigation';
import { pageScrollReturnState } from '@/hooks/use-page-scroll-position';
import { RequirementTasksCard } from './requirement-tasks-card';
import { requirementTaskSummaryQuery } from './queries';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import { RequirementWorkspace } from './requirement-workspace';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import {
  ArrowLeft,
  CheckCircle2,
  Ellipsis,
  Eye,
  RotateCcw,
  Save,
  TestTube2,
  Undo2,
} from 'lucide-react';
import { EditIcon } from '@/components/common/edit-icon';
import { FilterTrigger } from '@/components/common/filter-trigger';
import { StatusBadge, StatusIcon } from '@/components/business/status-badge';
import { PriorityBadge } from '@/components/business/priority-badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { WorkItemAttachmentMedia } from '@/features/work-items/attachment-media';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { detailTitleClassName, InlineTitleInput } from '@/components/common/title-input';
import { TruncatedText } from '@/components/common/truncated-text';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Skeleton } from '@/components/ui/skeleton';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { uploadAttachment } from '@/features/work-items/api';
import { ApiError, isWriteOutcomeUnknown } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { paths } from '@/lib/paths';
import {
  projectQuery,
  ProjectMemberSearchSelect,
  requirementStatusLabels,
} from '@/features/projects';
import { IterationSearchSelect, projectIterationsQuery } from '@/features/iterations';
import {
  attachRequirementFiles,
  cancelRequirement,
  deleteRequirement,
  moveRequirementIteration,
  reopenRequirement,
  transitionRequirement,
  updateRequirementFields,
} from './api';
import {
  invalidateRequirementScope,
  requirementDetailQuery,
  requirementKeys,
  requirementScope,
  requirementHistoryQuery,
} from './queries';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { DocumentCommentsCard } from '@/features/work-items/comments-card';
import { DocumentAttachmentsCard } from '@/features/work-items/attachments-card';
import { syncRequirementListWrite } from './requirement-list-cache';
import type { RequirementWriteResult, RequirementStatus } from './schemas';
import { prioritySchema, requirementFormSchema } from './schemas';

type EditTarget = 'title' | 'descriptionMd' | 'acceptanceCriteriaMd';

function DetailSkeleton() {
  return (
    <div role="status" aria-label="正在加载需求详情" className="flex min-w-0 flex-col gap-4">
      <div aria-hidden="true" className="flex flex-col gap-3">
        <div className="flex h-8 min-w-0 items-center gap-2">
          <Skeleton className="size-8 shrink-0" />
          <Skeleton className="h-5 w-64 min-w-0" />
          <Skeleton className="h-3 w-16 shrink-0" />
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {['w-28', 'w-24', 'w-24', 'w-40', 'w-24', 'w-24'].map((width, index) => (
            <Skeleton key={index} className={`h-7 ${width}`} />
          ))}
        </div>
      </div>
      <div aria-hidden="true" className="flex min-w-0 flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b">
          <div className="flex flex-wrap items-center gap-1">
            {['w-10', 'w-18', 'w-14', 'w-18', 'w-10', 'w-24'].map((width, index) => (
              <div key={index} className="px-2 py-2">
                <Skeleton className={`h-5 ${width}`} />
              </div>
            ))}
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Skeleton className="h-7 w-20" />
            <Skeleton className="h-7 w-28" />
          </div>
        </div>
        <div className="flex flex-col gap-6">
          <Card variant="section">
            <CardHeader>
              <Skeleton className="h-5 w-24" />
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              <Skeleton className="h-4 w-full max-w-3xl" />
              <Skeleton className="h-4 w-3/4 max-w-2xl" />
              <Skeleton className="h-4 w-2/3 max-w-md" />
            </CardContent>
          </Card>
          <Card variant="section">
            <CardHeader>
              <Skeleton className="h-5 w-24" />
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Skeleton className="h-6 w-20 rounded-full" />
              <Skeleton className="h-6 w-24 rounded-full" />
            </CardContent>
          </Card>
          <Card variant="section">
            <CardHeader>
              <Skeleton className="h-5 w-24" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-4 w-4/5 max-w-xl" />
            </CardContent>
          </Card>
        </div>
      </div>
      <span className="sr-only">正在加载需求详情</span>
    </div>
  );
}
/** Web 展示层的状态操作集合；最终以服务端 B-05 校验为准。 */
function statusActions(status: RequirementStatus): {
  transitions: Exclude<RequirementStatus, 'cancelled'>[];
  canComplete: boolean;
  canCancel: boolean;
  reopenTargets: ('draft' | 'confirmed' | 'in_progress')[];
} {
  if (status === 'cancelled')
    return { transitions: [], canComplete: false, canCancel: false, reopenTargets: ['draft'] };
  if (status === 'done')
    return {
      transitions: [],
      canComplete: false,
      canCancel: true,
      reopenTargets: [...requirementUnfinishedStatusValues],
    };
  const transitions = requirementUnfinishedStatusValues.filter((value) => value !== status);
  return { transitions, canComplete: true, canCancel: true, reopenTargets: [] };
}
function DetailError({
  message,
  onRetry,
  eventKey,
}: {
  message: string;
  onRetry: () => void;
  eventKey: unknown;
}) {
  return (
    <div className="flex flex-col gap-4">
      <FeedbackDialog title="需求详情加载失败" message={message} eventKey={eventKey} />
      <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
        重新加载
      </Button>
      <Link
        to=".."
        relative="path"
        className={buttonVariants({ variant: 'secondary', size: 'sm', className: 'w-fit' })}
      >
        <ArrowLeft data-icon="inline-start" />
        返回需求列表
      </Link>
    </div>
  );
}
const requirementCommand = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('status'),
    to: z.enum(['draft', 'confirmed', 'in_progress', 'done']),
    confirm: z.boolean().optional(),
  }),
  z.object({ kind: z.literal('move'), iterationId: z.uuid().nullable() }),
  z.object({ kind: z.literal('cancel') }),
  z.object({ kind: z.literal('reopen'), to: z.enum(['draft', 'confirmed', 'in_progress']) }),
  z.object({ kind: z.literal('delete') }),
]);
const pendingCommandSchema = z.object({
  command: requirementCommand,
  version: z.number().int(),
  key: z.uuid(),
});
function RequirementDetailPageBody() {
  const { tenantId = '', projectId = '', requirementId = '' } = useParams();
  const queryClient = useQueryClient();
  const { canManage, canWrite, userId } = useProjectAccess(tenantId, projectId);
  const navigate = useNavigate();
  const [pending, setPending] = usePendingWrite(
    JSON.stringify([userId, tenantId, projectId, requirementId, 'requirement']),
    pendingCommandSchema,
  );
  const actionLock = useRef(false);
  const query = useQuery(requirementDetailQuery(tenantId, projectId, requirementId));
  const history = useQuery(requirementHistoryQuery(tenantId, projectId, requirementId));
  const [params] = useSearchParams();
  const location = useLocation();
  const relatedTasks =
    params.get('tab') === 'tasks' ||
    (location.hash === '#related-tasks' &&
      (!params.get('tab') || params.get('tab') === 'overview'));
  const summary = useQuery({
    ...requirementTaskSummaryQuery(tenantId, projectId, requirementId),
    enabled: Boolean(query.data) && !query.isError,
  });
  const returnPath = detailReturnPath(params.get('returnTo'), tenantId, projectId);
  const returnLabel = returnPath ? '返回来源' : '返回需求列表';
  useEffect(() => {
    if (relatedTasks && location.hash === '#related-tasks')
      document.getElementById('related-tasks')?.scrollIntoView({ block: 'start' });
  }, [relatedTasks, location.hash, query.data?.id]);
  const iterations = useQuery(projectIterationsQuery(tenantId, projectId));
  const project = useQuery(projectQuery(tenantId, projectId));
  const [error, setError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [editing, setEditing] = useState<EditTarget | false>(false);
  const titleInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing === 'title') titleInputRef.current?.focus();
  }, [editing]);
  const [preview, setPreview] = useState(false);
  const [completionOpen, setCompletionOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [form, setForm] = useState<{
    title: string;
    descriptionMd: string;
    acceptanceCriteriaMd: string;
    version: number;
    documents?: RichDocuments;
  }>({
    title: '',
    descriptionMd: '',
    acceptanceCriteriaMd: '',
    version: 0,
  });
  const [original, setOriginal] = useState(form);
  const [saving, setSaving] = useState(false);
  const [commentDirty, setCommentDirty] = useState(false);
  const [commentSaving, setCommentSaving] = useState(false);
  const [acting, setActing] = useState(false);
  const [fieldUncertain, setFieldUncertain] = useState(false);
  const [conflict, setConflict] = useState(false);
  const dirty =
    Boolean(editing) &&
    (form.title !== original.title ||
      form.descriptionMd !== original.descriptionMd ||
      form.acceptanceCriteriaMd !== original.acceptanceCriteriaMd ||
      JSON.stringify(form.documents) !== JSON.stringify(original.documents));
  function message(cause: unknown, fallback: string): string {
    if (cause instanceof ApiError) {
      if (cause.code === serverErrorCodes.VERSION_CONFLICT)
        return '需求已被他人更新，请核对最新内容后重试。';
      if (cause.code === serverErrorCodes.REQUIREMENT_NOT_PLANNED)
        return '进入实现中前，请先把需求排入迭代。';
      if (cause.code === serverErrorCodes.REQUIREMENT_HAS_DEFECTS)
        return '该需求仍有关联缺陷，不能永久删除。';
      return cause.message || fallback;
    }
    return fallback;
  }
  async function cancelRequirementReads(): Promise<void> {
    await Promise.all([
      queryClient.cancelQueries({
        queryKey: requirementKeys.detail(tenantId, projectId, requirementId),
      }),
      queryClient.cancelQueries({ queryKey: requirementScope(tenantId, projectId) }),
    ]);
  }
  async function commitResult(updated: RequirementWriteResult): Promise<void> {
    await cancelRequirementReads();
    syncRequirementListWrite(queryClient, tenantId, projectId, updated);
    // A committed write stays successful even if a background read fails.
    void invalidateRequirementScope(queryClient, tenantId, projectId, requirementId).catch(
      () => undefined,
    );
  }
  async function run(
    action: () => Promise<RequirementWriteResult>,
    fallback: string,
  ): Promise<RequirementWriteResult | null> {
    if (actionLock.current) return null;
    actionLock.current = true;
    setActing(true);
    setError(null);
    setFieldUncertain(false);
    try {
      await cancelRequirementReads();
      const updated = await action();
      await commitResult(updated);
      setConflict(false);
      return updated;
    } catch (cause) {
      const uncertain = isWriteOutcomeUnknown(cause);
      setFieldUncertain(uncertain);
      setConflict(
        uncertain ||
          (cause instanceof ApiError && cause.code === serverErrorCodes.VERSION_CONFLICT),
      );
      setError(uncertain ? '保存结果待核对，请加载最新需求确认。' : message(cause, fallback));
      return null;
    } finally {
      actionLock.current = false;
      setActing(false);
    }
  }
  async function submitCommand(
    command: z.infer<typeof requirementCommand>,
    original?: PendingWrite<z.infer<typeof pendingCommandSchema>>,
  ) {
    if (actionLock.current || (pending && !original)) return;
    if (original && isPendingWriteExpired(original)) {
      setPending(null);
      setFieldUncertain(true);
      setConflict(true);
      setError('原提交已超过可重试期限，请加载最新需求核对结果。');
      return;
    }
    const submission =
      original ??
      createPendingWrite({ command, version: requirement.version, key: crypto.randomUUID() });
    const { version, key } = submission.request;
    const scope = [tenantId, projectId, requirementId] as const;
    setFieldUncertain(false);
    actionLock.current = true;
    setActing(true);
    setError(null);
    try {
      await cancelRequirementReads();
      if (!original) setPending(submission);
      let result: RequirementWriteResult;
      switch (command.kind) {
        case 'status':
          result = await transitionRequirement(...scope, command.to, version, {
            idempotencyKey: key,
            ...(command.confirm ? { confirmCompletion: true } : {}),
          });
          break;
        case 'move':
          result = await moveRequirementIteration(...scope, command.iterationId, version, key);
          break;
        case 'cancel':
          result = await cancelRequirement(...scope, version, key);
          break;
        case 'reopen':
          result = await reopenRequirement(...scope, command.to, version, key);
          break;
        case 'delete':
          await deleteRequirement(...scope, version, key);
          setPending(null);
          void invalidateRequirementScope(queryClient, tenantId, projectId, requirementId);
          void navigate(returnPath ?? paths.project(tenantId, projectId) + '/requirements');
          return;
      }
      setPending(null);
      await commitResult(result);
      setConflict(false);
    } catch (cause) {
      if (isWriteOutcomeUnknown(cause)) {
        setError('提交结果待确认，请核对最新需求或重试原提交。');
        return;
      }
      if (command.kind === 'delete' && cause instanceof ApiError && cause.status === 404) {
        const latest = await query.refetch();
        if (latest.error instanceof ApiError && latest.error.status === 404) return;
        setError('原删除结果无法确认，请核对最新需求。');
        return;
      }
      setPending(null);
      if (
        command.kind === 'status' &&
        command.to === 'done' &&
        !command.confirm &&
        cause instanceof ApiError &&
        cause.code === serverErrorCodes.CONFIRMATION_REQUIRED
      ) {
        await summary.refetch();
        setCompletionOpen(true);
        return;
      }
      setConflict(cause instanceof ApiError && cause.code === serverErrorCodes.VERSION_CONFLICT);
      setError(message(cause, '需求操作未完成。'));
    } finally {
      actionLock.current = false;
      setActing(false);
    }
  }
  if (query.isPending) return <DetailSkeleton />;
  if (
    pending?.request.command.kind === 'delete' &&
    query.error instanceof ApiError &&
    query.error.status === 404
  )
    return (
      <div className="flex flex-col items-start gap-4">
        <FeedbackDialog
          type="warning"
          title="原删除结果无法确认"
          message="该需求已不可见。可返回列表结束本次核对。"
        />
        <Button
          variant="secondary"
          onClick={() => {
            setPending(null);
            void navigate(returnPath ?? paths.project(tenantId, projectId) + '/requirements');
          }}
        >
          结束核对并返回
        </Button>
      </div>
    );
  if (query.isError)
    return (
      <DetailError
        eventKey={query.error}
        message={query.error instanceof ApiError ? query.error.message : '请稍后重试。'}
        onRetry={() => void query.refetch()}
      />
    );
  const requirement = query.data;
  const archived = project.data?.status === 'archived';
  const actions = statusActions(requirement.status);
  const currentIterationName = (iterations.data?.items ?? []).find(
    (item) => item.id === requirement.iterationId,
  )?.name;
  const attributeDisabled =
    !canWrite || archived || Boolean(editing) || Boolean(pending) || acting || saving;
  const taskCounts = summary.data?.counts;
  const totalTasks = taskCounts
    ? taskCounts.todo + taskCounts.in_progress + taskCounts.blocked + taskCounts.done
    : 0;
  const needsManualTask =
    requirement.status === 'confirmed' && Boolean(taskCounts) && totalTasks === 0;
  const canComplete = actions.canComplete && !archived;
  const editDisabled =
    !canWrite || archived || Boolean(editing) || Boolean(pending) || acting || saving;
  function beginEdit(target: EditTarget): void {
    if (editDisabled) return;
    const initial = {
      title: requirement.title,
      descriptionMd: requirement.descriptionMd ?? '',
      acceptanceCriteriaMd: requirement.acceptanceCriteriaMd ?? '',
      documents: requirement.documents,
      version: requirement.version,
    };
    setOriginal(initial);
    setForm(initial);
    setPreview(false);
    setConflict(false);
    setError(null);
    setValidationError(null);
    setEditing(target);
  }
  function cancelEdit(): void {
    if (saving) return;
    setEditing(false);
    setValidationError(null);
    setPreview(false);
    setConflict(false);
    setError(null);
  }
  async function submitEdit(): Promise<void> {
    if (!editing || !canWrite || archived || saving || actionLock.current) return;
    const values =
      editing === 'title'
        ? { title: form.title }
        : {
            [editing]: form[editing],
            ...(form.documents?.[editing]
              ? { documents: { [editing]: form.documents[editing] } }
              : {}),
          };
    const parsed = requirementFormSchema
      .pick({ title: true, descriptionMd: true, acceptanceCriteriaMd: true, documents: true })
      .partial()
      .safeParse(values);
    if (!parsed.success) {
      setValidationError(parsed.error.issues[0]?.message ?? '请检查需求内容。');
      return;
    }
    setValidationError(null);
    setSaving(true);
    try {
      const updated = await run(
        () =>
          updateRequirementFields(
            tenantId,
            projectId,
            requirementId,
            {
              ...parsed.data,
              ...(parsed.data.descriptionMd !== undefined
                ? {
                    descriptionMd: parsed.data.descriptionMd.trim()
                      ? parsed.data.descriptionMd
                      : null,
                  }
                : {}),
              ...(parsed.data.acceptanceCriteriaMd !== undefined
                ? {
                    acceptanceCriteriaMd: parsed.data.acceptanceCriteriaMd.trim()
                      ? parsed.data.acceptanceCriteriaMd
                      : null,
                  }
                : {}),
            },
            form.version,
          ),
        '保存需求未完成，请重试。',
      );
      if (updated) {
        setEditing(false);
        setPreview(false);
      }
    } finally {
      setSaving(false);
    }
  }
  const completionMessage = summary.data
    ? `当前未完成 ${summary.data.counts.todo + summary.data.counts.in_progress + summary.data.counts.blocked} 项、已完成 ${summary.data.counts.done} 项、已取消 ${summary.data.counts.cancelled} 项。确认完成只改变需求状态，任务不会被自动完成或取消。`
    : '任务统计暂不可用，请先查看关联任务核对。确认完成只改变需求状态，任务不会被自动完成或取消。';
  const editControls = (
    <div className="flex gap-2">
      <Button
        type="button"
        size="sm"
        disabled={saving || !canWrite || archived}
        onClick={() => void submitEdit()}
      >
        <Save data-icon="inline-start" />
        保存
      </Button>
      <Button type="button" variant="secondary" size="sm" disabled={saving} onClick={cancelEdit}>
        取消编辑
      </Button>
    </div>
  );
  function fieldEditButton(target: 'descriptionMd' | 'acceptanceCriteriaMd', label: string) {
    if (editing === target || !canWrite || archived) return null;
    return (
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={label}
              disabled={editDisabled}
              onClick={() => beginEdit(target)}
            />
          }
        >
          <EditIcon className="size-3.5" />
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    );
  }
  return (
    <div className="flex min-w-0 w-full flex-col gap-4">
      {conflict &&
        (editing ? (
          <ConflictReview
            draft={`标题：${form.title}\n\n描述：\n${form.descriptionMd}\n\n验收标准：\n${form.acceptanceCriteriaMd}`}
            load={async () => {
              const result = await query.refetch();
              if (!result.data || result.isError) throw new Error('Latest requirement unavailable');
              const value = result.data;
              return {
                version: value.version,
                content: `标题：${value.title}\n\n描述：\n${value.descriptionMd ?? ''}\n\n验收标准：\n${value.acceptanceCriteriaMd ?? ''}`,
              };
            }}
            onReviewed={(version) => {
              setForm((old) => ({ ...old, version }));
              setConflict(false);
              setError(null);
            }}
          />
        ) : (
          <Button
            variant="secondary"
            onClick={() => {
              void query.refetch().then((result) => {
                if (!result.isError) {
                  setConflict(false);
                  setError(null);
                }
              });
            }}
          >
            加载最新需求
          </Button>
        ))}

      <header className="flex flex-col gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Tooltip>
            <TooltipTrigger
              render={
                <Link
                  to={returnPath ?? paths.project(tenantId, projectId) + '/requirements'}
                  state={pageScrollReturnState}
                  aria-label={returnLabel}
                  className={buttonVariants({ variant: 'ghost', size: 'icon' })}
                />
              }
            >
              <Undo2 aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent>返回</TooltipContent>
          </Tooltip>
          {editing === 'title' ? (
            <InlineTitleInput
              ref={titleInputRef}
              className={detailTitleClassName}
              value={form.title}
              disabled={saving || !canWrite || archived}
              onChange={(event) =>
                setForm((previous) => ({ ...previous, title: event.target.value }))
              }
              aria-label="需求标题"
              maxLength={200}
              onBlur={(event) => {
                if (editing !== 'title' || saving || acting || conflict || !canWrite || archived)
                  return;
                if (
                  event.relatedTarget instanceof Element &&
                  event.relatedTarget.closest('[data-unsaved-navigation-confirmation]')
                )
                  return;
                if (form.title.trim() === original.title) cancelEdit();
                else void submitEdit();
              }}
              onSave={() => void submitEdit()}
              onCancel={() => cancelEdit()}
            />
          ) : (
            <h1 aria-label={requirement.title} className={`min-w-0 ${detailTitleClassName}`}>
              {canWrite && !archived ? (
                <TruncatedText
                  text={requirement.title}
                  render={
                    <button
                      type="button"
                      aria-label="编辑需求名称"
                      disabled={editDisabled}
                      onClick={() => beginEdit('title')}
                      className="group flex h-8 max-w-full items-center gap-2 rounded-sm text-left hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none"
                    />
                  }
                >
                  <span data-overflow-text className="min-w-0 truncate">
                    {requirement.title}
                  </span>
                  <EditIcon className="size-3.5 shrink-0 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 [@media(hover:none)]:opacity-100" />
                </TruncatedText>
              ) : (
                <TruncatedText text={requirement.title} />
              )}
            </h1>
          )}
          <span className="shrink-0 whitespace-nowrap font-mono text-xs text-muted-foreground">
            {requirement.code}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <ProjectMemberSearchSelect
            tenantId={tenantId}
            projectId={projectId}
            mode="assign"
            ariaLabel="负责人"
            value={requirement.assignee?.id ?? ''}
            selectedLabel={requirement.assignee?.displayName}
            disabled={attributeDisabled}
            onChange={(value) => {
              if (value === (requirement.assignee?.id ?? null)) return;
              void run(
                () =>
                  updateRequirementFields(
                    tenantId,
                    projectId,
                    requirementId,
                    { assigneeId: value },
                    requirement.version,
                  ),
                '负责人未保存，请重试。',
              );
            }}
          />
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <FilterTrigger type="button" aria-label="优先级" disabled={attributeDisabled} />
              }
            >
              <PriorityBadge priority={requirement.priority} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-32">
              {prioritySchema.options.map((value) => (
                <DropdownMenuItem
                  key={value}
                  disabled={attributeDisabled || value === requirement.priority}
                  onClick={() => {
                    if (value === requirement.priority) return;
                    void run(
                      () =>
                        updateRequirementFields(
                          tenantId,
                          projectId,
                          requirementId,
                          { priority: value },
                          requirement.version,
                        ),
                      `拟将优先级设为 ${value}，尚未保存。`,
                    );
                  }}
                >
                  <PriorityBadge priority={value} />
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <FilterTrigger
                  type="button"
                  aria-label="状态（推进或回退）"
                  disabled={attributeDisabled || (actions.transitions.length === 0 && !canComplete)}
                />
              }
            >
              <StatusBadge
                status={requirement.status}
                label={requirementStatusLabels[requirement.status]}
              />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-32">
              {actions.transitions.map((value) => (
                <DropdownMenuItem
                  key={value}
                  onClick={() => void submitCommand({ kind: 'status', to: value })}
                >
                  <StatusBadge status={value} label={requirementStatusLabels[value]} />
                </DropdownMenuItem>
              ))}
              {canComplete && (
                <DropdownMenuItem
                  onClick={() => void submitCommand({ kind: 'status', to: 'done' })}
                >
                  <CheckCircle2 data-icon="inline-start" aria-hidden="true" />
                  标记完成
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <IterationSearchSelect
            tenantId={tenantId}
            projectId={projectId}
            mode="assign"
            value={requirement.iterationId ?? ''}
            selectedLabel={currentIterationName}
            disabled={
              attributeDisabled ||
              requirement.status === 'done' ||
              requirement.status === 'cancelled'
            }
            onChange={(value) => {
              if (value === (requirement.iterationId ?? null)) return;
              void submitCommand({ kind: 'move', iterationId: value });
            }}
          />
          {requirement.status === 'in_progress' && !requirement.iterationId && (
            <p className="text-xs text-destructive">待重新排期：当前实现中但未排入迭代。</p>
          )}
          <CopyForAiButton
            reference={{ tenantId, projectId, type: 'requirement', id: requirement.id }}
            successFeedback="button"
            showInstructionTooltip
          />
          {(!editing || editing === 'title') && !archived && (
            <>
              {needsManualTask && (
                <Button
                  size="sm"
                  render={
                    <Link
                      to={`${requirementTasksPath(tenantId, projectId, requirementId)}&newTask=1`}
                    />
                  }
                >
                  手工创建任务
                </Button>
              )}
              {requirement.status === 'in_progress' && (
                <Button
                  size="sm"
                  variant="secondary"
                  render={<Link to={requirementTasksPath(tenantId, projectId, requirementId)} />}
                >
                  查看关联任务
                </Button>
              )}
              {actions.reopenTargets.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setReopenOpen(true)}
                >
                  <RotateCcw data-icon="inline-start" />
                  重开需求
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button variant="outline" size="sm" disabled={attributeDisabled}>
                      <Ellipsis data-icon="inline-start" />
                      更多操作
                    </Button>
                  }
                />
                <DropdownMenuContent>
                  <DropdownMenuGroup>
                    {actions.canCancel && (
                      <DropdownMenuItem variant="destructive" onClick={() => setCancelOpen(true)}>
                        取消需求
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      variant="destructive"
                      disabled={dirty || (!canManage && requirement.createdBy.id !== userId)}
                      onClick={() => setDeleteOpen(true)}
                    >
                      删除需求
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </div>
        {archived && (
          <Alert>
            <AlertTitle>项目已归档</AlertTitle>
            <AlertDescription>业务内容只读；如需修改请先恢复项目。</AlertDescription>
          </Alert>
        )}
        {pending && (
          <div className="flex gap-2">
            <Button variant="secondary" disabled={acting} onClick={() => void query.refetch()}>
              核对最新需求
            </Button>
            <Button
              disabled={acting || !canWrite || archived}
              onClick={() => void submitCommand(pending.request.command, pending)}
            >
              重试原提交
            </Button>
          </div>
        )}
        <FeedbackDialog
          type={pending || fieldUncertain ? 'warning' : 'error'}
          message={error}
          onClose={() => setError(null)}
        />
        {validationError && (
          <p role="alert" className="text-sm text-destructive">
            {validationError}
          </p>
        )}
      </header>
      <UnsavedNavigation
        dirty={dirty || saving}
        saving={saving}
        description={
          saving ? '请等待保存结果后再离开。' : '离开会丢失尚未保存的标题、描述和验收标准。'
        }
      />
      <UnsavedNavigation
        dirty={commentDirty || commentSaving}
        saving={commentSaving}
        allowSearchChanges
        description={commentSaving ? '请等待评论发布结果后再离开。' : '离开会丢失尚未发布的评论。'}
      />
      <RequirementWorkspace
        key={requirementId}
        scope={{ tenantId, projectId, requirementId }}
        version={requirement.version}
        archived={archived}
        actions={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                void navigate(
                  `${paths.testCases(tenantId, projectId)}?requirementId=${encodeURIComponent(requirementId)}`,
                )
              }
            >
              <TestTube2 data-icon="inline-start" />
              测试用例
            </Button>
            {(!editing || editing === 'title') && (
              <CopyForAiButton
                reference={{ tenantId, projectId, type: 'requirement', id: requirement.id }}
                successFeedback="button"
                showInstructionTooltip
                intent="plan_tasks"
                label="复制任务拆解指令"
              />
            )}
            {!editing && (
              <CopyForAiButton
                reference={{ tenantId, projectId, type: 'requirement', id: requirement.id }}
                intent="review_delivery"
                label="复制交付审查指令"
                successFeedback="button"
              />
            )}
          </>
        }
        timeline={
          <div className="flex min-w-0 flex-col gap-6">
            <Card variant="section">
              <CardHeader>
                <CardTitle>状态时间线</CardTitle>
                <CardDescription>最近 20 条状态变化。</CardDescription>
              </CardHeader>
              <CardContent>
                {history.isError ? (
                  <>
                    <FeedbackDialog
                      title="需求时间线加载失败"
                      message="请重新加载需求时间线。"
                      eventKey={history.error}
                    />
                    <Button size="sm" variant="secondary" onClick={() => void history.refetch()}>
                      重新加载需求时间线
                    </Button>
                  </>
                ) : history.isPending ? (
                  <p
                    role="status"
                    aria-label="正在加载状态时间线"
                    className="text-sm text-muted-foreground"
                  >
                    正在加载…
                  </p>
                ) : history.data?.items.length ? (
                  <ol className="flex list-none flex-col gap-3 p-0">
                    {history.data.items.map((event) => (
                      <li key={event.id} className="flex items-start gap-2 text-sm">
                        <StatusIcon
                          status={event.toStatus}
                          className="mt-0.5 size-3.5 text-muted-foreground"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="text-muted-foreground">
                            {event.fromStatus
                              ? `${requirementStatusLabels[event.fromStatus] ?? event.fromStatus} → `
                              : '创建 → '}
                            {requirementStatusLabels[event.toStatus] ?? event.toStatus}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {event.actor.displayName} ·{' '}
                            {new Intl.DateTimeFormat('zh-CN', {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            }).format(new Date(event.createdAt))}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-sm text-muted-foreground">暂无状态变化记录。</p>
                )}
              </CardContent>
            </Card>
          </div>
        }
        tasks={
          <RequirementTasksCard
            tenantId={tenantId}
            projectId={projectId}
            requirementId={requirementId}
            enabled={relatedTasks}
            canCreate={!archived && requirement.status !== 'cancelled'}
          />
        }
        attachments={
          <DocumentAttachmentsCard
            variant="section"
            tenantId={tenantId}
            projectId={projectId}
            documentType="requirement"
            documentId={requirementId}
            entityLabel="需求"
            version={requirement.version}
            onChanged={() =>
              invalidateRequirementScope(queryClient, tenantId, projectId, requirementId)
            }
            disabled={archived || acting || saving}
            onAttach={(mountIds) =>
              attachRequirementFiles(
                tenantId,
                projectId,
                requirementId,
                mountIds,
                requirement.version,
              )
            }
          />
        }
      >
        <div className="flex min-w-0 flex-col gap-6">
          <Card variant="section">
            <CardHeader>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-1">
                  <RequirementSectionTitle>需求概述</RequirementSectionTitle>
                  {fieldEditButton('descriptionMd', '编辑需求概述')}
                </div>
                {editing === 'descriptionMd' && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-pressed={preview}
                    onClick={() => setPreview((value) => !value)}
                  >
                    <Eye data-icon="inline-start" />
                    {preview ? '继续编辑' : '预览'}
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {editing === 'descriptionMd' ? (
                preview ? (
                  <MarkdownPreview
                    document={form.documents?.descriptionMd}
                    source={form.descriptionMd}
                  />
                ) : (
                  <MarkdownEditor
                    value={form.descriptionMd}
                    placeholder="描述需求背景及期望的交付内容"
                    document={form.documents?.descriptionMd}
                    disabled={saving || !canWrite || archived}
                    onChange={(next, document) =>
                      setForm((previous) => ({
                        ...previous,
                        descriptionMd: next,
                        documents: { ...previous.documents, descriptionMd: document },
                      }))
                    }
                    ariaLabel="需求描述"
                    uploadFile={(file) => uploadAttachment(tenantId, projectId, file)}
                    height={320}
                  />
                )
              ) : requirement.descriptionMd?.trim() ? (
                <MarkdownPreview
                  document={requirement.documents?.descriptionMd}
                  source={requirement.descriptionMd}
                />
              ) : (
                <p className="text-sm text-muted-foreground">暂无描述。</p>
              )}
              {editing === 'descriptionMd' && <div className="mt-3">{editControls}</div>}
            </CardContent>
          </Card>
          <Card variant="section">
            <CardHeader>
              <div className="flex items-center gap-1">
                <RequirementSectionTitle>验收标准</RequirementSectionTitle>
                {fieldEditButton('acceptanceCriteriaMd', '编辑验收标准')}
              </div>
              <CardDescription>描述期望结果、边界条件与可验证的完成条件。</CardDescription>
            </CardHeader>
            <CardContent>
              {editing === 'acceptanceCriteriaMd' ? (
                <MarkdownEditor
                  value={form.acceptanceCriteriaMd}
                  placeholder="列出可验证的完成条件"
                  document={form.documents?.acceptanceCriteriaMd}
                  disabled={saving || !canWrite || archived}
                  onChange={(next, document) =>
                    setForm((previous) => ({
                      ...previous,
                      acceptanceCriteriaMd: next,
                      documents: { ...previous.documents, acceptanceCriteriaMd: document },
                    }))
                  }
                  ariaLabel="需求验收标准"
                  uploadFile={(file) => uploadAttachment(tenantId, projectId, file)}
                  height={260}
                />
              ) : requirement.acceptanceCriteriaMd?.trim() ? (
                <MarkdownPreview
                  document={requirement.documents?.acceptanceCriteriaMd}
                  source={requirement.acceptanceCriteriaMd}
                />
              ) : (
                <p className="text-sm text-muted-foreground">暂未填写验收标准。</p>
              )}
              {editing === 'acceptanceCriteriaMd' && <div className="mt-3">{editControls}</div>}
            </CardContent>
          </Card>

          <section aria-label="需求变更记录" className="space-y-2">
            <RequirementSectionTitle>变更记录</RequirementSectionTitle>
            {requirement.recentChanges?.length ? (
              <ol className="max-h-40 space-y-1 overflow-y-auto text-sm">
                {requirement.recentChanges.map((change) => (
                  <li key={change.revision}>
                    <time dateTime={change.at}>{new Date(change.at).toLocaleString()}</time> ·{' '}
                    {change.actor} · {change.sourceName ?? '需求'} ·{' '}
                    {changeActionLabels[change.action] ?? '更新'} ·{' '}
                    {change.fields.map((field) => changeFieldLabels[field] ?? field).join('、')}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-muted-foreground">暂无变更记录</p>
            )}
          </section>
          <section aria-label="待明确清单" className="space-y-2">
            <div className="flex items-center gap-2">
              <RequirementSectionTitle>待明确清单</RequirementSectionTitle>
              <CopyForAiButton
                intent="clarify"
                reference={{ tenantId, projectId, type: 'requirement', id: requirement.id }}
                label="复制给 AI"
                successFeedback="button"
              />
            </div>
            {requirement.clarifications?.length ? (
              <ul className="space-y-2 text-sm">
                {requirement.clarifications.map((item) => (
                  <li key={item.id}>
                    <strong>{item.decision ? '已明确' : '待明确'}</strong> · {item.question}
                    {item.decision && <p className="whitespace-pre-wrap">{item.decision}</p>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">暂无待明确项</p>
            )}
          </section>

          <DocumentCommentsCard
            hideHints
            tenantId={tenantId}
            projectId={projectId}
            documentType="requirement"
            documentId={requirementId}
            readOnly={archived}
            onDirtyChange={setCommentDirty}
            onSavingChange={setCommentSaving}
          />
        </div>
      </RequirementWorkspace>
      {/* 完成确认：存在未完成任务时服务端返回 CONFIRMATION_REQUIRED。 */}
      <FeedbackDialog
        type="confirm"
        title={
          summary.data &&
          summary.data.counts.todo +
            summary.data.counts.in_progress +
            summary.data.counts.blocked +
            summary.data.counts.done ===
            0
            ? '暂无有效关联任务'
            : '请核对关联任务与验收标准'
        }
        message={completionOpen ? completionMessage : null}
        onClose={() => setCompletionOpen(false)}
        onConfirm={() => {
          setCompletionOpen(false);
          void submitCommand({ kind: 'status', to: 'done', confirm: true });
        }}
        confirmLabel="确认完成需求"
        cancelLabel="返回处理任务"
        pending={acting}
      />
      <FeedbackDialog
        type="confirm"
        title="取消需求"
        message={
          cancelOpen
            ? '取消后需求进入已取消状态，可重开为草案；关联任务不会被自动取消，仍可继续执行。'
            : null
        }
        destructive
        cancelLabel="返回"
        confirmLabel="确认取消需求"
        onClose={() => setCancelOpen(false)}
        onConfirm={() => {
          setCancelOpen(false);
          void submitCommand({ kind: 'cancel' });
        }}
      />
      <Dialog open={reopenOpen} onOpenChange={setReopenOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>重开需求</DialogTitle>
            <DialogDescription>
              {requirement.status === 'cancelled'
                ? '已取消的需求仅可重开为草案。'
                : '重开不改变任务状态；未完成任务的迭代将对齐到需求重开后的归属。'}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-2">
            {actions.reopenTargets.map((target) => (
              <Button
                key={target}
                type="button"
                variant="secondary"
                onClick={() => {
                  setReopenOpen(false);
                  void submitCommand({ kind: 'reopen', to: target });
                }}
              >
                重开为{requirementStatusLabels[target]}
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      <FeedbackDialog
        type="confirm"
        title="删除需求"
        message={
          deleteOpen
            ? '删除后需求不可恢复；关联任务保留但解除关联。已进入关闭快照的需求不能删除，请改用取消。'
            : null
        }
        destructive
        cancelLabel="返回"
        confirmLabel="确认删除"
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => {
          setDeleteOpen(false);
          void submitCommand({ kind: 'delete' });
        }}
      />
    </div>
  );
}

const changeActionLabels: Record<string, string> = {
  add: '新增',
  replace: '替换',
  delete: '删除',
  update: '更新',
};

const changeFieldLabels: Record<string, string> = {
  title: '标题',
  descriptionMd: '需求描述',
  acceptanceCriteriaMd: '验收标准',
  content: '资料内容',
};

export function RequirementDetailPage() {
  const { tenantId = '', projectId = '', requirementId = '' } = useParams();
  return (
    <WorkItemAttachmentMedia tenantId={tenantId} projectId={projectId}>
      <RequirementDetailPageBody key={`${tenantId}:${projectId}:${requirementId}`} />
    </WorkItemAttachmentMedia>
  );
}
