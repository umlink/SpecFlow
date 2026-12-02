import { usePendingWrite } from '@/hooks/use-pending-write';
import { pendingTransitionSchema } from './schemas';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { DatePicker } from '@/components/common/date-picker';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { useProjectAccess } from '@/features/projects';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { pageScrollReturnState } from '@/hooks/use-page-scroll-position';
import { ConflictReview } from '@/components/business/conflict-review';
import { IterationStatusProgress } from './iteration-status-progress';
import { IterationRequirements } from './iteration-requirements';
import { detailReturnPath } from '@/lib/detail-navigation';
import { useSearchParams } from 'react-router';
import { iterationFormSchema, iterationStatusValues } from './schemas';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, ArrowRight, Eye, Rocket, RotateCcw, Save, Trash2, Undo2 } from 'lucide-react';
import { EditIcon } from '@/components/common/edit-icon';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  IterationSection,
  IterationSectionContent,
  IterationSectionHeader,
  IterationSectionTitle,
} from './iteration-section';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/common/option-dropdown';
import { InlineTitleInput } from '@/components/common/title-input';
import { TruncatedText } from '@/components/common/truncated-text';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, isWriteOutcomeUnknown } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { paths } from '@/lib/paths';
import { formatHours, formatPercent } from '@/features/projects/format';
import { projectQuery } from '@/features/projects';
import {
  listIterationHistory,
  deleteIteration,
  transitionIteration,
  updateIterationFields,
} from './api';
import { iterationHistoryQuery, iterationDetailQuery, invalidateIterationScope } from './queries';
import { iterationStatusLabels } from './format';
import type { IterationDetail, IterationStatus } from './schemas';
import { IterationActionDialog, ReleaseRisks } from './iteration-action-dialog';

function DetailSkeleton() {
  return (
    <div role="status" aria-label="正在加载迭代详情" className="flex min-w-0 flex-col gap-4">
      <div aria-hidden="true" className="@container">
        <div className="grid min-w-0 gap-3 @xl:grid-cols-[minmax(0,1fr)_auto] @xl:items-center @xl:gap-x-6">
          <div className="flex h-8 min-w-0 items-center gap-2">
            <Skeleton className="size-8 shrink-0" />
            <Skeleton className="h-5 w-56 min-w-0" />
            <Skeleton className="h-3 w-16 shrink-0" />
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Skeleton className="h-7 w-24" />
            <Skeleton className="h-7 w-24" />
          </div>
          <div className="grid h-[62px] grid-cols-5 items-center justify-items-center rounded-full bg-primary/5 px-4 py-2 @xl:col-span-full @xl:h-11 @xl:px-6">
            {Array.from({ length: 5 }, (_, index) => (
              <Skeleton
                key={index}
                className="h-7 w-12 max-w-full rounded-full first:justify-self-start last:justify-self-end @xl:w-20"
              />
            ))}
          </div>
        </div>
      </div>
      <div aria-hidden="true" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div
            key={index}
            className="flex min-h-28 min-w-0 flex-col gap-2 rounded-lg bg-secondary/60 p-3"
          >
            <Skeleton className="h-4 w-28 max-w-full" />
            <Skeleton className="h-6 w-12" />
            <Skeleton className="h-3 w-4/5" />
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="flex min-w-0 flex-col">
        <IterationSection className="gap-2">
          <Skeleton className="my-1 h-5 w-28" />
          <div className="flex min-h-7 flex-wrap items-center gap-x-8 gap-y-3">
            <Skeleton className="h-4 w-56 max-w-full" />
            <Skeleton className="h-4 w-48 max-w-full" />
          </div>
        </IterationSection>
        <IterationSection>
          <Skeleton className="my-1 h-5 w-20" />
          <Skeleton className="h-4 w-4/5 max-w-2xl" />
        </IterationSection>
        <IterationSection className="gap-2">
          <Skeleton className="h-5 w-20" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-4/5" />
        </IterationSection>
        <IterationSection>
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-4 w-48 max-w-full" />
        </IterationSection>
      </div>
      <span className="sr-only">正在加载迭代详情</span>
    </div>
  );
}
function DetailError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col gap-4">
      <FeedbackDialog title="迭代详情加载失败" message={message} />
      <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
        重新加载
      </Button>
      <Link
        to=".."
        relative="path"
        className={buttonVariants({ variant: 'secondary', size: 'sm', className: 'w-fit' })}
      >
        <ArrowLeft data-icon="inline-start" />
        返回迭代列表
      </Link>
    </div>
  );
}
function OperationTooltip({ hint, children }: { hint: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex" />}>{children}</TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}

function instantLabel(value: string | null): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(new Date(value));
}

function executionLabel(execution: IterationDetail['currentExecution']): string {
  if (!execution) return '尚未开始';
  const started = instantLabel(execution.startedAt);
  if (!execution.endedAt) return `${started} 起`;
  return `${started} ~ ${instantLabel(execution.endedAt)}`;
}

function SummaryCards({ iteration }: { iteration: IterationDetail }) {
  const summary = iteration.summary;
  const requirementRate =
    summary?.requirementCompletionRate != null
      ? `${formatPercent(summary.requirementCompletionRate)}`
      : '不适用';
  return (
    <section aria-label="迭代统计" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <div className="flex min-w-0 flex-col gap-1 rounded-lg bg-secondary/60 p-3">
        <span className="text-sm text-muted-foreground">需求完成</span>
        <strong className="text-xl font-bold text-foreground tabular-nums">
          {summary ? `${summary.completedRequirementCount}/${summary.requirementCount}` : '—'}
          {summary?.requirementCount ? (
            <span className="ml-2 text-sm font-normal text-muted-foreground">
              {requirementRate}
            </span>
          ) : null}
        </strong>
        <p className="text-xs text-muted-foreground">
          {summary ? `取消 ${summary.cancelledRequirementCount} 单列` : '无统计数据'}
          ；完成率分母不含已取消。
        </p>
      </div>
      <div className="flex min-w-0 flex-col gap-1 rounded-lg bg-secondary/60 p-3">
        <span className="text-sm text-muted-foreground">任务进度</span>
        <strong className="text-xl font-bold text-foreground tabular-nums">
          {summary ? `${summary.completedCount}/${summary.taskCount}` : '—'}
        </strong>
        <p className="text-xs text-muted-foreground">
          {summary
            ? `取消 ${summary.cancelledCount} · 剩余 ${summary.remainingCount}${
                summary.unestimatedCount ? ` · 未估算 ${summary.unestimatedCount}` : ''
              }`
            : '开始后按任务数统计'}
          。
        </p>
      </div>
      <div className="flex min-w-0 flex-col gap-1 rounded-lg bg-secondary/60 p-3">
        <span className="text-sm text-muted-foreground">预估工时</span>
        <strong className="text-xl font-bold text-foreground tabular-nums">
          {summary ? `${formatHours(summary.estimateHours)}h` : '—'}
        </strong>
        <p className="text-xs text-muted-foreground">仅汇总有估算的任务。</p>
      </div>
      <div className="flex min-w-0 flex-col gap-1 rounded-lg bg-secondary/60 p-3">
        <span className="text-sm text-muted-foreground">日期范围内任务累计工时</span>
        <strong className="text-xl font-bold text-foreground tabular-nums">
          {summary?.actualHours != null ? `${formatHours(summary.actualHours)}h` : '不适用'}
        </strong>
        {summary?.actualHours != null && summary.dateRange ? (
          <p className="text-xs text-muted-foreground">
            {summary.dateRange.startDate} ~ {summary.dateRange.endDate}；取消任务{' '}
            {formatHours(summary.cancelledActualHours)}h 单列。统计截止{' '}
            {instantLabel(summary.statsAsOf)}。
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">开始执行后才会累计。</p>
        )}
        <p className="text-xs text-muted-foreground">按日期累计，非独占，不可跨执行段/迭代相加。</p>
      </div>
    </section>
  );
}
export function IterationDetailPage() {
  const { tenantId = '', projectId = '', iterationId = '' } = useParams();
  return <IterationDetailContent key={JSON.stringify([tenantId, projectId, iterationId])} />;
}
function IterationDetailContent() {
  const { tenantId = '', projectId = '', iterationId = '' } = useParams();
  const queryClient = useQueryClient();
  const { canManage, userId } = useProjectAccess(tenantId, projectId);
  const actionLock = useRef(false);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const [acting, setActing] = useState(false);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const returnPath = detailReturnPath(params.get('returnTo'), tenantId, projectId);
  const [editVersion, setEditVersion] = useState(0);
  const [conflict, setConflict] = useState(false);
  const query = useQuery(iterationDetailQuery(tenantId, projectId, iterationId));
  const history = useInfiniteQuery(iterationHistoryQuery(tenantId, projectId, iterationId));
  const project = useQuery(projectQuery(tenantId, projectId));
  const [error, setError] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [phaseWarning, setPhaseWarning] = useState<string | null>(null);
  const [editing, setEditing] = useState<'title' | 'goalMd' | 'dates' | null>(null);
  const [preview, setPreview] = useState(false);
  const [expandedHistory, setExpandedHistory] = useState<string | null>(null);
  const historyRisk = useQuery({
    queryKey: [
      'tenant',
      tenantId,
      'project',
      projectId,
      'iteration',
      iterationId,
      'history-risk',
      expandedHistory,
    ],
    enabled: Boolean(expandedHistory),
    queryFn: ({ signal }) =>
      listIterationHistory(
        tenantId,
        projectId,
        iterationId,
        signal,
        0,
        expandedHistory ?? undefined,
      ),
    staleTime: 60000,
  });
  const risks = historyRisk.data?.items[0]?.risks;
  const [pending, setPending] = usePendingWrite(
    JSON.stringify([userId, tenantId, projectId, iterationId, 'iteration']),
    pendingTransitionSchema,
  );
  const [actionTarget, setActionTarget] = useState<IterationStatus | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [form, setForm] = useState({
    name: '',
    goalMd: '',
    plannedStartDate: '',
    plannedEndDate: '',
  });
  const [original, setOriginal] = useState(form);
  const dirty = editing !== null && JSON.stringify(form) !== JSON.stringify(original);
  useEffect(() => {
    if (editing === 'title') titleInputRef.current?.focus();
  }, [editing]);
  function message(cause: unknown, fallback: string): string {
    if (cause instanceof ApiError) {
      if (cause.code === serverErrorCodes.VERSION_CONFLICT)
        return '迭代已被他人更新，请核对最新内容后重试。';
      if (cause.code === serverErrorCodes.STATE_CONFLICT)
        return '迭代状态已变化，请刷新页面后重试。';
      if (cause.code === serverErrorCodes.PROJECT_ARCHIVED)
        return '项目已归档，业务操作只读；如需修改请先恢复项目。';
      return cause.message || fallback;
    }
    return fallback;
  }
  async function run(
    action: () => Promise<unknown>,
    fallback: string,
    checkPhaseOutcome = false,
  ): Promise<boolean> {
    if (actionLock.current) return false;
    actionLock.current = true;
    setActing(true);
    setError(null);
    setLocalError(null);
    try {
      await action();
      setConflict(false);
      await invalidateIterationScope(queryClient, tenantId, projectId, iterationId);
      return true;
    } catch (cause) {
      if (checkPhaseOutcome && isWriteOutcomeUnknown(cause)) {
        setPhaseWarning('阶段提交结果待确认，请刷新核对当前阶段和操作记录。');
        return false;
      }
      setConflict(cause instanceof ApiError && cause.code === serverErrorCodes.VERSION_CONFLICT);
      setError(message(cause, fallback));
      return false;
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
  const iteration = query.data;
  const archived = project.data?.status === 'archived';
  const readOnly = archived || iteration.status === 'published' || !canManage;
  const phaseIndex = iterationStatusValues.indexOf(iteration.status);
  const nextPhase = iterationStatusValues[phaseIndex + 1];
  const previousPhases = iterationStatusValues.slice(0, phaseIndex);
  const operationsDisabled = Boolean(pending || phaseWarning) || acting || editing !== null;
  let disabledHint = '操作处理中，请稍候。';
  if (pending || phaseWarning) disabledHint = '请先核对原阶段提交。';
  if (editing) disabledHint = '请先保存或取消当前编辑。';
  const hasIterationItems = iteration.requirementCount > 0 || iteration.taskCount > 0;
  const advancingToRelease = nextPhase === 'published';
  const AdvanceIcon = advancingToRelease ? Rocket : ArrowRight;
  const advanceHint = advancingToRelease ? '查看发布风险并确认发布。' : '将迭代推进到下一阶段。';
  const deleteHint = hasIterationItems
    ? '迭代内仍有需求或任务；请先移出，再删除该迭代。'
    : '删除尚未开始的迭代，需再次确认。';
  const plannedRange = `${iteration.plannedStartDate} ~ ${iteration.plannedEndDate}`;
  function beginEdit(target: 'title' | 'goalMd' | 'dates'): void {
    const initial = {
      name: iteration.name,
      goalMd: iteration.goalMd ?? '',
      plannedStartDate: iteration.plannedStartDate,
      plannedEndDate: iteration.plannedEndDate,
    };
    setEditVersion(iteration.version);
    setOriginal(initial);
    setForm(initial);
    setPreview(false);
    setConflict(false);
    setError(null);
    setLocalError(null);
    setEditing(target);
  }
  async function reviewPhaseSubmission() {
    const [latest, records] = await Promise.all([query.refetch(), history.refetch()]);
    if (!latest.isError && !records.isError) setPhaseWarning(null);
  }
  function cancelEdit(): void {
    if (acting) return;
    setEditing(null);
    setPreview(false);
    setConflict(false);
    setError(null);
    setLocalError(null);
  }
  async function submitEdit(): Promise<void> {
    if (!editing || readOnly || acting) return;
    const dates =
      editing === 'dates'
        ? iterationFormSchema.shape.plannedStartDate.safeParse(form.plannedStartDate)
        : null;
    if (dates && !dates.success) {
      setLocalError('请选择计划开始日期。');
      return;
    }
    if (editing === 'dates') {
      const end = iterationFormSchema.shape.plannedEndDate.safeParse(form.plannedEndDate);
      if (!end.success) {
        setLocalError('请选择计划结束日期。');
        return;
      }
      if (form.plannedEndDate < form.plannedStartDate) {
        setLocalError('计划结束不能早于计划开始。');
        return;
      }
    }
    if (editing === 'title') {
      const name = iterationFormSchema.shape.name.safeParse(form.name);
      if (!name.success) {
        setLocalError(name.error.issues[0]?.message ?? '请输入迭代名称。');
        return;
      }
    }
    if (editing === 'goalMd') {
      const goal = iterationFormSchema.shape.goalMd.safeParse(form.goalMd);
      if (!goal.success) {
        setLocalError(goal.error.issues[0]?.message ?? '目标超出长度限制。');
        return;
      }
    }
    const values =
      editing === 'title'
        ? { name: form.name }
        : editing === 'goalMd'
          ? { goalMd: form.goalMd }
          : { plannedStartDate: form.plannedStartDate, plannedEndDate: form.plannedEndDate };
    const saved = await run(
      () => updateIterationFields(tenantId, projectId, iterationId, values, editVersion),
      '保存迭代未完成，请重试。',
    );
    if (saved) {
      setEditing(null);
      setPreview(false);
    }
  }
  const editControls = (
    <div className="flex gap-2">
      <Button
        type="button"
        size="sm"
        disabled={acting || readOnly}
        onClick={() => void submitEdit()}
      >
        <Save data-icon="inline-start" />
        保存
      </Button>
      <Button type="button" variant="secondary" size="sm" disabled={acting} onClick={cancelEdit}>
        取消编辑
      </Button>
    </div>
  );
  function fieldEditButton(target: 'goalMd' | 'dates', label: string) {
    if (editing === target || readOnly) return null;
    return (
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={label}
              disabled={acting}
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
      <UnsavedNavigation dirty={dirty || acting} />
      {pending && canManage && !archived && (
        <Button
          className="w-fit"
          variant="secondary"
          onClick={() => setActionTarget(pending.request.body.to)}
        >
          核对原阶段提交
        </Button>
      )}
      {phaseWarning && (
        <div>
          <FeedbackDialog type="warning" title="请核对阶段提交" message={phaseWarning} />
          <Button
            variant="secondary"
            disabled={query.isFetching || history.isFetching}
            onClick={() => void reviewPhaseSubmission()}
          >
            刷新核对阶段记录
          </Button>
        </div>
      )}
      {conflict &&
        (editing ? (
          <ConflictReview
            draft={`名称：${form.name}\n计划：${form.plannedStartDate} 至 ${form.plannedEndDate}\n\n目标：\n${form.goalMd}`}
            load={async () => {
              const result = await query.refetch();
              if (!result.data || result.isError) throw new Error('Latest iteration unavailable');
              const value = result.data;
              return {
                version: value.version,
                content: `名称：${value.name}\n计划：${value.plannedStartDate} 至 ${value.plannedEndDate}\n\n目标：\n${value.goalMd ?? ''}`,
              };
            }}
            onReviewed={(version) => {
              setEditVersion(version);
              setConflict(false);
              setError(null);
              setLocalError(null);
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
                  setLocalError(null);
                }
              });
            }}
          >
            加载最新迭代
          </Button>
        ))}

      <header className="@container flex flex-col gap-3">
        <div className="grid min-w-0 gap-3 @xl:grid-cols-[minmax(0,1fr)_auto] @xl:items-center @xl:gap-x-6">
          <div className="flex min-w-0 items-center gap-2">
            <Tooltip>
              <TooltipTrigger
                render={
                  <Link
                    to={returnPath ?? paths.project(tenantId, projectId) + '/iterations'}
                    state={pageScrollReturnState}
                    aria-label={returnPath ? '返回来源' : '返回迭代列表'}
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
                disabled={acting || readOnly}
                value={form.name}
                onChange={(event) =>
                  setForm((previous) => ({ ...previous, name: event.target.value }))
                }
                aria-label="迭代名称"
                maxLength={120}
                onBlur={(event) => {
                  if (editing !== 'title' || acting || conflict || readOnly) return;
                  if (
                    event.relatedTarget instanceof Element &&
                    event.relatedTarget.closest('[data-unsaved-navigation-confirmation]')
                  )
                    return;
                  if (form.name.trim() === original.name) cancelEdit();
                  else void submitEdit();
                }}
                onSave={() => void submitEdit()}
                onCancel={() => cancelEdit()}
              />
            ) : (
              <h1
                aria-label={iteration.name}
                className="h-8 min-w-0 text-[18px] leading-8 font-semibold tracking-tight"
              >
                {!readOnly ? (
                  <TruncatedText
                    text={iteration.name}
                    render={
                      <button
                        type="button"
                        aria-label="编辑迭代名称"
                        disabled={acting}
                        onClick={() => beginEdit('title')}
                        className="group flex h-8 max-w-full items-center gap-2 rounded-sm text-left hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none"
                      />
                    }
                  >
                    <span data-overflow-text className="min-w-0 truncate">
                      {iteration.name}
                    </span>
                    <EditIcon className="size-3.5 shrink-0 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 [@media(hover:none)]:opacity-100" />
                  </TruncatedText>
                ) : (
                  <TruncatedText text={iteration.name} />
                )}
              </h1>
            )}
            <span className="shrink-0 whitespace-nowrap font-mono text-xs text-muted-foreground">
              {iteration.code}
            </span>
          </div>
          {!readOnly && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {previousPhases.length > 0 && (
                <Select<IterationStatus>
                  value={null}
                  disabled={operationsDisabled}
                  onValueChange={(value) => {
                    const phase = previousPhases.find((candidate) => candidate === value);
                    if (phase) setActionTarget(phase);
                  }}
                >
                  <OperationTooltip
                    hint={operationsDisabled ? disabledHint : '选择要回退到的阶段，并填写原因。'}
                  >
                    <SelectTrigger aria-label="回退迭代阶段">
                      <RotateCcw aria-hidden="true" data-icon="inline-start" className="mr-1.5" />
                      <SelectValue placeholder="回退阶段" />
                    </SelectTrigger>
                  </OperationTooltip>
                  <SelectContent>
                    {previousPhases.map((phase) => (
                      <SelectItem key={phase} value={phase}>
                        {iterationStatusLabels[phase]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {iteration.status === 'not_started' && !iteration.actualStartedAt && (
                <OperationTooltip hint={operationsDisabled ? disabledHint : deleteHint}>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={operationsDisabled || hasIterationItems}
                    onClick={() => setDeleteOpen(true)}
                  >
                    <Trash2 aria-hidden="true" data-icon="inline-start" />
                    删除迭代
                  </Button>
                </OperationTooltip>
              )}
              {nextPhase && (
                <OperationTooltip hint={operationsDisabled ? disabledHint : advanceHint}>
                  <Button
                    type="button"
                    size="sm"
                    disabled={operationsDisabled}
                    onClick={() => {
                      if (nextPhase === 'published') {
                        setActionTarget(nextPhase);
                        return;
                      }
                      void run(
                        () =>
                          transitionIteration(
                            tenantId,
                            projectId,
                            iterationId,
                            {
                              version: iteration.version,
                              to: nextPhase,
                            },
                            crypto.randomUUID(),
                          ),
                        '迭代阶段变更未完成，请重试。',
                        true,
                      );
                    }}
                  >
                    <AdvanceIcon aria-hidden="true" data-icon="inline-start" />
                    {advancingToRelease ? '标记已发布' : `进入${iterationStatusLabels[nextPhase]}`}
                  </Button>
                </OperationTooltip>
              )}
            </div>
          )}
          <div className="@container/iteration-progress w-full min-w-0 @xl:col-span-full">
            <IterationStatusProgress status={iteration.status} />
          </div>
        </div>
        {archived && (
          <Alert>
            <AlertTitle>项目已归档</AlertTitle>
            <AlertDescription>业务内容只读；如需修改请先恢复项目。</AlertDescription>
          </Alert>
        )}
        {iteration.status === 'published' && !archived && (
          <Alert>
            <AlertTitle>迭代已发布</AlertTitle>
            <AlertDescription>
              发布记录保留当时的风险和说明。未完成事项可按各自规则人工调整。
            </AlertDescription>
          </Alert>
        )}
        <FeedbackDialog
          title="操作未完成"
          message={localError}
          onClose={() => setLocalError(null)}
        />
        {error && <FeedbackDialog title="操作未完成" message={error} />}
      </header>
      <SummaryCards iteration={iteration} />
      <div className="flex min-w-0 flex-col">
        <IterationSection className="gap-2">
          <IterationSectionHeader>
            <div className="flex min-h-7 items-center gap-1">
              <IterationSectionTitle>计划与实际</IterationSectionTitle>
              {fieldEditButton('dates', '编辑计划日期')}
            </div>
          </IterationSectionHeader>
          <IterationSectionContent>
            <FieldGroup className="flex-row flex-wrap items-start gap-x-8 gap-y-3">
              <Field orientation="horizontal" className="min-h-7 w-auto min-w-0">
                <FieldLabel className="shrink-0">计划区间</FieldLabel>
                {editing === 'dates' ? (
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <DatePicker
                      disabled={acting || readOnly}
                      ariaLabel="计划开始"
                      className="h-7 w-auto max-w-full px-2"
                      value={form.plannedStartDate || null}
                      onChange={(value) =>
                        setForm((previous) => ({
                          ...previous,
                          plannedStartDate: value ?? '',
                        }))
                      }
                    />
                    <span aria-hidden="true" className="text-sm text-muted-foreground">
                      ~
                    </span>
                    <DatePicker
                      disabled={acting || readOnly}
                      ariaLabel="计划结束"
                      className="h-7 w-auto max-w-full px-2"
                      value={form.plannedEndDate || null}
                      onChange={(value) =>
                        setForm((previous) => ({
                          ...previous,
                          plannedEndDate: value ?? '',
                        }))
                      }
                    />
                  </div>
                ) : (
                  <p className="text-sm">{plannedRange}</p>
                )}
              </Field>
              <Field orientation="horizontal" className="min-h-7 w-auto min-w-0">
                <FieldLabel className="shrink-0">实际执行</FieldLabel>
                <p className="text-sm">{executionLabel(iteration.currentExecution)}</p>
              </Field>
            </FieldGroup>
            {editing === 'dates' && <div className="mt-3">{editControls}</div>}
          </IterationSectionContent>
        </IterationSection>
        <IterationSection>
          <IterationSectionHeader>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-1">
                <IterationSectionTitle>目标</IterationSectionTitle>
                {fieldEditButton('goalMd', '编辑迭代目标')}
              </div>
              {editing === 'goalMd' && (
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
          </IterationSectionHeader>
          <IterationSectionContent>
            {editing === 'goalMd' ? (
              <>
                {preview ? (
                  <MarkdownPreview source={form.goalMd} />
                ) : (
                  <MarkdownEditor
                    disabled={acting || readOnly}
                    value={form.goalMd}
                    placeholder="简要说明本迭代要达成的目标"
                    onChange={(goalMd) => setForm((previous) => ({ ...previous, goalMd }))}
                    height={240}
                    ariaLabel="迭代目标"
                  />
                )}
                <div className="mt-3">{editControls}</div>
              </>
            ) : iteration.goalMd?.trim() ? (
              <MarkdownPreview source={iteration.goalMd} />
            ) : (
              <p className="text-sm text-muted-foreground">暂无目标。</p>
            )}
          </IterationSectionContent>
        </IterationSection>
        <IterationRequirements
          tenantId={tenantId}
          projectId={projectId}
          iterationId={iterationId}
        />
        <IterationSection>
          <IterationSectionHeader>
            <IterationSectionTitle>阶段与发布记录</IterationSectionTitle>
          </IterationSectionHeader>
          <IterationSectionContent>
            {history.isError && (
              <FeedbackDialog
                message={
                  history.isFetchNextPageError
                    ? '更多阶段记录加载失败，已加载内容已保留。'
                    : '阶段记录加载失败，请重试。'
                }
                eventKey={history.errorUpdatedAt}
              />
            )}
            {history.isError && !history.isFetchNextPageError && (
              <Button variant="secondary" size="sm" onClick={() => void history.refetch()}>
                重新加载阶段记录
              </Button>
            )}
            {history.isPending && (
              <p role="status" className="text-sm text-muted-foreground">
                正在加载记录…
              </p>
            )}
            {history.data?.pages.every((page) => page.items.length === 0) && (
              <p className="text-sm text-muted-foreground">暂无阶段操作记录。</p>
            )}
            <ol className="flex flex-col divide-y divide-dashed">
              {history.data?.pages
                .flatMap((page) => page.items)
                .map((record) => (
                  <li key={record.id} className="flex flex-col gap-1 py-2 text-sm">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <strong>
                        {iterationStatusLabels[record.from]} → {iterationStatusLabels[record.to]}
                      </strong>
                      <span className="min-w-0 text-xs break-words text-muted-foreground">
                        {record.actor.displayName} · {instantLabel(record.createdAt)}
                      </span>
                    </div>
                    {record.reasonMd && <MarkdownPreview source={record.reasonMd} />}
                    {record.to === 'published' && (
                      <details
                        className="text-xs"
                        open={expandedHistory === record.id}
                        onToggle={(event) => {
                          const opened = event.currentTarget.open;
                          setExpandedHistory((previous) =>
                            opened ? record.id : previous === record.id ? null : previous,
                          );
                        }}
                      >
                        <summary className="cursor-pointer">查看发布时的风险</summary>
                        {expandedHistory === record.id && historyRisk.isError && (
                          <>
                            <FeedbackDialog
                              message="阶段风险记录读取失败。"
                              eventKey={historyRisk.errorUpdatedAt}
                            />
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => void historyRisk.refetch()}
                            >
                              重新加载风险记录
                            </Button>
                          </>
                        )}
                        {expandedHistory === record.id && historyRisk.isPending && (
                          <p role="status">正在读取风险记录…</p>
                        )}
                        {expandedHistory === record.id && !historyRisk.isError && risks && (
                          <ReleaseRisks tenantId={tenantId} projectId={projectId} risks={risks} />
                        )}
                      </details>
                    )}
                  </li>
                ))}
            </ol>
            {history.hasNextPage && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={history.isFetchingNextPage}
                onClick={() => void history.fetchNextPage()}
              >
                加载更多记录
              </Button>
            )}
          </IterationSectionContent>
        </IterationSection>
      </div>
      {actionTarget && (
        <IterationActionDialog
          tenantId={tenantId}
          projectId={projectId}
          iterationId={iterationId}
          pending={pending}
          onPending={setPending}
          onExpired={() => {
            setPending(null);
            setActionTarget(null);
            setPhaseWarning('原提交已超过可重试期限，请刷新核对当前阶段和操作记录。');
          }}
          target={actionTarget}
          version={iteration.version}
          onOpenChange={(open) => {
            if (!open) {
              setActionTarget(null);
              if (pending) {
                void query.refetch();
                void history.refetch();
              }
            }
          }}
          onSaved={() =>
            void invalidateIterationScope(queryClient, tenantId, projectId, iterationId)
          }
        />
      )}
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg">删除迭代</DialogTitle>
            <DialogDescription>
              仅从未开始且无需求、无任务的计划可删除；删除后不可恢复。范围历史事件保留稳定迭代编码。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="border-t pt-4">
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
                    deleteIteration(
                      tenantId,
                      projectId,
                      iterationId,
                      iteration.version,
                      crypto.randomUUID(),
                    ),
                  '删除迭代未完成，请重试。',
                ).then((deleted) => {
                  if (deleted)
                    void navigate(paths.project(tenantId, projectId) + '/iterations', {
                      replace: true,
                    });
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
