import { useProjectAccess } from '@/features/projects';
import { ConflictReview } from '@/components/business/conflict-review';
import { aiAvailabilityQuery, featureAvailability } from '@/features/ai/availability';
import { useEffect, useRef } from 'react';
import { useLocation, useSearchParams, useNavigate } from 'react-router';
import { detailReturnPath, requirementTasksPath } from '@/lib/detail-navigation';
import { AiAvailabilityNotice } from '@/features/ai/availability-notice';
import { RequirementTasksCard } from './requirement-tasks-card';
import { RequirementAssigneeField } from './requirement-assignee-field';
import { requirementTaskSummaryQuery } from './queries';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import { ItemLabels } from '@/features/labels';
import { RequirementWorkspace } from './requirement-workspace';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useBeforeUnload, useBlocker, useParams } from 'react-router';
import { ArrowLeft, Eye, Pencil, Save, TestTube2 } from 'lucide-react';
import { StatusBadge, StatusIcon } from '@/components/business/status-badge';
import { PriorityBadge } from '@/components/business/priority-badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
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
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { uploadAttachment } from '@/features/work-items/api';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { paths } from '@/lib/paths';
import { priorityLabels, projectQuery, requirementStatusLabels } from '@/features/projects';
import { projectIterationsQuery } from '@/features/iterations';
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
import { requirementFormSchema } from './schemas';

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
        返回需求列表
      </Link>
    </div>
  );
}
function RequirementDetailPageBody() {
  const { tenantId = '', projectId = '', requirementId = '' } = useParams();
  const queryClient = useQueryClient();
  const { canManage, userId } = useProjectAccess(tenantId, projectId);
  const navigate = useNavigate();
  const actionLock = useRef(false);
  const query = useQuery(requirementDetailQuery(tenantId, projectId, requirementId));
  const history = useQuery(requirementHistoryQuery(tenantId, projectId, requirementId));
  const [params] = useSearchParams();
  const location = useLocation();
  const ai = useQuery(aiAvailabilityQuery(tenantId));
  const canBreakdown = !ai.isError && featureAvailability(ai.data, 'breakdown').available;
  const overview = !params.get('tab') || params.get('tab') === 'overview';
  const summary = useQuery({
    ...requirementTaskSummaryQuery(tenantId, projectId, requirementId),
    enabled: Boolean(query.data) && !query.isError,
  });
  const returnPath = detailReturnPath(params.get('returnTo'), tenantId, projectId);
  useEffect(() => {
    if (overview && location.hash === '#detail-iteration')
      document.getElementById('detail-iteration')?.focus();
    if (overview && location.hash === '#related-tasks')
      document.getElementById('related-tasks')?.scrollIntoView({ block: 'start' });
  }, [overview, location.hash, query.data?.id]);
  const iterations = useQuery(projectIterationsQuery(tenantId, projectId));
  const project = useQuery(projectQuery(tenantId, projectId));
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [preview, setPreview] = useState(false);
  const [completionOpen, setCompletionOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [form, setForm] = useState({
    title: '',
    descriptionMd: '',
    acceptanceCriteriaMd: '',
    version: 0,
  });
  const [original, setOriginal] = useState(form);
  const [saving, setSaving] = useState(false);
  const [acting, setActing] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const dirty =
    editing &&
    (form.title !== original.title ||
      form.descriptionMd !== original.descriptionMd ||
      form.acceptanceCriteriaMd !== original.acceptanceCriteriaMd);
  const blocker = useBlocker(dirty || saving);
  useBeforeUnload((event) => {
    if (dirty || saving) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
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
    setSavedMessage('正在保存…');
    setError(null);
    try {
      const updated = await action();
      await invalidateRequirementScope(queryClient, tenantId, projectId, requirementId);
      setSavedMessage('已保存。');
      setConflict(false);
      return updated;
    } catch (cause) {
      setSavedMessage(null);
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
  const openIterations = (iterations.data?.items ?? []).filter(
    (item) => item.status === 'planned' || item.status === 'active',
  );
  async function submitEdit(): Promise<void> {
    if (saving) return;
    const parsed = requirementFormSchema
      .pick({ title: true, descriptionMd: true, acceptanceCriteriaMd: true })
      .safeParse(form);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? '请检查需求内容。');
      return;
    }
    setSaving(true);
    try {
      const updated = await run(
        () => updateRequirement(tenantId, projectId, requirementId, parsed.data, form.version),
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
  return (
    <div className="flex min-w-0 w-full flex-col gap-6">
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
            variant="outline"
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
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="font-mono">
            {requirement.code}
          </Badge>
          <StatusBadge
            status={requirement.status}
            label={requirementStatusLabels[requirement.status]}
          />
          <PriorityBadge priority={requirement.priority} />
          {requirement.hasCloseSnapshot && <Badge variant="secondary">曾入关闭快照</Badge>}
        </div>
        {editing ? (
          <Input
            value={form.title}
            disabled={saving}
            onChange={(event) =>
              setForm((previous) => ({ ...previous, title: event.target.value }))
            }
            aria-label="需求标题"
            maxLength={200}
          />
        ) : (
          <h1 className="break-words text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">
            {requirement.title}
          </h1>
        )}
        {archived && (
          <Alert>
            <AlertTitle>项目已归档</AlertTitle>
            <AlertDescription>业务内容只读；如需修改请先恢复项目。</AlertDescription>
          </Alert>
        )}
        {!editing && !archived && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const initial = {
                  title: requirement.title,
                  descriptionMd: requirement.descriptionMd ?? '',
                  acceptanceCriteriaMd: requirement.acceptanceCriteriaMd ?? '',
                  version: requirement.version,
                };
                setOriginal(initial);
                setForm(initial);
                setEditing(true);
              }}
            >
              <Pencil data-icon="inline-start" />
              编辑需求
            </Button>
            {requirement.status !== 'cancelled' && (
              <BreakdownButton
                tenantId={tenantId}
                projectId={projectId}
                requirementId={requirement.id}
                requirementVersion={requirement.version}
                primary={
                  requirement.status === 'confirmed' &&
                  summary.data !== undefined &&
                  summary.data.counts.todo +
                    summary.data.counts.in_progress +
                    summary.data.counts.blocked +
                    summary.data.counts.done ===
                    0 &&
                  canBreakdown
                }
              />
            )}
            {requirement.status === 'draft' && (
              <Button
                size="sm"
                disabled={acting}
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
                确认需求
              </Button>
            )}
            {requirement.status === 'confirmed' &&
              summary.data &&
              summary.data.counts.todo +
                summary.data.counts.in_progress +
                summary.data.counts.blocked +
                summary.data.counts.done >
                0 &&
              (requirement.iterationId ? (
                <Button
                  size="sm"
                  disabled={acting}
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
                  开始实现
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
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
              ))}
            {requirement.status === 'confirmed' &&
              summary.data &&
              summary.data.counts.todo +
                summary.data.counts.in_progress +
                summary.data.counts.blocked +
                summary.data.counts.done ===
                0 &&
              !canBreakdown && (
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
                variant="outline"
                render={<Link to={requirementTasksPath(tenantId, projectId, requirementId)} />}
              >
                查看关联任务
              </Button>
            )}
            {actions.canComplete && !archived && (
              <Button
                type="button"
                variant={
                  requirement.status === 'in_progress' &&
                  summary.data &&
                  summary.data.counts.done > 0 &&
                  summary.data.counts.todo +
                    summary.data.counts.in_progress +
                    summary.data.counts.blocked ===
                    0
                    ? 'default'
                    : 'outline'
                }
                size="sm"
                disabled={acting}
                onClick={() => void complete()}
              >
                标记完成
              </Button>
            )}
            {actions.reopenTargets.length > 0 && (
              <Button type="button" variant="outline" size="sm" onClick={() => setReopenOpen(true)}>
                重开需求
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="ghost" size="sm" disabled={acting}>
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
          </div>
        )}
        {editing && (
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              disabled={saving || archived}
              onClick={() => void submitEdit()}
            >
              <Save data-icon="inline-start" />
              保存
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving}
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
        {!archived && !editing && requirement.status !== 'cancelled' && (
          <AiAvailabilityNotice tenantId={tenantId} feature="breakdown" />
        )}
        {savedMessage && (
          <p role="status" className="text-xs text-muted-foreground">
            {savedMessage}
          </p>
        )}
        {error && (
          <Alert variant="destructive">
            <AlertTitle>操作未完成</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </header>
      <Dialog
        open={blocker.state === 'blocked'}
        onOpenChange={(open) => {
          if (!open && blocker.state === 'blocked') blocker.reset();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{saving ? '需求正在保存' : '放弃未保存的修改？'}</DialogTitle>
            <DialogDescription>
              {saving ? '请等待保存结果后再离开。' : '离开会丢失尚未保存的标题、描述和验收标准。'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => blocker.state === 'blocked' && blocker.reset()}
            >
              继续编辑
            </Button>
            <Button
              variant="destructive"
              disabled={saving}
              onClick={() => blocker.state === 'blocked' && blocker.proceed()}
            >
              放弃并离开
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <div className="flex justify-end">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            void navigate(
              `${paths.testCases(tenantId, projectId)}?requirementId=${encodeURIComponent(requirementId)}`,
            )
          }
        >
          <TestTube2 data-icon="inline-start" />
          当前需求测试用例
        </Button>
      </div>
      <RequirementWorkspace
        key={requirementId}
        scope={{ tenantId, projectId, requirementId }}
        version={requirement.version}
        archived={archived}
      >
        <ItemLabels
          key={`${requirement.id}/${requirement.version}`}
          tenantId={tenantId}
          projectId={projectId}
          labels={requirement.labels ?? []}
          disabled={archived || editing || acting || saving}
          onSave={async (labelIds) => {
            await updateRequirementFields(
              tenantId,
              projectId,
              requirement.id,
              { labelIds },
              requirement.version,
            );
            await invalidateRequirementScope(queryClient, tenantId, projectId, requirement.id);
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
                      disabled={saving}
                      onChange={(next) =>
                        setForm((previous) => ({ ...previous, descriptionMd: next }))
                      }
                      ariaLabel="需求描述"
                      uploadFile={(file) => uploadAttachment(tenantId, projectId, file)}
                      height={320}
                    />
                  )
                ) : requirement.descriptionMd?.trim() ? (
                  <MarkdownPreview source={requirement.descriptionMd} />
                ) : (
                  <p className="text-sm text-muted-foreground">暂无描述。</p>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>验收标准</CardTitle>
                <CardDescription>描述期望结果、边界条件与可验证的完成条件。</CardDescription>
              </CardHeader>
              <CardContent>
                {editing ? (
                  preview ? (
                    <MarkdownPreview source={form.acceptanceCriteriaMd} />
                  ) : (
                    <MarkdownEditor
                      value={form.acceptanceCriteriaMd}
                      disabled={saving}
                      onChange={(next) =>
                        setForm((previous) => ({ ...previous, acceptanceCriteriaMd: next }))
                      }
                      ariaLabel="需求验收标准"
                      uploadFile={(file) => uploadAttachment(tenantId, projectId, file)}
                      height={260}
                    />
                  )
                ) : requirement.acceptanceCriteriaMd?.trim() ? (
                  <MarkdownPreview source={requirement.acceptanceCriteriaMd} />
                ) : (
                  <p className="text-sm text-muted-foreground">暂未填写验收标准。</p>
                )}
              </CardContent>
            </Card>
            <RequirementTasksCard
              tenantId={tenantId}
              projectId={projectId}
              requirementId={requirementId}
              enabled={overview}
              canCreate={!archived && requirement.status !== 'cancelled'}
            />
            <DocumentCommentsCard
              tenantId={tenantId}
              projectId={projectId}
              documentType="requirement"
              documentId={requirementId}
              readOnly={archived}
            />
            <DocumentAttachmentsCard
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
          </div>
          <div className="flex min-w-0 flex-col gap-6">
            <Card>
              <CardHeader>
                <CardTitle>属性</CardTitle>
                <CardDescription>变更即时保存；迭代移动为显式动作。</CardDescription>
              </CardHeader>
              <CardContent>
                <FieldGroup>
                  <RequirementAssigneeField
                    tenantId={tenantId}
                    projectId={projectId}
                    requirement={requirement}
                    disabled={archived || editing || acting || saving}
                  />
                  <Field>
                    <FieldLabel htmlFor="detail-priority">优先级</FieldLabel>
                    <Select
                      value={requirement.priority}
                      disabled={archived || editing || acting || saving}
                      onValueChange={(value) => {
                        if (value)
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
                      <SelectTrigger id="detail-priority" className="w-full">
                        <SelectValue>
                          <PriorityBadge priority={requirement.priority} />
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
                    <FieldLabel htmlFor="detail-status">状态（推进或回退）</FieldLabel>
                    <Select
                      value={requirement.status}
                      disabled={
                        archived || editing || acting || saving || actions.transitions.length === 0
                      }
                      onValueChange={(value) => {
                        if (
                          !value ||
                          !actions.transitions.includes(
                            value as Exclude<RequirementStatus, 'cancelled'>,
                          )
                        )
                          return;
                        void run(
                          () =>
                            transitionRequirement(
                              tenantId,
                              projectId,
                              requirementId,
                              value as Exclude<RequirementStatus, 'cancelled'>,
                              requirement.version,
                              { idempotencyKey: crypto.randomUUID() },
                            ),
                          `拟将状态设为 ${requirementStatusLabels[value]}，尚未保存。`,
                        );
                      }}
                    >
                      <SelectTrigger id="detail-status" className="w-full">
                        <SelectValue>
                          <StatusBadge
                            status={requirement.status}
                            label={requirementStatusLabels[requirement.status]}
                          />
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={requirement.status}>
                          <StatusBadge
                            status={requirement.status}
                            label={requirementStatusLabels[requirement.status]}
                          />
                        </SelectItem>
                        {actions.transitions.map((value) => (
                          <SelectItem key={value} value={value}>
                            <StatusBadge status={value} label={requirementStatusLabels[value]} />
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {requirement.status === 'in_progress' && !requirement.iterationId && (
                      <p className="text-xs text-destructive">
                        待重新排期：当前实现中但未排入迭代。
                      </p>
                    )}
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="detail-iteration">所属迭代</FieldLabel>
                    <Select
                      value={requirement.iterationId ?? 'unplanned'}
                      disabled={
                        archived ||
                        editing ||
                        acting ||
                        saving ||
                        requirement.status === 'done' ||
                        requirement.status === 'cancelled'
                      }
                      onValueChange={(value) => {
                        if (value === (requirement.iterationId ?? 'unplanned')) return;
                        void run(
                          () =>
                            moveRequirementIteration(
                              tenantId,
                              projectId,
                              requirementId,
                              value === 'unplanned' ? null : value,
                              requirement.version,
                              crypto.randomUUID(),
                            ),
                          `拟将迭代设为 ${value === 'unplanned' ? '未规划' : (openIterations.find((item) => item.id === value)?.name ?? '所选迭代')}，尚未保存。`,
                        );
                      }}
                    >
                      <SelectTrigger id="detail-iteration" className="w-full">
                        <SelectValue>
                          {requirement.iterationId
                            ? (openIterations.find((item) => item.id === requirement.iterationId)
                                ?.name ?? '当前迭代')
                            : '未规划'}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="unplanned">未规划</SelectItem>
                        {openIterations.map((item) => (
                          <SelectItem key={item.id} value={item.id}>
                            {item.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">
                      移动时未完成任务同事务跟随；终态任务保留原迭代。
                    </p>
                  </Field>
                </FieldGroup>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>状态时间线</CardTitle>
                <CardDescription>最近 20 条状态变化。</CardDescription>
              </CardHeader>
              <CardContent>
                {history.isError ? (
                  <Alert variant="destructive">
                    <AlertTitle>需求时间线加载失败</AlertTitle>
                    <AlertDescription>
                      <Button size="sm" variant="outline" onClick={() => void history.refetch()}>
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
            <Button type="button" variant="outline" onClick={() => setCompletionOpen(false)}>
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
            <Button type="button" variant="outline" onClick={() => setCancelOpen(false)}>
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
                variant="outline"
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
            <Button type="button" variant="outline" onClick={() => setDeleteOpen(false)}>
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
