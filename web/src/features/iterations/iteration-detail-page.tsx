import { FeedbackDialog } from '@/components/common/error-dialog';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { useProjectAccess } from '@/features/projects';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { ConflictReview } from '@/components/business/conflict-review';
import { detailReturnPath } from '@/lib/detail-navigation';
import { useSearchParams } from 'react-router';
import { iterationFormSchema, iterationStatusValues } from './schemas';
import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, Eye, Pencil, Save } from 'lucide-react';
import { StatusBadge } from '@/components/business/status-badge';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { WorkItemAttachmentMedia } from '@/features/work-items/attachment-media';
import {
  IterationSection,
  IterationSectionContent,
  IterationSectionDescription,
  IterationSectionHeader,
  IterationSectionTitle,
} from './iteration-section';
import { ScrollArea } from '@/components/ui/scroll-area';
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
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { paths } from '@/lib/paths';
import { formatHours, formatPercent } from '@/features/projects/format';
import { projectQuery } from '@/features/projects';
import {
  attachIterationFiles,
  deleteIteration,
  transitionIteration,
  updateIterationFields,
} from './api';
import {
  iterationBurndownQuery,
  iterationHistoryQuery,
  iterationDetailQuery,
  invalidateIterationScope,
} from './queries';
import { BurndownChart } from './burndown-chart';
import { DocumentAttachmentsCard } from '@/features/work-items/attachments-card';
import { iterationStatusLabels } from './format';
import type { IterationDetail, IterationStatus } from './schemas';
import { IterationActionDialog, ReleaseRisks } from './iteration-action-dialog';

function DetailSkeleton() {
  return (
    <div role="status" aria-label="正在加载迭代详情" className="flex flex-col gap-4">
      <Skeleton className="h-4 w-32" />
      <div className="flex gap-2">
        <Skeleton className="h-6 w-24" />
        <Skeleton className="h-6 w-20" />
        <Skeleton className="h-6 w-48" />
      </div>
      <Skeleton className="h-8 w-2/3" />
      <div className="flex gap-2">
        <Skeleton className="h-7 w-32" />
        <Skeleton className="h-7 w-24" />
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-28 rounded-lg" />
        ))}
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex flex-col gap-4">
          <Skeleton className="h-40" />
          <Skeleton className="h-64" />
          <Skeleton className="h-20" />
        </div>
        <div className="flex flex-col gap-4">
          <Skeleton className="h-32" />
          <Skeleton className="h-48" />
        </div>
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
function IterationDetailPageBody() {
  const { tenantId = '', projectId = '', iterationId = '' } = useParams();
  const queryClient = useQueryClient();
  const { canManage } = useProjectAccess(tenantId, projectId);
  const actionLock = useRef(false);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const [acting, setActing] = useState(false);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const returnPath = detailReturnPath(params.get('returnTo'), tenantId, projectId);
  const [editVersion, setEditVersion] = useState(0);
  const [conflict, setConflict] = useState(false);
  const query = useQuery(iterationDetailQuery(tenantId, projectId, iterationId));
  const burndown = useQuery(iterationBurndownQuery(tenantId, projectId, iterationId));
  const history = useInfiniteQuery(iterationHistoryQuery(tenantId, projectId, iterationId));
  const project = useQuery(projectQuery(tenantId, projectId));
  const [error, setError] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [editing, setEditing] = useState<'title' | 'goalMd' | 'dates' | null>(null);
  const [preview, setPreview] = useState(false);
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
  async function run(action: () => Promise<unknown>, fallback: string): Promise<boolean> {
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
          <Pencil className="size-3.5" />
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    );
  }
  return (
    <div className="flex min-w-0 w-full flex-col gap-4">
      <UnsavedNavigation dirty={dirty || acting} />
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

      <nav aria-label="面包屑" className="flex items-center gap-2 text-xs text-muted-foreground">
        <Link
          to={returnPath ?? paths.project(tenantId, projectId) + '/iterations'}
          className="hover:text-foreground"
        >
          迭代
        </Link>
        <span aria-hidden="true">/</span>
        <span className="font-mono">{iteration.code}</span>
      </nav>
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary" className="font-mono">
            {iteration.code}
          </Badge>
          <StatusBadge status={iteration.status} label={iterationStatusLabels[iteration.status]} />
          <span className="text-sm text-muted-foreground">计划 {plannedRange}</span>
          {iteration.actualStartedAt && (
            <span className="text-sm text-muted-foreground">
              实际开始 {instantLabel(iteration.actualStartedAt)}
            </span>
          )}
          {iteration.actualEndedAt && (
            <span className="text-sm text-muted-foreground">
              实际结束 {instantLabel(iteration.actualEndedAt)}
            </span>
          )}
        </div>
        {editing === 'title' ? (
          <Input
            ref={titleInputRef}
            disabled={acting || readOnly}
            value={form.name}
            onChange={(event) => setForm((previous) => ({ ...previous, name: event.target.value }))}
            aria-label="迭代名称"
            className="h-8 text-lg font-semibold md:text-lg"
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
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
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
            aria-label={iteration.name}
            className="h-8 min-w-0 truncate text-lg font-semibold tracking-tight"
            title={iteration.name}
          >
            {!readOnly ? (
              <button
                type="button"
                aria-label="编辑迭代名称"
                disabled={acting}
                onClick={() => beginEdit('title')}
                className="group inline-flex h-8 max-w-full items-center gap-2 rounded-sm text-left hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none"
              >
                <span className="min-w-0 truncate">{iteration.name}</span>
                <Pencil
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
                />
              </button>
            ) : (
              iteration.name
            )}
          </h1>
        )}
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
        {!editing && !readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            {nextPhase && (
              <Button
                type="button"
                size="sm"
                disabled={acting}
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
                  );
                }}
              >
                {nextPhase === 'published'
                  ? '标记已发布'
                  : `进入${iterationStatusLabels[nextPhase]}`}
              </Button>
            )}
            {previousPhases.length > 0 && (
              <Select<IterationStatus>
                value={null}
                disabled={acting}
                onValueChange={(value) => {
                  const phase = previousPhases.find((candidate) => candidate === value);
                  if (phase) setActionTarget(phase);
                }}
              >
                <SelectTrigger aria-label="回退迭代阶段">
                  <SelectValue placeholder="回退阶段" />
                </SelectTrigger>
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
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={acting || iteration.requirementCount > 0 || iteration.taskCount > 0}
                title={
                  iteration.requirementCount > 0 || iteration.taskCount > 0
                    ? '迭代内仍有需求或任务；请先移出，再删除该迭代。'
                    : undefined
                }
                onClick={() => setDeleteOpen(true)}
              >
                删除迭代
              </Button>
            )}
          </div>
        )}
        {localError && (
          <Alert variant="destructive">
            <AlertTitle>操作未完成</AlertTitle>
            <AlertDescription>{localError}</AlertDescription>
          </Alert>
        )}
        {error && <FeedbackDialog title="操作未完成" message={error} />}
      </header>
      <SummaryCards iteration={iteration} />
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-6">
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
          <IterationSection>
            <IterationSectionHeader>
              <IterationSectionTitle>燃尽图</IterationSectionTitle>
              <IterationSectionDescription>
                单位为任务数；需求范围变化通过其任务移动影响曲线，需求完成率另列。
              </IterationSectionDescription>
            </IterationSectionHeader>
            <IterationSectionContent className="flex flex-col gap-3">
              {burndown.isPending ? (
                <p role="status" className="text-sm text-muted-foreground">
                  正在加载燃尽数据…
                </p>
              ) : burndown.isError ? (
                <>
                  <FeedbackDialog
                    message="燃尽数据加载失败，请稍后重试。"
                    eventKey={burndown.errorUpdatedAt}
                  />
                  <Button variant="secondary" size="sm" onClick={() => void burndown.refetch()}>
                    重新加载燃尽数据
                  </Button>
                </>
              ) : burndown.data.points.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  尚无燃尽记录；开始迭代并产生任务变化后逐日生成。
                </p>
              ) : (
                <>
                  <BurndownChart burndown={burndown.data} />
                  <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                    {burndown.data.historyInsufficient && (
                      <Badge variant="secondary">历史数据不足，曲线从可得记录开始</Badge>
                    )}
                    {burndown.data.plannedOverdue && <Badge variant="secondary">计划已逾期</Badge>}
                    <span>重开迭代记为新执行段，旧曲线不回写；范围变化当日生效。</span>
                  </div>
                </>
              )}
            </IterationSectionContent>
          </IterationSection>
          <DocumentAttachmentsCard
            tenantId={tenantId}
            projectId={projectId}
            documentType="iteration"
            variant="section"
            hideHints
            iconActions
            documentId={iterationId}
            entityLabel="迭代"
            version={iteration.version}
            onChanged={() =>
              invalidateIterationScope(queryClient, tenantId, projectId, iterationId)
            }
            disabled={readOnly || !canManage}
            onAttach={(mountIds) =>
              attachIterationFiles(tenantId, projectId, iterationId, mountIds, iteration.version)
            }
          />
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <IterationSection>
            <IterationSectionHeader>
              <div className="flex items-center gap-1">
                <IterationSectionTitle>计划与实际</IterationSectionTitle>
                {fieldEditButton('dates', '编辑计划日期')}
              </div>
              <IterationSectionDescription>
                计划日期与实际时刻分开展示。
              </IterationSectionDescription>
            </IterationSectionHeader>
            <IterationSectionContent>
              <FieldGroup>
                {editing === 'dates' ? (
                  <>
                    <Field>
                      <FieldLabel htmlFor="iteration-detail-start">计划开始</FieldLabel>
                      <Input
                        disabled={acting || readOnly}
                        id="iteration-detail-start"
                        type="date"
                        className="h-7 border-transparent bg-secondary text-[13px] shadow-none"
                        value={form.plannedStartDate}
                        onChange={(event) =>
                          setForm((previous) => ({
                            ...previous,
                            plannedStartDate: event.target.value,
                          }))
                        }
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="iteration-detail-end">计划结束</FieldLabel>
                      <Input
                        disabled={acting || readOnly}
                        id="iteration-detail-end"
                        type="date"
                        className="h-7 border-transparent bg-secondary text-[13px] shadow-none"
                        value={form.plannedEndDate}
                        onChange={(event) =>
                          setForm((previous) => ({
                            ...previous,
                            plannedEndDate: event.target.value,
                          }))
                        }
                      />
                    </Field>
                  </>
                ) : (
                  <>
                    <Field>
                      <FieldLabel>计划区间</FieldLabel>
                      <p className="text-sm">{plannedRange}</p>
                    </Field>
                    <Field>
                      <FieldLabel>实际执行</FieldLabel>
                      <p className="text-sm">
                        {iteration.currentExecution
                          ? `${instantLabel(iteration.currentExecution.startedAt)} 起${
                              iteration.currentExecution.endedAt
                                ? `，${instantLabel(iteration.currentExecution.endedAt)} 结束`
                                : '，进行中'
                            }`
                          : '尚未开始'}
                      </p>
                    </Field>
                  </>
                )}
              </FieldGroup>
              {editing === 'dates' && <div className="mt-3">{editControls}</div>}
            </IterationSectionContent>
          </IterationSection>
          <IterationSection>
            <IterationSectionHeader>
              <IterationSectionTitle>阶段与发布记录</IterationSectionTitle>
              <IterationSectionDescription>
                保留当次操作、回退说明和发布风险。
              </IterationSectionDescription>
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
              <ol className="flex flex-col divide-y">
                {history.data?.pages
                  .flatMap((page) => page.items)
                  .map((record) => (
                    <li key={record.id} className="flex flex-col gap-1 py-3 text-sm">
                      <strong>
                        {iterationStatusLabels[record.from]} → {iterationStatusLabels[record.to]}
                      </strong>
                      <span className="text-xs text-muted-foreground">
                        {record.actor.displayName} · {instantLabel(record.createdAt)}
                      </span>
                      {record.reasonMd && <MarkdownPreview source={record.reasonMd} />}
                      {record.risks && (
                        <details className="text-xs">
                          <summary className="cursor-pointer">查看发布时的风险</summary>
                          <ReleaseRisks risks={record.risks} />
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
      </div>
      {actionTarget && (
        <IterationActionDialog
          tenantId={tenantId}
          projectId={projectId}
          iterationId={iterationId}
          target={actionTarget}
          version={iteration.version}
          onOpenChange={(open) => {
            if (!open) setActionTarget(null);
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
export function IterationDetailPage() {
  const { tenantId = '', projectId = '' } = useParams();
  return (
    <WorkItemAttachmentMedia tenantId={tenantId} projectId={projectId}>
      <ScrollArea className="min-h-0 flex-1" contentClassName="pb-1">
        <IterationDetailPageBody />
      </ScrollArea>
    </WorkItemAttachmentMedia>
  );
}
