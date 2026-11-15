import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, History, MessageSquare, Pencil, Save, XIcon } from 'lucide-react';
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
import {
  TaskDetailControlsSlot,
  TaskDetailFooterSlot,
  TaskDetailTitleSlot,
} from '@/features/tasks/task-detail-header-slot';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { transitionDefect, updateDefect } from './api';
import { defectHistoryQuery, defectDetailQuery, invalidateDefectScope } from './queries';
import { canEditDefect } from './permissions';
import type {
  DefectDetail,
  DefectHistory,
  DefectPriority,
  DefectResolution,
  DefectScene,
  DefectSeverity,
  DefectStatus,
} from './schemas';
import { defectPrioritySchema, defectSceneLabels, defectSceneSchema } from './schemas';

const statusLabels: Record<DefectStatus, string> = {
  reported: '待处理',
  in_progress: '处理中',
  waiting_design: '待需求设计',
  ready_for_retest: '已修复',
  closed: '已关闭',
  reopened: '已重开',
};
const severityLabels: Record<DefectSeverity, string> = {
  critical: '致命',
  high: '高',
  medium: '中',
  low: '低',
};
const resolutionLabels: Record<DefectResolution, string> = {
  fixed: '已修复',
  not_a_bug: '不是问题',
  duplicate: '重复缺陷',
  cannot_reproduce: '无法复现',
  wont_fix: '拒绝修复',
  design_change_required: '需求/设计调整',
};
const transitions: Record<DefectStatus, DefectStatus[]> = {
  reported: ['in_progress', 'closed'],
  in_progress: ['waiting_design', 'ready_for_retest', 'closed'],
  waiting_design: ['in_progress', 'closed'],
  ready_for_retest: ['closed', 'reopened'],
  closed: ['reopened'],
  reopened: ['in_progress', 'waiting_design', 'ready_for_retest', 'closed'],
};
/** 服务端要求待需求设计 / 已修复 / 关闭必须携带处理结论；仅开始处理与重开可直接切换。 */
const transitionNeedsResolution = (to: DefectStatus) =>
  to === 'closed' || to === 'waiting_design' || to === 'ready_for_retest';
function resolutionOptionsFor(to: DefectStatus, from: DefectStatus): DefectResolution[] {
  if (to === 'ready_for_retest') return ['fixed'];
  if (to === 'waiting_design') return ['design_change_required'];
  if (to === 'closed')
    return from === 'ready_for_retest'
      ? ['fixed']
      : ['not_a_bug', 'duplicate', 'cannot_reproduce', 'wont_fix'];
  return [];
}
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
  const history = useQuery(defectHistoryQuery(tenantId, projectId, defectId));
  const actionLock = useRef(false);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
      <Alert variant="destructive">
        <AlertTitle>缺陷详情加载失败</AlertTitle>
        <AlertDescription>
          {detail.error instanceof ApiError ? detail.error.message : '请稍后重试。'}
        </AlertDescription>
      </Alert>
    );
  const defect = detail.data;
  const canEdit = canEditDefect(defect, access);
  const nextStatuses = transitions[defect.status];
  async function submitTitle(): Promise<void> {
    if (!titleDraft.trim()) {
      setError('标题不能为空。');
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
    }
  }
  function cancelTitleEdit(): void {
    setTitleEditing(false);
    setError(null);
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
    if (transitionNeedsResolution(value)) {
      const options = resolutionOptionsFor(value, defect.status);
      setResolution(options.length === 1 ? (options[0] as DefectResolution) : '');
      setReasonMd('');
      setError(null);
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
    setEditing(true);
  }
  function cancelBodyEdit(): void {
    setEditing(false);
    setError(null);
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
                }
              });
            }}
          >
            加载最新缺陷
          </Button>
        ))}
      {error && (
        <Alert variant="destructive">
          <AlertTitle>操作未完成</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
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
                  disabled={acting || !canEdit || nextStatuses.length === 0}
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
                    <Pencil />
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
        {defect.resolution && (
          <section className="flex flex-col gap-2">
            <h2 className="text-sm font-medium">处理结论</h2>
            <p className="text-sm text-muted-foreground">{resolutionLabels[defect.resolution]}</p>
            {defect.resolutionReasonMd?.trim() && (
              <MarkdownPreview source={defect.resolutionReasonMd} />
            )}
          </section>
        )}
        {defect.latestFix && (
          <section className="flex flex-col gap-2 text-sm">
            <h2 className="text-sm font-medium">最新修复证据</h2>
            <div className="text-muted-foreground">
              提交：{defect.latestFix.commitSha ?? '未提供'} · 分支：
              {defect.latestFix.branch ?? '未提供'}
            </div>
            {defect.latestFix.pullRequestUrl && (
              <a
                href={defect.latestFix.pullRequestUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-primary hover:underline"
              >
                打开 PR <ExternalLink className="size-3" />
              </a>
            )}
            {defect.latestFix.ciRunUrl && (
              <a
                href={defect.latestFix.ciRunUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-primary hover:underline"
              >
                打开 CI 运行 <ExternalLink className="size-3" />
              </a>
            )}
            {defect.latestFix.summaryMd?.trim() ? (
              <MarkdownPreview source={defect.latestFix.summaryMd} />
            ) : (
              <p className="text-muted-foreground">暂无说明</p>
            )}
          </section>
        )}
        <DefectTabs
          tenantId={tenantId}
          projectId={projectId}
          defect={defect}
          history={history.data}
        />
      </div>
      <TaskDetailFooterSlot>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-xs">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
            <span>
              需求{' '}
              <strong className="font-bold text-foreground">
                {defect.requirement?.code ?? defect.requirementSnapshot?.code ?? '未关联'}
              </strong>
            </span>
            <span>
              发现迭代{' '}
              <strong className="font-bold text-foreground">
                {defect.iteration?.code ?? defect.iterationSnapshot?.code ?? '未排期'}
              </strong>
            </span>
            <span>
              测试用例{' '}
              <strong className="font-bold text-foreground">
                {defect.source?.caseCode ?? '无'}
              </strong>
            </span>
            <span>
              关联任务{' '}
              <strong className="font-bold text-foreground">
                {defect.relatedTaskId ?? '未关联'}
              </strong>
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
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{transitionTarget === 'closed' ? '关闭缺陷' : '状态流转'}</DialogTitle>
            <DialogDescription>
              {transitionTarget === 'closed'
                ? '关闭前请选择处理结论；开发修复完成后标记为已修复，测试人员复测通过后手动关闭。'
                : `转为「${transitionTarget ? statusLabels[transitionTarget] : ''}」需要选择处理结论。`}
            </DialogDescription>
          </DialogHeader>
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
                {resolutionOptionsFor(transitionTarget ?? 'closed', defect.status).map((value) => (
                  <SelectItem key={value} value={value}>
                    {resolutionLabels[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="text-sm font-medium">说明</h2>
            <MarkdownEditor
              value={reasonMd}
              onChange={(next) => setReasonMd(next)}
              height={120}
              ariaLabel="处理说明"
              disabled={acting}
              placeholder="补充处理原因或回归说明（可留空）"
            />
          </section>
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
              onClick={() => {
                setTransitionOpen(false);
                setTransitionTarget(null);
                setError(null);
              }}
            >
              取消
            </Button>
            <Button
              type="button"
              disabled={acting || !resolution}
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

/** 线型页签：评论与状态历史，沿用任务详情弹窗的页签规范。 */
function DefectTabs({
  tenantId,
  projectId,
  defect,
  history,
}: {
  tenantId: string;
  projectId: string;
  defect: DefectDetail;
  history: DefectHistory | undefined;
}) {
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
            状态历史 {count(history?.total)}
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
          {history?.items.length ? (
            history.items.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-1 border-l-2 border-border pl-3 text-sm"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={item.toStatus} label={statusLabels[item.toStatus]} />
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
              </div>
            ))
          ) : (
            <p className="text-sm text-muted-foreground">暂无状态变更记录。</p>
          )}
        </div>
      </TabsContent>
    </Tabs>
  );
}
