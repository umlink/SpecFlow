import { CopyForAiButton } from '@/components/business/copy-for-ai-button';
import type { RichDocuments } from '@/lib/rich-text';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { useProjectAccess } from '@/features/projects';
import { ConflictReview } from '@/components/business/conflict-review';
import { aiAvailabilityQuery, featureAvailability } from '@/features/ai/availability';
import { useEffect, useRef } from 'react';
import { useLocation, useSearchParams, useNavigate } from 'react-router';
import { detailReturnPath, requirementTasksPath } from '@/lib/detail-navigation';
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
  Check,
  CheckCircle2,
  ChevronDown,
  CirclePlay,
  Eye,
  Pencil,
  Save,
  TestTube2,
  Workflow,
} from 'lucide-react';
import { FilterTrigger } from '@/components/common/filter-trigger';
import { StatusBadge, StatusIcon } from '@/components/business/status-badge';
import { PriorityBadge } from '@/components/business/priority-badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { WorkItemAttachmentMedia } from '@/features/work-items/attachment-media';
import { BreakdownButton } from './breakdown-button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Skeleton } from '@/components/ui/skeleton';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { uploadAttachment } from '@/features/work-items/api';
import { ApiError } from '@/lib/api/client';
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
  updateRequirement,
  updateRequirementFields,
} from './api';
import {
  invalidateRequirementScope,
  requirementDetailQuery,
  requirementHistoryQuery,
} from './queries';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { DocumentCommentsCard } from '@/features/work-items/comments-card';
import { DocumentAttachmentsCard } from '@/features/work-items/attachments-card';
import type { RequirementDetail, RequirementStatus } from './schemas';
import { prioritySchema, requirementFormSchema } from './schemas';

type EditTarget = 'all' | 'title' | 'descriptionMd' | 'acceptanceCriteriaMd';

function DetailSkeleton() {
  return (
    <div role="status" aria-label="正在加载需求详情" className="flex flex-col gap-6">
      <Skeleton className="h-10 w-2/3" />
      <Skeleton className="h-40 rounded-xl" />
      <Skeleton className="h-64 rounded-xl" />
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
      reopenTargets: ['draft', 'confirmed', 'in_progress'],
    };
  const transitions = (['draft', 'confirmed', 'in_progress'] as const).filter(
    (value) => value !== status,
  );
  return { transitions, canComplete: true, canCancel: true, reopenTargets: [] };
}
function DetailError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col gap-4">
      <Alert variant="destructive">
        <AlertTitle>需求详情加载失败</AlertTitle>
        <AlertDescription>
          <p>{message}</p>
          <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
            重新加载
          </Button>
        </AlertDescription>
      </Alert>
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
function RequirementDetailPageBody() {
  const { tenantId = '', projectId = '', requirementId = '' } = useParams();
  const queryClient = useQueryClient();
  const { canManage, canWrite, userId } = useProjectAccess(tenantId, projectId);
  const navigate = useNavigate();
  const actionLock = useRef(false);
  const query = useQuery(requirementDetailQuery(tenantId, projectId, requirementId));
  const history = useQuery(requirementHistoryQuery(tenantId, projectId, requirementId));
  const [params] = useSearchParams();
  const location = useLocation();
  const ai = useQuery(aiAvailabilityQuery(tenantId));
  const canBreakdown = !ai.isError && featureAvailability(ai.data, 'breakdown').available;
  const relatedTasks =
    params.get('tab') === 'tasks' ||
    (location.hash === '#related-tasks' &&
      (!params.get('tab') || params.get('tab') === 'overview'));
  const overview = !relatedTasks && (!params.get('tab') || params.get('tab') === 'overview');
  const summary = useQuery({
    ...requirementTaskSummaryQuery(tenantId, projectId, requirementId),
    enabled: Boolean(query.data) && !query.isError,
  });
  const returnPath = detailReturnPath(params.get('returnTo'), tenantId, projectId);
  useEffect(() => {
    if (overview && location.hash === '#detail-iteration')
      document.getElementById('detail-iteration')?.focus();
    if (relatedTasks && location.hash === '#related-tasks')
      document.getElementById('related-tasks')?.scrollIntoView({ block: 'start' });
  }, [overview, relatedTasks, location.hash, query.data?.id]);
  const iterations = useQuery(projectIterationsQuery(tenantId, projectId));
  const project = useQuery(projectQuery(tenantId, projectId));
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<EditTarget | false>(false);
  const titleInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing === 'title' || editing === 'all') titleInputRef.current?.focus();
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
  const [acting, setActing] = useState(false);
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
        return '进入实现中前，请先在下方把需求排入计划中或进行中的迭代。';
      return cause.message || fallback;
    }
    return fallback;
  }
  // Status commands are idempotent by current-state checks, so each click may use a fresh key.
  async function run(
    action: () => Promise<RequirementDetail>,
    fallback: string,
  ): Promise<RequirementDetail | null> {
    if (actionLock.current) return null;
    actionLock.current = true;
    setActing(true);
    setError(null);
    try {
      const updated = await action();
      await invalidateRequirementScope(queryClient, tenantId, projectId, requirementId);
      setConflict(false);
      return updated;
    } catch (cause) {
      setConflict(cause instanceof ApiError && cause.code === serverErrorCodes.VERSION_CONFLICT);
      setError(`${fallback} ${message(cause, fallback)}`);
      return null;
    } finally {
      actionLock.current = false;
      setActing(false);
    }
  }
  async function complete(): Promise<void> {
    if (actionLock.current) return;
    actionLock.current = true;
    setActing(true);
    setError(null);
    try {
      await transitionRequirement(tenantId, projectId, requirementId, 'done', requirement.version, {
        idempotencyKey: crypto.randomUUID(),
      });
      await invalidateRequirementScope(queryClient, tenantId, projectId, requirementId);
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === serverErrorCodes.CONFIRMATION_REQUIRED) {
        await summary.refetch();
        setCompletionOpen(true);
        return;
      }
      setConflict(cause instanceof ApiError && cause.code === serverErrorCodes.VERSION_CONFLICT);
      setError(message(cause, '标记完成未完成，请重试。'));
    } finally {
      actionLock.current = false;
      setActing(false);
    }
  }
  async function confirmComplete(): Promise<void> {
    if (actionLock.current) return;
    actionLock.current = true;
    setActing(true);
    setCompletionOpen(false);
    try {
      await transitionRequirement(tenantId, projectId, requirementId, 'done', requirement.version, {
        confirmCompletion: true,
        idempotencyKey: crypto.randomUUID(),
      });
      await invalidateRequirementScope(queryClient, tenantId, projectId, requirementId);
    } catch (cause) {
      setConflict(cause instanceof ApiError && cause.code === serverErrorCodes.VERSION_CONFLICT);
      setError(message(cause, '标记完成未完成，请重试。'));
    } finally {
      actionLock.current = false;
      setActing(false);
    }
  }
  if (query.isPending) return <DetailSkeleton />;
  if (query.isError)
    return (
      <DetailError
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
  const attributeDisabled = archived || Boolean(editing) || acting || saving;
  const taskCounts = summary.data?.counts;
  const totalTasks = taskCounts
    ? taskCounts.todo + taskCounts.in_progress + taskCounts.blocked + taskCounts.done
    : 0;
  const canConfirm = requirement.status === 'draft';
  const canStart =
    requirement.status === 'confirmed' &&
    Boolean(taskCounts) &&
    totalTasks > 0 &&
    Boolean(requirement.iterationId);
  const needsPlanning =
    requirement.status === 'confirmed' &&
    Boolean(taskCounts) &&
    totalTasks > 0 &&
    !requirement.iterationId;
  const needsManualTask =
    requirement.status === 'confirmed' && Boolean(taskCounts) && totalTasks === 0 && !canBreakdown;
  const canComplete = actions.canComplete && !archived;
  const editDisabled = !canWrite || archived || Boolean(editing) || acting || saving;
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
    setEditing(target);
  }
  function cancelEdit(): void {
    if (saving) return;
    setEditing(false);
    setPreview(false);
    setConflict(false);
    setError(null);
  }
  async function submitEdit(): Promise<void> {
    if (!editing || !canWrite || archived || saving || actionLock.current) return;
    const values =
      editing === 'all'
        ? form
        : editing === 'title'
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
      setError(parsed.error.issues[0]?.message ?? '请检查需求内容。');
      return;
    }
    setSaving(true);
    try {
      const updated = await run(
        () =>
          editing === 'all'
            ? updateRequirement(
                tenantId,
                projectId,
                requirementId,
                { ...form, ...parsed.data },
                form.version,
              )
            : updateRequirementFields(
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
    if (editing === 'all' || editing === target || !canWrite || archived) return null;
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
          <Pencil className="size-3.5" />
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

      <nav aria-label="面包屑" className="flex items-center gap-2 text-xs text-muted-foreground">
        <Link
          to={returnPath ?? paths.project(tenantId, projectId) + '/requirements'}
          className="hover:text-foreground"
        >
          {returnPath ? '返回来源' : '需求'}
        </Link>
        <span aria-hidden="true">/</span>
        <span className="font-mono">{requirement.code}</span>
      </nav>
      <header className="flex flex-col gap-3">
        {editing === 'all' || editing === 'title' ? (
          <Input
            ref={titleInputRef}
            value={form.title}
            disabled={saving || !canWrite || archived}
            onChange={(event) =>
              setForm((previous) => ({ ...previous, title: event.target.value }))
            }
            aria-label="需求标题"
            className="h-8 text-[18px] font-semibold md:text-[18px]"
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
            onKeyDown={(event) => {
              if (editing !== 'title' || event.nativeEvent.isComposing) return;
              if (event.key === 'Enter') {
                event.preventDefault();
                void submitEdit();
              } else if (event.key === 'Escape') {
                event.preventDefault();
                cancelEdit();
              }
            }}
          />
        ) : (
          <h1
            aria-label={requirement.title}
            className="h-8 min-w-0 truncate text-[18px] leading-8 font-semibold tracking-tight"
            title={requirement.title}
          >
            {canWrite && !archived ? (
              <button
                type="button"
                aria-label="编辑需求名称"
                disabled={editDisabled}
                onClick={() => beginEdit('title')}
                className="group inline-flex h-8 max-w-full items-center gap-2 rounded-sm text-left hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none"
              >
                <span className="min-w-0 truncate">{requirement.title}</span>
                <Pencil
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
                />
              </button>
            ) : (
              requirement.title
            )}
          </h1>
        )}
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
                  disabled={attributeDisabled || actions.transitions.length === 0}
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
                  onClick={() =>
                    void run(
                      () =>
                        transitionRequirement(
                          tenantId,
                          projectId,
                          requirementId,
                          value,
                          requirement.version,
                          { idempotencyKey: crypto.randomUUID() },
                        ),
                      `拟将状态设为 ${requirementStatusLabels[value]}，尚未保存。`,
                    )
                  }
                >
                  <StatusBadge status={value} label={requirementStatusLabels[value]} />
                </DropdownMenuItem>
              ))}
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
              void run(
                () =>
                  moveRequirementIteration(
                    tenantId,
                    projectId,
                    requirementId,
                    value,
                    requirement.version,
                    crypto.randomUUID(),
                  ),
                `拟将迭代设为 ${value ? (currentIterationName ?? '所选迭代') : '未规划'}，尚未保存。`,
              );
            }}
          />
          {requirement.status === 'in_progress' && !requirement.iterationId && (
            <p className="text-xs text-destructive">待重新排期：当前实现中但未排入迭代。</p>
          )}
          <CopyForAiButton
            reference={{ tenantId, projectId, type: 'requirement', id: requirement.id }}
            successFeedback="button"
          />
          {(!editing || editing === 'title') && !archived && (
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={editDisabled}
                onClick={() => beginEdit('all')}
              >
                <Pencil data-icon="inline-start" />
                编辑需求
              </Button>
              {(canConfirm || canStart || canComplete) && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={<Button type="button" size="sm" disabled={attributeDisabled} />}
                  >
                    <Workflow data-icon="inline-start" />
                    推进需求
                    <ChevronDown data-icon="inline-end" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="min-w-36">
                    {canConfirm && (
                      <DropdownMenuItem
                        onClick={() =>
                          void run(
                            () =>
                              transitionRequirement(
                                tenantId,
                                projectId,
                                requirementId,
                                'confirmed',
                                requirement.version,
                                { idempotencyKey: crypto.randomUUID() },
                              ),
                            '确认需求未完成。',
                          )
                        }
                      >
                        <Check data-icon="inline-start" aria-hidden="true" />
                        确认需求
                      </DropdownMenuItem>
                    )}
                    {canStart && (
                      <DropdownMenuItem
                        onClick={() =>
                          void run(
                            () =>
                              transitionRequirement(
                                tenantId,
                                projectId,
                                requirementId,
                                'in_progress',
                                requirement.version,
                                { idempotencyKey: crypto.randomUUID() },
                              ),
                            '开始实现未完成。',
                          )
                        }
                      >
                        <CirclePlay data-icon="inline-start" aria-hidden="true" />
                        开始实现
                      </DropdownMenuItem>
                    )}
                    {canComplete && (
                      <DropdownMenuItem onClick={() => void complete()}>
                        <CheckCircle2 data-icon="inline-start" aria-hidden="true" />
                        标记完成
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {needsPlanning && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    if (!overview) {
                      const next = new URLSearchParams(params);
                      next.delete('tab');
                      void navigate({ search: next.toString(), hash: '#detail-iteration' });
                    } else document.getElementById('detail-iteration')?.focus();
                  }}
                >
                  排入迭代
                </Button>
              )}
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
                  variant="secondary"
                  size="sm"
                  onClick={() => setReopenOpen(true)}
                >
                  重开需求
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button variant="ghost" size="sm" disabled={attributeDisabled}>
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
                      disabled={
                        dirty ||
                        requirement.hasCloseSnapshot ||
                        (!canManage && requirement.createdBy.id !== userId)
                      }
                      onClick={() => setDeleteOpen(true)}
                    >
                      删除需求
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                  {requirement.hasCloseSnapshot && (
                    <p className="max-w-56 p-2 text-xs text-muted-foreground">
                      已进入关闭快照，不能删除，可改用取消。
                    </p>
                  )}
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
        {editing === 'all' && editControls}
        {error && (
          <Alert variant="destructive">
            <AlertTitle>操作未完成</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </header>
      <UnsavedNavigation
        dirty={dirty || saving}
        saving={saving}
        description={
          saving ? '请等待保存结果后再离开。' : '离开会丢失尚未保存的标题、描述和验收标准。'
        }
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
              <BreakdownButton
                tenantId={tenantId}
                projectId={projectId}
                requirementId={requirement.id}
                primary={
                  requirement.status === 'confirmed' &&
                  Boolean(taskCounts) &&
                  totalTasks === 0 &&
                  canBreakdown
                }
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
                  <Alert variant="destructive">
                    <AlertTitle>需求时间线加载失败</AlertTitle>
                    <AlertDescription>
                      <Button size="sm" variant="secondary" onClick={() => void history.refetch()}>
                        重新加载需求时间线
                      </Button>
                    </AlertDescription>
                  </Alert>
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
                  <CardTitle>需求概述</CardTitle>
                  {fieldEditButton('descriptionMd', '编辑需求概述')}
                </div>
                {(editing === 'all' || editing === 'descriptionMd') && (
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
              {editing === 'all' || editing === 'descriptionMd' ? (
                preview ? (
                  <MarkdownPreview
                    document={form.documents?.descriptionMd}
                    source={form.descriptionMd}
                  />
                ) : (
                  <MarkdownEditor
                    value={form.descriptionMd}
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
                <CardTitle>验收标准</CardTitle>
                {fieldEditButton('acceptanceCriteriaMd', '编辑验收标准')}
              </div>
              <CardDescription>描述期望结果、边界条件与可验证的完成条件。</CardDescription>
            </CardHeader>
            <CardContent>
              {editing === 'all' || editing === 'acceptanceCriteriaMd' ? (
                preview ? (
                  <MarkdownPreview
                    document={form.documents?.acceptanceCriteriaMd}
                    source={form.acceptanceCriteriaMd}
                  />
                ) : (
                  <MarkdownEditor
                    value={form.acceptanceCriteriaMd}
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
                )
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

          <DocumentCommentsCard
            hideHints
            tenantId={tenantId}
            projectId={projectId}
            documentType="requirement"
            documentId={requirementId}
            readOnly={archived}
          />
        </div>
      </RequirementWorkspace>
      {/* 完成确认：存在未完成任务时服务端返回 CONFIRMATION_REQUIRED。 */}
      <Dialog open={completionOpen} onOpenChange={setCompletionOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {summary.data &&
              summary.data.counts.todo +
                summary.data.counts.in_progress +
                summary.data.counts.blocked +
                summary.data.counts.done ===
                0
                ? '暂无有效关联任务'
                : '请核对关联任务与验收标准'}
            </DialogTitle>
            <DialogDescription>
              {summary.data
                ? `当前未完成 ${summary.data.counts.todo + summary.data.counts.in_progress + summary.data.counts.blocked} 项、已完成 ${summary.data.counts.done} 项、已取消 ${summary.data.counts.cancelled} 项。`
                : '任务统计暂不可用，请先查看关联任务核对。'}
              确认完成只改变需求状态，任务不会被自动完成或取消。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setCompletionOpen(false)}>
              返回处理任务
            </Button>
            <Button type="button" onClick={() => void confirmComplete()}>
              确认完成需求
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>取消需求</DialogTitle>
            <DialogDescription>
              取消后需求进入已取消状态，可重开为草案；关联任务不会被自动取消，仍可继续执行。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setCancelOpen(false)}>
              返回
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                setCancelOpen(false);
                void run(
                  () =>
                    cancelRequirement(
                      tenantId,
                      projectId,
                      requirementId,
                      requirement.version,
                      crypto.randomUUID(),
                    ),
                  '取消需求未完成，请重试。',
                );
              }}
            >
              确认取消需求
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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
                  void run(
                    () =>
                      reopenRequirement(
                        tenantId,
                        projectId,
                        requirementId,
                        target,
                        requirement.version,
                        crypto.randomUUID(),
                      ),
                    '重开需求未完成，请重试。',
                  );
                }}
              >
                重开为{requirementStatusLabels[target]}
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>删除需求</DialogTitle>
            <DialogDescription>
              删除后需求不可恢复；关联任务保留但解除关联。已进入关闭快照的需求不能删除，请改用取消。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setDeleteOpen(false)}>
              返回
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                setDeleteOpen(false);
                void run(
                  () =>
                    deleteRequirement(
                      tenantId,
                      projectId,
                      requirementId,
                      requirement.version,
                      crypto.randomUUID(),
                    ).then(() => requirement),
                  '删除需求未完成，请重试。',
                ).then((deleted) => {
                  if (deleted)
                    void navigate(
                      returnPath ?? paths.project(tenantId, projectId) + '/requirements',
                    );
                });
              }}
            >
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function RequirementDetailPage() {
  const { tenantId = '', projectId = '', requirementId = '' } = useParams();
  return (
    <WorkItemAttachmentMedia tenantId={tenantId} projectId={projectId}>
      <RequirementDetailPageBody key={`${tenantId}:${projectId}:${requirementId}`} />
    </WorkItemAttachmentMedia>
  );
}
