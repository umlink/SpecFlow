import { taskExecutionStatusValues as executionStates } from '@/lib/work-item-definitions';
import { TaskTechnicalPlanPanel } from './task-technical-plan-panel';
import type { RichDocuments } from '@/lib/rich-text';
import { useProjectAccess } from '@/features/projects';
import { ConflictReview } from '@/components/business/conflict-review';
import { CopyForAiButton } from '@/components/business/copy-for-ai-button';
import { FilterTrigger } from '@/components/common/filter-trigger';
import { useSearchParams } from 'react-router';
import { detailReturnPath } from '@/lib/detail-navigation';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { SubtaskPanel } from './subtask-panel';
import { ItemLabels } from '@/features/labels';
import { TaskTimeCard, taskEntriesAllQuery, timePolicyQuery } from '@/features/timesheets';
import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import {
  ArrowLeft,
  Clock,
  FileCode2,
  Eye,
  History,
  ListTree,
  MessageSquare,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Save,
  TriangleAlert,
  XIcon,
} from 'lucide-react';
import { StatusBadge } from '@/components/business/status-badge';
import { PriorityBadge } from '@/components/business/priority-badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { WorkItemAttachmentMedia } from '@/features/work-items/attachment-media';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useSession } from '@/lib/auth/session';
import { Textarea } from '@/components/ui/textarea';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { uploadAttachment } from '@/features/work-items/api';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { paths } from '@/lib/paths';
import { priorityLabels, ProjectMemberSearchSelect, projectQuery } from '@/features/projects';
import { projectIterationsQuery } from '@/features/iterations';
import { requirementDetailQuery } from '@/features/requirements';
import {
  attachTaskFiles,
  cancelTask,
  completeTask,
  deleteTask,
  reopenTask,
  transitionTask,
  updateTask,
  updateTaskFields,
} from './api';
import {
  cancelTaskReads,
  invalidateTaskScope,
  refreshTaskAssignment,
  refreshTaskDerivedViews,
  taskChildrenQuery,
  taskDetailQuery,
  taskHistoryQuery,
} from './queries';
import { TaskHistoryPanel } from './task-history-panel';
import { DocumentCommentsCard } from '@/features/work-items/comments-card';
import { DocumentAttachmentsCard } from '@/features/work-items/attachments-card';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { taskEstimateSchema } from './schemas';
import {
  TaskDetailControlsSlot,
  TaskDetailFooterSlot,
  TaskDetailTitleSlot,
} from './task-detail-header-slot';
import { documentAttachmentsQuery, documentCommentsQuery } from '@/features/work-items/queries';
import type { TaskDetail, TaskWriteResult, TaskPriority, TaskStatus } from './schemas';
import { syncTaskListWrite } from './task-list-cache';
import { TaskDetailSkeleton } from './task-detail-skeleton';

/**
 * The task detail body is a single flat column: card rings, fills and inner
 * padding are removed so sections read as one continuous document.
 */
const flatSections = [
  'flex min-w-0 w-full flex-col gap-4',
  '[&_[data-slot=card]]:rounded-none [&_[data-slot=card]]:bg-transparent [&_[data-slot=card]]:p-0 [&_[data-slot=card]]:ring-0',
  '[&_[data-slot=card-header]]:px-0 [&_[data-slot=card-content]]:px-0 [&_[data-slot=card-footer]]:px-0',
].join(' ');

type ExecutionState = (typeof executionStates)[number];
/** Web 展示层的状态操作集合；最终以服务端 B-05 校验为准。 */
function statusActions(status: TaskStatus): {
  transitions: ExecutionState[];
  canComplete: boolean;
  canCancel: boolean;
  canReopen: boolean;
} {
  if (status === 'done' || status === 'cancelled')
    return { transitions: [], canComplete: false, canCancel: false, canReopen: true };
  const transitions = executionStates.filter((value) => value !== status);
  return { transitions, canComplete: true, canCancel: true, canReopen: false };
}
function DetailError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col gap-4">
      <Alert variant="destructive">
        <AlertTitle>任务详情加载失败</AlertTitle>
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
        返回任务列表
      </Link>
    </div>
  );
}
function TaskDetailPageBody({
  taskIdOverride,
  onDirtyChange,
  onTaskMetaChange,
  tenantIdOverride,
  projectIdOverride,
  onDeleted,
}: {
  taskIdOverride?: string;
  tenantIdOverride?: string;
  projectIdOverride?: string;
  onDeleted?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onTaskMetaChange?: (meta: {
    title: string;
    code: string;
    requirementTitle?: string;
    iterationName?: string;
  }) => void;
}) {
  const {
    tenantId: routeTenantId = '',
    projectId: routeProjectId = '',
    taskId: routeTaskId = '',
  } = useParams();
  const tenantId = tenantIdOverride ?? routeTenantId;
  const projectId = projectIdOverride ?? routeProjectId;
  const taskId = taskIdOverride ?? routeTaskId;
  const [params] = useSearchParams();
  const returnPath = detailReturnPath(params.get('returnTo'), tenantId, projectId);
  const queryClient = useQueryClient();
  const { canManage, userId } = useProjectAccess(tenantId, projectId);
  const actionLock = useRef(false);
  const syncRevision = useRef(0);
  const [acting, setActing] = useState(false);
  const [conflict, setConflict] = useState(false);
  const navigate = useNavigate();
  const query = useQuery(taskDetailQuery(tenantId, projectId, taskId));
  const iterations = useQuery(projectIterationsQuery(tenantId, projectId));
  const project = useQuery(projectQuery(tenantId, projectId));
  // Kept above the early returns so hook order stays stable across renders.
  const relatedRequirement = useQuery({
    ...requirementDetailQuery(tenantId, projectId, query.data?.requirementId ?? ''),
    enabled: Boolean(query.data?.requirementId),
  });
  const [error, setError] = useState<string | null>(null);
  const [syncWarning, setSyncWarning] = useState<'detail' | 'derived' | null>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const [titleEditing, setTitleEditing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [preview, setPreview] = useState(false);
  const [blockedOpen, setBlockedOpen] = useState(false);
  const [blockedReason, setBlockedReason] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [form, setForm] = useState<{
    title: string;
    descriptionMd: string;
    documents?: RichDocuments;
  }>({ title: '', descriptionMd: '' });
  const [original, setOriginal] = useState<{
    title: string;
    descriptionMd: string;
    version: number;
    documents?: RichDocuments;
  }>({ title: '', descriptionMd: '', version: 0 });
  const [commentDirty, setCommentDirty] = useState(false);
  const [planDirty, setPlanDirty] = useState(false);
  // `null` falls back to the server value, so the input follows refreshes until edited.
  const [estimateInput, setEstimateInput] = useState<string | null>(null);
  useEffect(() => {
    onDirtyChange?.(
      planDirty ||
        commentDirty ||
        ((editing || titleEditing) &&
          (form.title !== original.title ||
            form.descriptionMd !== original.descriptionMd ||
            JSON.stringify(form.documents) !== JSON.stringify(original.documents))),
    );
  }, [editing, titleEditing, form, original, commentDirty, planDirty, onDirtyChange]);
  useEffect(() => {
    if (titleEditing) titleInputRef.current?.focus();
  }, [titleEditing]);
  const estimateHoursValue = query.data?.estimateHours ?? '';
  const estimateDraft = estimateInput ?? estimateHoursValue;
  const taskTitle = query.data?.title;
  const taskCode = query.data?.code;
  const requirementTitle = relatedRequirement.data?.title;
  const iterationName = (iterations.data?.items ?? []).find(
    (item) => item.id === query.data?.iterationId,
  )?.name;
  useEffect(() => {
    if (taskTitle && taskCode)
      onTaskMetaChange?.({ title: taskTitle, code: taskCode, requirementTitle, iterationName });
  }, [taskTitle, taskCode, requirementTitle, iterationName, onTaskMetaChange]);
  function message(cause: unknown, fallback: string): string {
    if (cause instanceof ApiError) {
      if (cause.code === serverErrorCodes.VERSION_CONFLICT)
        return '任务已被他人更新，请核对最新内容后重试。';
      if (cause.code === serverErrorCodes.TASK_ITERATION_MISMATCH)
        return '有需求任务的迭代跟随需求；请先在需求上调整迭代。';
      if (cause.code === serverErrorCodes.STATE_CONFLICT)
        return '当前状态不允许该操作；请先检查子任务。关联需求未重开时，请先重开需求对齐迭代归属，再继续本任务。';
      if (cause.code === serverErrorCodes.PROJECT_ARCHIVED)
        return '项目已归档；请先恢复项目再修改任务。';
      return cause.message || fallback;
    }
    return fallback;
  }
  // Status commands are idempotent by current-state checks, so each click may use a fresh key.
  async function run(
    action: () => Promise<TaskWriteResult>,
    fallback: string,
    reloadDetail = false,
  ): Promise<TaskWriteResult | null> {
    if (actionLock.current) return null;
    const revision = ++syncRevision.current;
    actionLock.current = true;
    setActing(true);
    setError(null);
    setSyncWarning(null);
    try {
      const updated = await action();
      await cancelTaskReads(queryClient, tenantId, projectId, taskId);
      const detailIsCurrent = syncTaskListWrite(queryClient, tenantId, projectId, updated);
      if (reloadDetail) {
        void reloadAssignment().catch(() => {
          if (syncRevision.current === revision) setSyncWarning('detail');
        });
        setConflict(false);
        return updated;
      }
      void invalidateTaskScope(queryClient, tenantId, projectId, taskId, {
        onDerivedError: () => setSyncWarning('derived'),
        detailIsCurrent,
      }).catch(() => setSyncWarning('derived'));
      setConflict(false);
      return updated;
    } catch (cause) {
      setConflict(cause instanceof ApiError && cause.code === serverErrorCodes.VERSION_CONFLICT);
      setError(message(cause, fallback));
      return null;
    } finally {
      actionLock.current = false;
      setActing(false);
    }
  }
  async function reloadAssignment(): Promise<void> {
    const latest = await refreshTaskAssignment(
      queryClient,
      tenantId,
      projectId,
      taskId,
      query.data?.parentTaskId,
    );
    syncTaskListWrite(queryClient, tenantId, projectId, {
      id: latest.id,
      version: latest.version,
      updatedAt: latest.updatedAt,
      assignee: latest.assignee,
    });
  }
  // A refresh failure must never turn a completed write into another submission.
  async function retrySync(): Promise<void> {
    const revision = ++syncRevision.current;
    try {
      if (syncWarning === 'detail') await reloadAssignment();
      else await refreshTaskDerivedViews(queryClient, tenantId, projectId);
      if (syncRevision.current === revision) setSyncWarning(null);
    } catch {
      // Keep the existing warning and retry only the failed read.
    }
  }
  if (query.isPending) return <TaskDetailSkeleton />;
  const detailRestricted =
    query.error instanceof ApiError && (query.error.status === 403 || query.error.status === 404);
  if (query.isError && (!query.data || syncWarning !== 'detail' || detailRestricted)) {
    let message = query.error instanceof ApiError ? query.error.message : '请稍后重试。';
    if (syncWarning === 'detail')
      message = '负责人已保存，但最新详情读取失败，请重新加载；无需再次提交。';
    return (
      <DetailError
        message={message}
        onRetry={() => {
          if (syncWarning === 'detail') void retrySync();
          else void query.refetch();
        }}
      />
    );
  }
  const task = query.data;
  if (!task) return <TaskDetailSkeleton />;
  const archived = project.data?.status === 'archived';
  const actions = statusActions(task.status);
  async function submitBlocked(): Promise<void> {
    if (!blockedReason.trim()) {
      setError('进入阻塞必须填写阻塞原因。');
      return;
    }
    const reason = blockedReason.trim();
    const updated = await run(
      () =>
        transitionTask(tenantId, projectId, taskId, 'blocked', task.version, {
          blockedReason: reason,
          idempotencyKey: crypto.randomUUID(),
        }),
      '状态变更未完成，请重试。',
    );
    if (updated) {
      setBlockedOpen(false);
      setBlockedReason('');
    }
  }
  async function submitEdit(): Promise<void> {
    if (!form.title.trim()) {
      setError('标题不能为空。');
      return;
    }
    const updated = await run(
      () => updateTask(tenantId, projectId, taskId, form, original.version, original),
      '保存任务未完成，请重试。',
    );
    if (updated) {
      setEditing(false);
      setTitleEditing(false);
      setPreview(false);
    }
  }
  function changeStatus(value: ExecutionState): void {
    if (!actions.transitions.includes(value)) return;
    if (value === 'blocked') {
      setBlockedReason('');
      setBlockedOpen(true);
      return;
    }
    void run(
      () =>
        transitionTask(tenantId, projectId, taskId, value, task.version, {
          idempotencyKey: crypto.randomUUID(),
        }),
      '状态变更未完成，请重试。',
    );
  }
  function changeAssignee(value: string | null): void {
    if (value === (task.assignee?.id ?? null)) return;
    void run(
      () => updateTaskFields(tenantId, projectId, taskId, { assigneeId: value }, task.version),
      '更新负责人未完成，请重试。',
      true,
    );
  }
  function changePriority(value: TaskPriority): void {
    if (value === task.priority) return;
    void run(
      () => updateTaskFields(tenantId, projectId, taskId, { priority: value }, task.version),
      '更新优先级未完成，请重试。',
    );
  }
  /** The estimate saves on blur; an empty value clears it. */
  async function saveEstimate(): Promise<void> {
    const value = estimateDraft.trim();
    if (value === (task.estimateHours ?? '')) return;
    const parsed = taskEstimateSchema.safeParse(value);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? '请检查输入。');
      return;
    }
    setError(null);
    const updated = await run(
      () =>
        updateTaskFields(
          tenantId,
          projectId,
          taskId,
          { estimateHours: parsed.data || null },
          task.version,
        ),
      '保存估算工时未完成，请重试。',
    );
    if (updated) setEstimateInput(null);
  }
  /** Title inline edit keeps the snapshot version taken when the editor opened. */
  function openTitleEdit(): void {
    setOriginal({
      title: task.title,
      descriptionMd: task.descriptionMd ?? '',
      documents: task.documents,
      version: task.version,
    });
    setForm({
      title: task.title,
      descriptionMd: task.descriptionMd ?? '',
      documents: task.documents,
    });
    setError(null);
    setTitleEditing(true);
  }
  function cancelTitleEdit(): void {
    setTitleEditing(false);
    setError(null);
  }
  return (
    <div className="flex min-w-0 w-full flex-col gap-4">
      {conflict &&
        (editing || titleEditing ? (
          <ConflictReview
            draft={`标题：${form.title}\n\n描述：\n${form.descriptionMd}`}
            load={async () => {
              const next = await query.refetch();
              if (!next.data || next.isError) throw new Error('Latest task unavailable');
              return {
                version: next.data.version,
                content: `标题：${next.data.title}\n\n描述：\n${next.data.descriptionMd ?? ''}`,
              };
            }}
            onReviewed={(version) => {
              setOriginal((old) => ({ ...old, version }));
              setConflict(false);
              setError(null);
            }}
          />
        ) : (
          <Button
            variant="secondary"
            onClick={() => {
              void query.refetch().then((next) => {
                if (!next.isError) {
                  setConflict(false);
                  setError(null);
                }
              });
            }}
          >
            加载最新任务
          </Button>
        ))}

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
                  '[data-unsaved-navigation-confirmation], [data-task-detail-navigation]',
                )
              )
                return;
              if (acting || archived || actionLock.current || conflict) return;
              if (form.title.trim() === original.title) setTitleEditing(false);
              else void submitEdit();
            }}
          >
            <Input
              ref={titleInputRef}
              aria-label="任务标题"
              className="h-8 text-[18px] font-semibold md:text-[18px]"
              disabled={acting || archived}
              maxLength={200}
              value={form.title}
              onChange={(event) =>
                setForm((previous) => ({ ...previous, title: event.target.value }))
              }
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void submitEdit();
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
              disabled={acting || archived}
              onClick={() => void submitEdit()}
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
            title="点击编辑标题"
            disabled={acting || archived}
            className="block h-8 min-w-0 w-full truncate rounded-sm text-left text-[18px] leading-8 font-semibold hover:underline"
            onClick={openTitleEdit}
          >
            {task.title}
          </button>
        )}
      </TaskDetailTitleSlot>
      <TaskDetailControlsSlot>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <ProjectMemberSearchSelect
            tenantId={tenantId}
            projectId={projectId}
            mode="assign"
            value={task.assignee?.id ?? ''}
            selectedLabel={task.assignee?.displayName}
            disabled={acting || archived}
            onChange={changeAssignee}
          />
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <FilterTrigger
                  type="button"
                  aria-label="状态（执行态互转）"
                  disabled={acting || archived || actions.transitions.length === 0}
                />
              }
            >
              <StatusBadge status={task.status} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {actions.transitions.map((value) => (
                <DropdownMenuItem key={value} onClick={() => changeStatus(value)}>
                  <StatusBadge status={value} />
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <FilterTrigger type="button" aria-label="优先级" disabled={acting || archived} />
              }
            >
              <PriorityBadge priority={task.priority} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {Object.keys(priorityLabels).map((value) => (
                <DropdownMenuItem key={value} onClick={() => changePriority(value as TaskPriority)}>
                  <PriorityBadge priority={value} />
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <span className="flex items-center gap-1.5">
            <span className="text-xs text-muted-foreground">截止日期</span>
            <Input
              type="date"
              aria-label="截止日期"
              className="h-7 w-[114px] rounded-[min(var(--radius-md),12px)] border-0 bg-secondary px-2.5 py-0 text-[13px] shadow-none md:text-[13px] dark:bg-secondary"
              value={task.dueDate ?? ''}
              disabled={acting || archived}
              onChange={(event) => {
                const value = event.target.value;
                if (value === (task.dueDate ?? '')) return;
                void run(
                  () =>
                    updateTaskFields(
                      tenantId,
                      projectId,
                      taskId,
                      { dueDate: value || null },
                      task.version,
                    ),
                  '保存截止日期未完成，请重试。',
                );
              }}
            />
          </span>
          <span className="flex items-center gap-1.5">
            <span className="text-xs text-muted-foreground">计划工时</span>
            <Input
              aria-label="计划工时"
              className="h-7 w-16 rounded-[min(var(--radius-md),12px)] border-0 bg-secondary px-2.5 py-0 text-[13px] shadow-none md:text-[13px] dark:bg-secondary"
              inputMode="decimal"
              placeholder="可留空"
              value={estimateDraft}
              disabled={acting || archived}
              onChange={(event) => setEstimateInput(event.target.value)}
              onBlur={() => void saveEstimate()}
            />
          </span>
          <CopyForAiButton
            successFeedback="button"
            reference={{
              tenantId,
              projectId,
              type: 'task',
              id: task.id,
            }}
          />
          {actions.canComplete && (
            <Button
              disabled={acting}
              type="button"
              size="sm"
              onClick={() =>
                void run(
                  () =>
                    completeTask(tenantId, projectId, taskId, task.version, crypto.randomUUID()),
                  '标记完成未完成，请重试。',
                )
              }
            >
              标记完成
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button type="button" variant="ghost" size="sm" disabled={acting} />}
            >
              更多
              <MoreHorizontal data-icon="inline-end" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {actions.canReopen && (
                <DropdownMenuItem onClick={() => setReopenOpen(true)}>重开任务</DropdownMenuItem>
              )}
              {actions.canCancel && (
                <DropdownMenuItem variant="destructive" onClick={() => setCancelOpen(true)}>
                  取消任务
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                variant="destructive"
                disabled={
                  acting ||
                  archived ||
                  editing ||
                  titleEditing ||
                  commentDirty ||
                  task.hasCloseSnapshot ||
                  (!canManage && task.createdBy.id !== userId)
                }
                title={
                  task.hasCloseSnapshot ? '已进入关闭快照的任务不能删除，请改用取消。' : undefined
                }
                onClick={() => setDeleteOpen(true)}
              >
                删除任务
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </TaskDetailControlsSlot>
      {(archived || error || syncWarning) && (
        <header className="flex flex-col gap-3">
          {archived && (
            <Alert>
              <AlertTitle>项目已归档</AlertTitle>
              <AlertDescription>业务内容只读；如需修改请先恢复项目。</AlertDescription>
            </Alert>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertTitle>操作未完成</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          {syncWarning && (
            <Alert>
              <AlertTitle>
                {syncWarning === 'detail' ? '任务详情未同步' : '概览数据未同步'}
              </AlertTitle>
              <AlertDescription className="flex flex-wrap items-center gap-2">
                <span>
                  {syncWarning === 'detail'
                    ? '负责人已保存，但最新详情读取失败；请重新同步，无需再次提交。'
                    : '任务本身已保存；工作台、概览与风险视图刷新失败，可能暂时显示旧值。'}
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void retrySync()}
                >
                  重新同步
                </Button>
              </AlertDescription>
            </Alert>
          )}
        </header>
      )}
      <div className={flatSections}>
        {task.status === 'blocked' && task.blockedReason && !editing && (
          <p className="flex items-start gap-1.5 text-sm text-destructive">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 whitespace-pre-wrap break-words">
              <span className="font-semibold">阻塞原因：</span>
              {task.blockedReason}
            </span>
          </p>
        )}
        <div className="rounded-lg bg-muted/60 p-4">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-3">
                <CardTitle>任务详情</CardTitle>
                {editing ? (
                  <div className="flex items-center gap-1">
                    <Button
                      disabled={acting}
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-pressed={preview}
                      onClick={() => setPreview((value) => !value)}
                    >
                      <Eye data-icon="inline-start" />
                      {preview ? '继续编辑' : '预览'}
                    </Button>
                    <Button
                      disabled={acting || archived}
                      type="button"
                      size="sm"
                      onClick={() => void submitEdit()}
                    >
                      <Save data-icon="inline-start" />
                      保存
                    </Button>
                    <Button
                      disabled={acting}
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setEditing(false);
                        setPreview(false);
                        setError(null);
                      }}
                    >
                      取消
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="编辑描述"
                    title="编辑描述"
                    disabled={acting || archived}
                    onClick={() => {
                      setOriginal({
                        title: task.title,
                        descriptionMd: task.descriptionMd ?? '',
                        documents: task.documents,
                        version: task.version,
                      });
                      setForm({
                        title: task.title,
                        descriptionMd: task.descriptionMd ?? '',
                        documents: task.documents,
                      });
                      setEditing(true);
                    }}
                  >
                    <Pencil />
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {editing ? (
                preview ? (
                  <MarkdownPreview
                    document={form.documents?.descriptionMd}
                    source={form.descriptionMd}
                  />
                ) : (
                  <MarkdownEditor
                    value={form.descriptionMd}
                    document={form.documents?.descriptionMd}
                    onChange={(next, document) =>
                      setForm((previous) => ({
                        ...previous,
                        descriptionMd: next,
                        documents: { ...previous.documents, descriptionMd: document },
                      }))
                    }
                    ariaLabel="任务描述"
                    uploadFile={(file) => uploadAttachment(tenantId, projectId, file)}
                    height={320}
                  />
                )
              ) : task.descriptionMd?.trim() ? (
                <MarkdownPreview
                  document={task.documents?.descriptionMd}
                  source={task.descriptionMd}
                />
              ) : (
                <p className="text-sm text-muted-foreground">暂无描述。</p>
              )}
            </CardContent>
          </Card>
        </div>
        <TaskDetailTabs
          tenantId={tenantId}
          projectId={projectId}
          task={task}
          archived={archived}
          acting={acting}
          onCommentDirty={setCommentDirty}
          onPlanDirty={setPlanDirty}
          onAttachmentsChanged={() => invalidateTaskScope(queryClient, tenantId, projectId, taskId)}
          onAttach={async (mountIds) => {
            const updated = await attachTaskFiles(
              tenantId,
              projectId,
              taskId,
              mountIds,
              task.version,
            );
            await cancelTaskReads(queryClient, tenantId, projectId, taskId);
            syncTaskListWrite(queryClient, tenantId, projectId, updated);
          }}
        />
      </div>
      {/* 进入阻塞：B-05 要求必填阻塞原因。 */}
      <Dialog open={blockedOpen} onOpenChange={setBlockedOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>转入阻塞</DialogTitle>
            <DialogDescription>请填写阻塞原因；离开阻塞后原因保留为历史。</DialogDescription>
          </DialogHeader>
          <Textarea
            disabled={acting || archived}
            value={blockedReason}
            onChange={(event) => setBlockedReason(event.target.value)}
            rows={3}
            aria-label="阻塞原因"
            placeholder="什么阻塞了这项任务？"
          />
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button
              disabled={acting}
              type="button"
              variant="secondary"
              onClick={() => setBlockedOpen(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              disabled={acting || !blockedReason.trim()}
              onClick={() => void submitBlocked()}
            >
              确认转入阻塞
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>取消任务</DialogTitle>
            <DialogDescription>
              取消后任务进入已取消状态，保留工时与状态历史，不进入完成率统计；可重开到待办。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              disabled={acting}
              type="button"
              variant="secondary"
              onClick={() => setCancelOpen(false)}
            >
              返回
            </Button>
            <Button
              disabled={acting}
              type="button"
              variant="destructive"
              onClick={() => {
                setCancelOpen(false);
                void run(
                  () => cancelTask(tenantId, projectId, taskId, task.version, crypto.randomUUID()),
                  '取消任务未完成，请重试。',
                );
              }}
            >
              确认取消任务
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={reopenOpen} onOpenChange={setReopenOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>重开任务</DialogTitle>
            <DialogDescription>
              任务将重开为待办；重开不改变需求状态。关联需求仍属已完成迭代时会失败，请先重开需求。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              disabled={acting}
              type="button"
              variant="secondary"
              onClick={() => setReopenOpen(false)}
            >
              返回
            </Button>
            <Button
              disabled={acting}
              type="button"
              onClick={() => {
                setReopenOpen(false);
                void run(
                  () => reopenTask(tenantId, projectId, taskId, task.version, crypto.randomUUID()),
                  '重开任务未完成，请重试。',
                );
              }}
            >
              确认重开为待办
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>删除任务</DialogTitle>
            <DialogDescription>
              删除后任务不可恢复。已进入关闭快照的任务不能删除，请改用取消。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              disabled={acting}
              type="button"
              variant="secondary"
              onClick={() => setDeleteOpen(false)}
            >
              返回
            </Button>
            <Button
              disabled={acting}
              type="button"
              variant="destructive"
              onClick={() => {
                setDeleteOpen(false);
                void run(
                  () =>
                    deleteTask(tenantId, projectId, taskId, task.version, crypto.randomUUID()).then(
                      () => task,
                    ),
                  '删除任务未完成，请重试。',
                ).then((deleted) => {
                  if (deleted) {
                    if (onDeleted) onDeleted();
                    else void navigate(returnPath ?? paths.tasks(tenantId, projectId));
                  }
                });
              }}
            >
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <TaskDetailFooterSlot>
        <TaskDetailFooter
          tenantId={tenantId}
          projectId={projectId}
          task={task}
          acting={acting}
          archived={archived}
        />
      </TaskDetailFooterSlot>
    </div>
  );
}
/**
 * Every panel stays mounted so all queries start together; tab counts reuse
 * the same query keys as the panels and therefore add no extra requests.
 */
function TaskDetailTabs({
  tenantId,
  projectId,
  task,
  archived,
  acting,
  onCommentDirty,
  onPlanDirty,
  onAttachmentsChanged,
  onAttach,
}: {
  tenantId: string;
  projectId: string;
  task: TaskDetail;
  archived: boolean;
  acting: boolean;
  onCommentDirty: (dirty: boolean) => void;
  onPlanDirty: (dirty: boolean) => void;
  onAttachmentsChanged: () => Promise<unknown>;
  onAttach: (mountIds: string[]) => Promise<unknown>;
}) {
  const session = useSession();
  const policy = useQuery(timePolicyQuery(tenantId, projectId));
  const subtasks = useQuery({
    ...taskChildrenQuery(tenantId, projectId, task.id),
    enabled: !task.parentTaskId,
  });
  const comments = useInfiniteQuery(documentCommentsQuery(tenantId, projectId, 'task', task.id));
  const attachments = useQuery(documentAttachmentsQuery(tenantId, projectId, 'task', task.id));
  const history = useInfiniteQuery(taskHistoryQuery(tenantId, projectId, task.id));
  const userId = session.user?.id;
  const timeEntries = useInfiniteQuery({
    ...taskEntriesAllQuery(tenantId, projectId, {
      startDate: task.createdAt.slice(0, 10),
      endDate: policy.data?.today ?? task.createdAt.slice(0, 10),
      taskId: task.id,
      userId,
    }),
    enabled: Boolean(userId && policy.data?.today),
  });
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
          <TabsTrigger value="technical-plan">
            <FileCode2 data-icon="inline-start" />
            技术方案
          </TabsTrigger>
          <TabsTrigger value="subtasks">
            <ListTree data-icon="inline-start" />
            子任务 {count(task.parentTaskId ? undefined : subtasks.data?.total)}
          </TabsTrigger>
          <TabsTrigger value="time">
            <Clock data-icon="inline-start" />
            工时明细 {count(timeEntries.data?.pages[0]?.total)}
          </TabsTrigger>
          <TabsTrigger value="attachments">
            <Paperclip data-icon="inline-start" />
            附件 {count(attachments.data?.items.length)}
          </TabsTrigger>
          <TabsTrigger value="history">
            <History data-icon="inline-start" />
            变更记录 {count(history.data?.pages[0]?.total)}
          </TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="technical-plan" keepMounted className="min-h-[360px]">
        <TaskTechnicalPlanPanel
          tenantId={tenantId}
          projectId={projectId}
          taskId={task.id}
          readOnly={archived || acting || task.status === 'done' || task.status === 'cancelled'}
          onDirtyChange={onPlanDirty}
        />
      </TabsContent>
      <TabsContent value="comments" keepMounted className="min-h-[360px]">
        <DocumentCommentsCard
          tenantId={tenantId}
          projectId={projectId}
          documentType="task"
          documentId={task.id}
          onDirtyChange={onCommentDirty}
          readOnly={archived}
          hideHints
        />
      </TabsContent>
      <TabsContent value="subtasks" keepMounted className="min-h-[360px]">
        <SubtaskPanel
          key={`${tenantId}:${projectId}:${task.id}`}
          tenantId={tenantId}
          projectId={projectId}
          parent={task}
          archived={archived}
          hideHints
        />
      </TabsContent>
      <TabsContent value="time" keepMounted className="min-h-[360px]">
        <TaskTimeCard
          tenantId={tenantId}
          projectId={projectId}
          taskId={task.id}
          startDate={task.createdAt.slice(0, 10)}
        />
      </TabsContent>
      <TabsContent value="attachments" keepMounted className="min-h-[360px]">
        <DocumentAttachmentsCard
          tenantId={tenantId}
          projectId={projectId}
          documentType="task"
          documentId={task.id}
          entityLabel="任务"
          version={task.version}
          onChanged={onAttachmentsChanged}
          disabled={acting || archived}
          onAttach={onAttach}
          hideHints
          iconActions
        />
      </TabsContent>
      <TabsContent value="history" keepMounted className="min-h-[360px]">
        <TaskHistoryPanel tenantId={tenantId} projectId={projectId} taskId={task.id} />
      </TabsContent>
    </Tabs>
  );
}
/** Fixed task summary row: labels plus counts, reusing the existing queries. */
function TaskDetailFooter({
  tenantId,
  projectId,
  task,
  acting,
  archived,
}: {
  tenantId: string;
  projectId: string;
  task: TaskDetail;
  acting: boolean;
  archived: boolean;
}) {
  const queryClient = useQueryClient();
  const subtasks = useQuery({
    ...taskChildrenQuery(tenantId, projectId, task.id),
    enabled: !task.parentTaskId,
  });
  const comments = useInfiniteQuery(documentCommentsQuery(tenantId, projectId, 'task', task.id));
  const attachments = useQuery(documentAttachmentsQuery(tenantId, projectId, 'task', task.id));
  const isParent = !task.parentTaskId;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-xs">
      <ItemLabels
        key={`${task.id}/${task.version}`}
        tenantId={tenantId}
        projectId={projectId}
        labels={task.labels ?? []}
        disabled={acting || archived}
        onSave={async (labelIds) => {
          const updated = await updateTaskFields(
            tenantId,
            projectId,
            task.id,
            { labelIds },
            task.version,
          );
          await cancelTaskReads(queryClient, tenantId, projectId, task.id);
          const detailIsCurrent = syncTaskListWrite(queryClient, tenantId, projectId, updated);
          void invalidateTaskScope(queryClient, tenantId, projectId, task.id, {
            detailIsCurrent,
          }).catch(() => undefined);
        }}
      />
      <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
        <span>
          子任务{' '}
          <strong className="font-bold text-foreground">
            {isParent ? (subtasks.data?.total ?? 0) : '—'}
          </strong>
        </span>
        <span>
          计划工时{' '}
          <strong className="font-bold text-foreground">
            {task.estimateHours ? `${task.estimateHours}h` : '—'}
          </strong>
        </span>
        <span>
          实际工时{' '}
          <strong className="font-bold text-foreground">
            {isParent ? `${subtasks.data?.parentActualHours ?? '0.00'}h` : '—'}
          </strong>
        </span>
        <span>
          评论{' '}
          <strong className="font-bold text-foreground">
            {comments.data?.pages[0]?.total ?? 0}
          </strong>
        </span>
        <span>
          附件{' '}
          <strong className="font-bold text-foreground">
            {attachments.data?.items.length ?? 0}
          </strong>
        </span>
      </div>
    </div>
  );
}
export function TaskDetailPage() {
  const { tenantId = '', projectId = '', taskId = '' } = useParams();
  const [dirty, setDirty] = useState(false);
  return (
    <WorkItemAttachmentMedia tenantId={tenantId} projectId={projectId}>
      <UnsavedNavigation dirty={dirty} />
      <TaskDetailPageBody key={`${tenantId}:${projectId}:${taskId}`} onDirtyChange={setDirty} />
    </WorkItemAttachmentMedia>
  );
}

/** Shared editable detail; the host validates the target project before mounting. */
export function TaskDetailContent({
  tenantId,
  projectId,
  taskId,
  onDirtyChange,
  onTaskMetaChange,
  onDeleted,
}: {
  tenantId: string;
  projectId: string;
  taskId: string;
  onDirtyChange: (dirty: boolean) => void;
  onTaskMetaChange?: (meta: {
    title: string;
    code: string;
    requirementTitle?: string;
    iterationName?: string;
  }) => void;
  onDeleted: () => void;
}) {
  return (
    <WorkItemAttachmentMedia tenantId={tenantId} projectId={projectId}>
      <TaskDetailPageBody
        tenantIdOverride={tenantId}
        projectIdOverride={projectId}
        taskIdOverride={taskId}
        onDirtyChange={onDirtyChange}
        onTaskMetaChange={onTaskMetaChange}
        onDeleted={onDeleted}
      />
    </WorkItemAttachmentMedia>
  );
}
