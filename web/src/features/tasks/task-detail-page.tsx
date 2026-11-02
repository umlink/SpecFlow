import { useProjectAccess } from '@/features/projects';
import { ConflictReview } from '@/components/business/conflict-review';
import { CopyForAiButton } from '@/components/business/copy-for-ai-button';
import { useSearchParams } from 'react-router';
import { detailReturnPath } from '@/lib/detail-navigation';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { SubtaskPanel } from './subtask-panel';
import { ItemLabels } from '@/features/labels';
import { TaskTimeCard } from '@/features/timesheets';
import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, Eye, Pencil, Save } from 'lucide-react';
import { StatusBadge, StatusIcon } from '@/components/business/status-badge';
import { PriorityBadge } from '@/components/business/priority-badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { WorkItemAttachmentMedia } from '@/features/work-items/attachment-media';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { uploadAttachment } from '@/features/work-items/api';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { paths } from '@/lib/paths';
import {
  priorityLabels,
  projectCandidatesQuery,
  projectQuery,
  requirementStatusLabels,
  taskStatusLabels,
} from '@/features/projects';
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
import { invalidateTaskScope, taskDetailQuery, taskHistoryQuery } from './queries';
import { DocumentCommentsCard } from '@/features/work-items/comments-card';
import { DocumentAttachmentsCard } from '@/features/work-items/attachments-card';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { taskPropertiesSchema } from './schemas';
import type { TaskDetail, TaskStatus } from './schemas';

function DetailSkeleton() {
  return (
    <div role="status" aria-label="正在加载任务详情" className="flex flex-col gap-6">
      <Skeleton className="h-10 w-2/3" />
      <Skeleton className="h-40 rounded-xl" />
      <Skeleton className="h-64 rounded-xl" />
      <span className="sr-only">正在加载任务详情</span>
    </div>
  );
}
const executionStates = ['todo', 'in_progress', 'blocked'] as const;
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
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            重新加载
          </Button>
        </AlertDescription>
      </Alert>
      <Link
        to=".."
        relative="path"
        className={buttonVariants({ variant: 'outline', size: 'sm', className: 'w-fit' })}
      >
        <ArrowLeft data-icon="inline-start" />
        返回任务列表
      </Link>
    </div>
  );
}
/** Keep dirty scheduling input and its original version across background refreshes. */
function ScheduleFields({
  task,
  archived,
  onSubmit,
  submitting,
  onDirtyChange,
}: {
  task: TaskDetail;
  archived: boolean;
  onSubmit: (
    values: { estimateHours: string; dueDate: string },
    version: number,
  ) => Promise<TaskDetail | null>;
  submitting: boolean;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [baseline, setBaseline] = useState(task);
  const [estimateHours, setEstimateHours] = useState(task.estimateHours ?? '');
  const [dueDate, setDueDate] = useState(task.dueDate ?? '');
  const dirty =
    estimateHours !== (baseline.estimateHours ?? '') || dueDate !== (baseline.dueDate ?? '');
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  // Adopt a new server snapshot only for a pristine form; dirty inputs keep
  // their original version. The guarded render update avoids an effect reset.
  if (!dirty && baseline.version !== task.version) {
    setBaseline(task);
    setEstimateHours(task.estimateHours ?? '');
    setDueDate(task.dueDate ?? '');
  }
  const [error, setError] = useState<string | null>(null);
  async function save(): Promise<void> {
    const parsed = taskPropertiesSchema.safeParse({ estimateHours, dueDate });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? '请检查输入。');
      return;
    }
    setError(null);
    const updated = await onSubmit(parsed.data, baseline.version);
    if (updated) {
      setBaseline(updated);
      setEstimateHours(updated.estimateHours ?? '');
      setDueDate(updated.dueDate ?? '');
    }
  }
  return (
    <div className="flex flex-col gap-3">
      <Field data-invalid={Boolean(error)}>
        <FieldLabel htmlFor="detail-estimate">估算工时（小时）</FieldLabel>
        <Input
          id="detail-estimate"
          value={estimateHours}
          disabled={archived}
          inputMode="decimal"
          placeholder="可留空"
          aria-invalid={Boolean(error)}
          onChange={(event) => setEstimateHours(event.target.value)}
        />
        {error && <FieldError errors={[{ message: error }]} />}
      </Field>
      <Field>
        <FieldLabel htmlFor="detail-due">截止日期</FieldLabel>
        <Input
          id="detail-due"
          type="date"
          value={dueDate}
          disabled={archived}
          onChange={(event) => setDueDate(event.target.value)}
        />
      </Field>
      {dirty && task.version !== baseline.version && (
        <>
          <p className="text-xs text-muted-foreground">
            服务端内容已更新，本次排期输入和原版本已保留。
          </p>
          <Button
            type="button"
            variant="ghost"
            disabled={submitting}
            onClick={() => {
              setBaseline(task);
              setEstimateHours(task.estimateHours ?? '');
              setDueDate(task.dueDate ?? '');
            }}
          >
            放弃排期输入并使用服务端值
          </Button>
        </>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-fit"
        disabled={archived || submitting}
        onClick={() => void save()}
      >
        保存工时与截止
      </Button>
    </div>
  );
}
function TaskDetailPageBody({
  taskIdOverride,
  onDirtyChange,
  tenantIdOverride,
  projectIdOverride,
  onDeleted,
}: {
  taskIdOverride?: string;
  tenantIdOverride?: string;
  projectIdOverride?: string;
  onDeleted?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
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
  const [acting, setActing] = useState(false);
  const [conflict, setConflict] = useState(false);
  const navigate = useNavigate();
  const query = useQuery(taskDetailQuery(tenantId, projectId, taskId));
  const history = useInfiniteQuery(taskHistoryQuery(tenantId, projectId, taskId));
  const iterations = useQuery(projectIterationsQuery(tenantId, projectId));
  const project = useQuery(projectQuery(tenantId, projectId));
  // Kept above the early returns so hook order stays stable across renders.
  const relatedRequirement = useQuery({
    ...requirementDetailQuery(tenantId, projectId, query.data?.requirementId ?? ''),
    enabled: Boolean(query.data?.requirementId),
  });
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [preview, setPreview] = useState(false);
  const [blockedOpen, setBlockedOpen] = useState(false);
  const [blockedReason, setBlockedReason] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [form, setForm] = useState({ title: '', descriptionMd: '' });
  const [original, setOriginal] = useState({ title: '', descriptionMd: '', version: 0 });
  const [commentDirty, setCommentDirty] = useState(false);
  const [scheduleDirty, setScheduleDirty] = useState(false);
  useEffect(() => {
    onDirtyChange?.(
      commentDirty ||
        scheduleDirty ||
        (editing &&
          (form.title !== original.title || form.descriptionMd !== original.descriptionMd)),
    );
  }, [editing, form, original, commentDirty, scheduleDirty, onDirtyChange]);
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
    action: () => Promise<TaskDetail>,
    fallback: string,
  ): Promise<TaskDetail | null> {
    if (actionLock.current) return null;
    actionLock.current = true;
    setActing(true);
    setError(null);
    try {
      const updated = await action();
      await invalidateTaskScope(queryClient, tenantId, projectId, taskId);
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
  if (query.isPending) return <DetailSkeleton />;
  if (query.isError)
    return (
      <DetailError
        message={query.error instanceof ApiError ? query.error.message : '请稍后重试。'}
        onRetry={() => void query.refetch()}
      />
    );
  const task = query.data;
  const archived = project.data?.status === 'archived';
  const actions = statusActions(task.status);
  const openIterations = (iterations.data?.items ?? []).filter(
    (item) => item.status === 'planned' || item.status === 'active',
  );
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
      () => updateTask(tenantId, projectId, taskId, form, original.version),
      '保存任务未完成，请重试。',
    );
    if (updated) {
      setEditing(false);
      setPreview(false);
    }
  }
  return (
    <div className="flex min-w-0 w-full flex-col gap-6">
      {conflict &&
        (editing ? (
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
            variant="outline"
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

      <nav aria-label="面包屑" className="flex items-center gap-2 text-xs text-muted-foreground">
        <Link
          to={
            !taskIdOverride && returnPath
              ? returnPath
              : paths.project(tenantId, projectId) + '/tasks'
          }
          className="hover:text-foreground"
        >
          {!taskIdOverride && returnPath
            ? returnPath.startsWith(paths.workbench(tenantId))
              ? '返回工作台'
              : '返回来源'
            : '任务'}
        </Link>
        <span aria-hidden="true">/</span>
        <span className="font-mono">{task.code}</span>
      </nav>
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="font-mono">
            {task.code}
          </Badge>
          <StatusBadge status={task.status} />
          <PriorityBadge priority={task.priority} />
          {task.hasCloseSnapshot && <Badge variant="secondary">曾入关闭快照</Badge>}
          <CopyForAiButton
            reference={{
              tenantId,
              projectId,
              type: 'task',
              id: task.id,
            }}
          />
        </div>
        {editing ? (
          <Input
            disabled={acting || archived}
            value={form.title}
            onChange={(event) =>
              setForm((previous) => ({ ...previous, title: event.target.value }))
            }
            aria-label="任务标题"
            maxLength={200}
          />
        ) : (
          <h1 className="break-words text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">
            {task.title}
          </h1>
        )}
        {archived && (
          <Alert>
            <AlertTitle>项目已归档</AlertTitle>
            <AlertDescription>业务内容只读；如需修改请先恢复项目。</AlertDescription>
          </Alert>
        )}
        {task.status === 'blocked' && task.blockedReason && !editing && (
          <Alert>
            <AlertTitle>阻塞原因</AlertTitle>
            <AlertDescription>{task.blockedReason}</AlertDescription>
          </Alert>
        )}
        {!editing && !archived && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              disabled={acting}
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setOriginal({
                  title: task.title,
                  descriptionMd: task.descriptionMd ?? '',
                  version: task.version,
                });
                setForm({ title: task.title, descriptionMd: task.descriptionMd ?? '' });
                setEditing(true);
              }}
            >
              <Pencil data-icon="inline-start" />
              编辑标题与描述
            </Button>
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
            {actions.canReopen && (
              <Button
                disabled={acting}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setReopenOpen(true)}
              >
                重开任务
              </Button>
            )}
            {actions.canCancel && (
              <Button
                disabled={acting}
                type="button"
                variant="ghost"
                size="sm"
                className="text-destructive hover:text-destructive"
                onClick={() => setCancelOpen(true)}
              >
                取消任务
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-destructive hover:text-destructive"
              disabled={
                acting ||
                archived ||
                editing ||
                commentDirty ||
                scheduleDirty ||
                task.hasCloseSnapshot ||
                (!canManage && task.createdBy.id !== userId)
              }
              title={
                task.hasCloseSnapshot ? '已进入关闭快照的任务不能删除，请改用取消。' : undefined
              }
              onClick={() => setDeleteOpen(true)}
            >
              删除任务
            </Button>
          </div>
        )}
        {editing && (
          <div className="flex gap-2">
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
              variant="outline"
              size="sm"
              onClick={() => {
                setEditing(false);
                setPreview(false);
                setError(null);
              }}
            >
              取消编辑
            </Button>
          </div>
        )}
        {error && (
          <Alert variant="destructive">
            <AlertTitle>操作未完成</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </header>
      <ItemLabels
        key={`${task.id}/${task.version}`}
        tenantId={tenantId}
        projectId={projectId}
        labels={task.labels ?? []}
        disabled={acting || archived}
        onSave={async (labelIds) => {
          await updateTaskFields(tenantId, projectId, task.id, { labelIds }, task.version);
          await invalidateTaskScope(queryClient, tenantId, projectId, task.id);
        }}
      />
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-3">
                <CardTitle>描述</CardTitle>
                {editing && (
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
                )}
              </div>
              <CardDescription>Markdown 格式；脚本与原始 HTML 会被转义。</CardDescription>
            </CardHeader>
            <CardContent>
              {editing ? (
                preview ? (
                  <MarkdownPreview source={form.descriptionMd} />
                ) : (
                  <MarkdownEditor
                    value={form.descriptionMd}
                    onChange={(next) =>
                      setForm((previous) => ({ ...previous, descriptionMd: next }))
                    }
                    ariaLabel="任务描述"
                    uploadFile={(file) => uploadAttachment(tenantId, projectId, file)}
                    height={320}
                  />
                )
              ) : task.descriptionMd?.trim() ? (
                <MarkdownPreview source={task.descriptionMd} />
              ) : (
                <p className="text-sm text-muted-foreground">暂无描述。</p>
              )}
            </CardContent>
          </Card>
          <TaskTimeCard tenantId={tenantId} projectId={projectId} taskId={taskId} />
          <DocumentCommentsCard
            tenantId={tenantId}
            projectId={projectId}
            documentType="task"
            documentId={taskId}
            onDirtyChange={setCommentDirty}
            readOnly={archived}
          />
          <SubtaskPanel
            key={`${tenantId}:${projectId}:${task.id}`}
            tenantId={tenantId}
            projectId={projectId}
            parent={task}
            archived={archived}
          />
          <DocumentAttachmentsCard
            tenantId={tenantId}
            projectId={projectId}
            documentType="task"
            documentId={taskId}
            entityLabel="任务"
            version={task.version}
            onChanged={() => invalidateTaskScope(queryClient, tenantId, projectId, taskId)}
            disabled={acting || archived}
            onAttach={(mountIds) =>
              attachTaskFiles(tenantId, projectId, taskId, mountIds, task.version)
            }
          />
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>属性</CardTitle>
              <CardDescription>变更即时保存；估算与截止日期按保存按钮提交。</CardDescription>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="detail-priority">优先级</FieldLabel>
                  <Select
                    value={task.priority}
                    disabled={acting || archived}
                    onValueChange={(value) => {
                      if (value)
                        void run(
                          () =>
                            updateTaskFields(
                              tenantId,
                              projectId,
                              taskId,
                              { priority: value },
                              task.version,
                            ),
                          '更新优先级未完成，请重试。',
                        );
                    }}
                  >
                    <SelectTrigger id="detail-priority" className="w-full">
                      <SelectValue>
                        <PriorityBadge priority={task.priority} />
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {Object.keys(priorityLabels).map((value) => (
                        <SelectItem key={value} value={value}>
                          <PriorityBadge priority={value} />
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor="detail-assignee">负责人</FieldLabel>
                  <Select
                    value={task.assignee?.id ?? 'none'}
                    disabled={acting || archived}
                    onValueChange={(value) => {
                      if (!value) return;
                      void run(
                        () =>
                          updateTaskFields(
                            tenantId,
                            projectId,
                            taskId,
                            { assigneeId: value === 'none' ? null : value },
                            task.version,
                          ),
                        '更新负责人未完成，请重试。',
                      );
                    }}
                  >
                    <SelectTrigger id="detail-assignee" className="w-full">
                      <SelectValue>{task.assignee?.displayName ?? '未分配'}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">未分配</SelectItem>
                      <MemberOptions tenantId={tenantId} projectId={projectId} />
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor="detail-status">状态（执行态互转）</FieldLabel>
                  <Select
                    value={task.status}
                    disabled={acting || archived || actions.transitions.length === 0}
                    onValueChange={(value) => {
                      if (!value || !actions.transitions.includes(value as ExecutionState)) return;
                      if (value === 'blocked') {
                        setBlockedReason('');
                        setBlockedOpen(true);
                        return;
                      }
                      void run(
                        () =>
                          transitionTask(
                            tenantId,
                            projectId,
                            taskId,
                            value as ExecutionState,
                            task.version,
                            { idempotencyKey: crypto.randomUUID() },
                          ),
                        '状态变更未完成，请重试。',
                      );
                    }}
                  >
                    <SelectTrigger id="detail-status" className="w-full">
                      <SelectValue>
                        <StatusBadge status={task.status} />
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={task.status}>
                        <StatusBadge status={task.status} />
                      </SelectItem>
                      {actions.transitions.map((value) => (
                        <SelectItem key={value} value={value}>
                          <StatusBadge status={value} />
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor="detail-iteration">所属迭代</FieldLabel>
                  <Select
                    value={task.iterationId ?? 'unplanned'}
                    disabled={acting || archived || Boolean(task.requirementId)}
                    onValueChange={(value) => {
                      if (value === (task.iterationId ?? 'unplanned')) return;
                      void run(
                        () =>
                          updateTaskFields(
                            tenantId,
                            projectId,
                            taskId,
                            { iterationId: value === 'unplanned' ? null : value },
                            task.version,
                          ),
                        '迭代调整未完成，请重试。',
                      );
                    }}
                  >
                    <SelectTrigger id="detail-iteration" className="w-full">
                      <SelectValue>
                        {task.requirementId
                          ? '跟随需求当前迭代'
                          : task.iterationId
                            ? (openIterations.find((item) => item.id === task.iterationId)?.name ??
                              '当前迭代')
                            : '未排入迭代'}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="unplanned">未排入迭代</SelectItem>
                      {openIterations.map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          {item.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    {task.requirementId
                      ? '有关联需求的任务不能单独换迭代；请先在需求上调整。'
                      : '仅计划中/进行中的迭代可接收执行态任务。'}
                  </p>
                </Field>
                <ScheduleFields
                  key={task.id}
                  task={task}
                  archived={archived}
                  submitting={savingSchedule}
                  onDirtyChange={setScheduleDirty}
                  onSubmit={async (values, version) => {
                    setSavingSchedule(true);
                    const updated = await run(
                      () =>
                        updateTaskFields(
                          tenantId,
                          projectId,
                          taskId,
                          {
                            estimateHours: values.estimateHours || null,
                            dueDate: values.dueDate || null,
                          },
                          version,
                        ),
                      '保存工时与截止未完成，请重试。',
                    );
                    setSavingSchedule(false);
                    return updated;
                  }}
                />
              </FieldGroup>
            </CardContent>
          </Card>
          {task.requirementId && (
            <Card>
              <CardHeader>
                <CardTitle>关联需求</CardTitle>
                <CardDescription>任务迭代与完成限制均由该需求决定。</CardDescription>
              </CardHeader>
              <CardContent>
                {relatedRequirement.isPending ? (
                  <p className="text-sm text-muted-foreground">正在加载需求信息…</p>
                ) : relatedRequirement.data ? (
                  <div className="flex flex-col gap-2 text-sm">
                    <Link
                      to={`${paths.project(tenantId, projectId)}/requirements/${task.requirementId}`}
                      className="font-medium hover:underline"
                    >
                      {relatedRequirement.data.title}
                    </Link>
                    <span className="text-xs text-muted-foreground">
                      当前状态：
                      {requirementStatusLabels[relatedRequirement.data.status] ??
                        relatedRequirement.data.status}
                    </span>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">无法加载关联需求信息。</p>
                )}
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle>状态时间线</CardTitle>
              <CardDescription>最近 20 条状态变化。</CardDescription>
            </CardHeader>
            <CardContent>
              {history.isError && !history.data ? (
                <Alert variant="destructive">
                  <AlertTitle>任务时间线加载失败</AlertTitle>
                  <AlertDescription>
                    <Button
                      disabled={acting}
                      size="sm"
                      variant="outline"
                      onClick={() => void history.refetch()}
                    >
                      重新加载任务时间线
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
              ) : history.data?.pages.some((page) => page.items.length) ? (
                <ol className="flex list-none flex-col gap-3 p-0">
                  {history.data.pages
                    .flatMap((page) => page.items)
                    .map((event) => (
                      <li key={event.id} className="flex items-start gap-2 text-sm">
                        <StatusIcon
                          status={event.toStatus}
                          className="mt-0.5 size-3.5 text-muted-foreground"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="text-muted-foreground">
                            {event.fromStatus
                              ? `${taskStatusLabels[event.fromStatus] ?? event.fromStatus} → `
                              : '创建 → '}
                            {taskStatusLabels[event.toStatus] ?? event.toStatus}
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
              {history.hasNextPage && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={history.isFetchingNextPage}
                  onClick={() => void history.fetchNextPage()}
                >
                  加载更多状态历史
                </Button>
              )}
              {history.isFetchNextPageError && (
                <p role="status" className="text-sm text-destructive">
                  下一页加载失败，请重试。
                </p>
              )}
            </CardContent>
          </Card>
        </div>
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
              variant="outline"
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
              variant="outline"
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
              variant="outline"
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
              variant="outline"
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
    </div>
  );
}
/** Loads the project member list for the assignee picker. */
function MemberOptions({ tenantId, projectId }: { tenantId: string; projectId: string }) {
  const members = useQuery(projectCandidatesQuery(tenantId, projectId, '', true));
  return (
    <>
      {(members.data?.items ?? []).map((item) => (
        <SelectItem key={item.userId} value={item.userId}>
          {item.displayName}
        </SelectItem>
      ))}
    </>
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
  onDeleted,
}: {
  tenantId: string;
  projectId: string;
  taskId: string;
  onDirtyChange: (dirty: boolean) => void;
  onDeleted: () => void;
}) {
  return (
    <WorkItemAttachmentMedia tenantId={tenantId} projectId={projectId}>
      <TaskDetailPageBody
        tenantIdOverride={tenantId}
        projectIdOverride={projectId}
        taskIdOverride={taskId}
        onDirtyChange={onDirtyChange}
        onDeleted={onDeleted}
      />
    </WorkItemAttachmentMedia>
  );
}
