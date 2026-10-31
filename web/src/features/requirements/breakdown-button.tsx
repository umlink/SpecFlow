import { Link } from 'react-router';
import { paths } from '@/lib/paths';
import { requirementTasksPath, withDetailReturn } from '@/lib/detail-navigation';
import { aiFailureMessage, aiUnavailableMessage } from '@/features/ai/availability-notice';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Sparkles } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { ApiError, isAbortError } from '@/lib/api/client';
import { clientErrorCodes, serverErrorCodes } from '@/lib/api/error-codes';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { useSession } from '@/lib/auth/session';
import { resourceTreeQuery } from './resource-queries';
import { aiAvailabilityQuery, featureAvailability } from '@/features/ai/availability';
import {
  confirmBreakdown,
  generateBreakdown,
  getBreakdownRequest,
  cancelBreakdownRequest,
} from '@/features/ai/api';
import { invalidateRequirementScope } from './queries';
import type { BreakdownDraft, BreakdownResult, BreakdownProgress } from '@/features/ai/schemas';

const priorities = ['P0', 'P1', 'P2', 'P3'] as const;

/** Hours arrive as a decimal string; an empty field means "not estimated". */
function estimateValue(value: string | null): string {
  return value ?? '';
}
function normaliseEstimate(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? parsed.toFixed(2) : null;
}
function draftIssue(draft: BreakdownDraft): string | null {
  if (!draft.title.trim()) return '标题不能为空';
  const raw = estimateValue(draft.estimateHours).trim();
  if (raw && !normaliseEstimate(raw)) return '预估工时需为大于 0 的数字';
  return null;
}

export function BreakdownDialog({
  tenantId,
  projectId,
  requirementId,
  requirementVersion,
  open,
  onOpenChange,
}: {
  tenantId: string;
  projectId: string;
  requirementId: string;
  requirementVersion: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [drafts, setDrafts] = useState<BreakdownDraft[]>([]);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [created, setCreated] = useState<{ id: string }[]>([]);
  const [evaluation, setEvaluation] = useState<Extract<
    BreakdownResult,
    { status: 'success' }
  > | null>(null);
  const [prdIds, setPrdIds] = useState<string[]>([]);
  const [generationLocked, setGenerationLocked] = useState(false);
  const [confirmationLocked, setConfirmationLocked] = useState(false);
  const [progress, setProgress] = useState<BreakdownProgress | null>(null);
  const [liveRequest, setLiveRequest] = useState<string | null>(null);
  const connection = useRef<AbortController | null>(null);
  useEffect(() => () => connection.current?.abort(), []);
  const prds = useQuery({
    ...resourceTreeQuery({ tenantId, projectId, requirementId }, 'prd'),
    enabled: open,
  });
  const files = prds.data?.items.filter((n) => n.nodeType === 'file') ?? [];
  const fileLabel = (file: (typeof files)[number]) => {
    const names = [file.name];
    let parentId = file.parentId;
    for (let depth = 0; parentId && depth < 3; depth++) {
      const parent = prds.data?.items.find((n) => n.id === parentId);
      if (!parent) break;
      names.unshift(parent.name);
      parentId = parent.parentId;
    }
    return names.join(' / ');
  };
  const generationAttempt = useRef<{
    key: string;
    version: number;
    selectedPrds: Array<{ resourceId: string; contentRevision: number }>;
  } | null>(null);
  const confirmationAttempt = useRef<{
    key: string;
    body: { requestId: string; sourceVersion: number; tasks: BreakdownDraft[] };
  } | null>(null);
  const outcomeUnknown = (error: unknown) =>
    !(error instanceof ApiError) ||
    error.code === clientErrorCodes.NETWORK_ERROR ||
    (error.status !== null && error.status >= 500 && (error.status === 500 || !error.aiRequestId));
  function updateDraft(index: number, patch: Partial<BreakdownDraft>): void {
    setDrafts((previous) =>
      previous.map((draft, current) => (current === index ? { ...draft, ...patch } : draft)),
    );
  }
  // Drafts are cleared right after a successful create, so guard against a
  // stale selection instead of assuming the index still exists.
  const selectedIssues = selected
    .flatMap((index) => {
      const draft = drafts[index];
      return draft ? [{ index, issue: draftIssue(draft) }] : [];
    })
    .filter((entry) => entry.issue !== null);
  const generate = useMutation({
    mutationFn: async () => {
      setGenerationLocked(true);
      setProgress(null);
      setMessage(null);
      const controller = new AbortController();
      connection.current = controller;
      if (!generationAttempt.current && prdIds.some((id) => !files.some((file) => file.id === id)))
        throw new ApiError(409, serverErrorCodes.SOURCE_CHANGED, '所选 PRD 已变化，请重新选择。');
      generationAttempt.current ??= {
        key: crypto.randomUUID(),
        version: requirementVersion,
        selectedPrds: files
          .filter((n) => prdIds.includes(n.id))
          .map((n) => ({ resourceId: n.id, contentRevision: n.contentRevision })),
      };
      const attempt = generationAttempt.current;
      const result = await generateBreakdown(
        tenantId,
        projectId,
        requirementId,
        attempt.version,
        attempt.key,
        attempt.selectedPrds,
        {
          signal: controller.signal,
          onProgress: (event) => {
            if (controller.signal.aborted) return;
            if (event.type === 'started') setLiveRequest(event.requestId);
            else setProgress(event.type === 'reset' ? null : event.progress);
          },
        },
      );
      controller.signal.throwIfAborted();
      return result;
    },
    onSuccess: (result) => {
      setMessage(null);
      setCreated([]);
      setProgress(null);
      if (result.status === 'success') {
        setGenerationLocked(false);
        generationAttempt.current = null;
        setLiveRequest(null);
        setEvaluation(result);
        setDrafts(
          result.drafts.map((draft) => ({
            title: draft.title,
            descriptionMd: draft.descriptionMd,
            priority: draft.priority,
            estimateHours: draft.estimateHours,
          })),
        );
        setRequestId(result.requestId);
        setSelected(result.drafts.map((_, index) => index));
      } else {
        setLiveRequest(result.requestId);
        setMessage('模型仍在生成。可检查上次请求，结果不会自动写入任务。');
      }
    },
    onError: (error: unknown) => {
      if (isAbortError(error)) return;
      void queryClient.invalidateQueries({ queryKey: ['tenant', tenantId, 'ai', 'availability'] });
      setProgress(null);
      if (!outcomeUnknown(error)) {
        generationAttempt.current = null;
        setGenerationLocked(false);
        setLiveRequest(null);
      }
      if (error instanceof ApiError && error.code === 1012)
        setMessage('需求、所选资料或已有任务已变化，请刷新资料后重新评估。本人草稿已保留。');
      else if (error instanceof ApiError && error.code === serverErrorCodes.FIELD_VALIDATION)
        setMessage('拆解参数未被接受，请刷新页面后重新选择参考资料；若仍失败，请联系管理员。');
      else if (error instanceof ApiError && error.code === serverErrorCodes.AI_INPUT_TOO_LARGE)
        setMessage('所选资料或任务内容超出模型预算，请减少参考 PRD 或缩小需求范围后重试。');
      else if (error instanceof ApiError && typeof error.code === 'number')
        setMessage(aiFailureMessage(error));
      else setMessage('拆解未完成，请稍后重试。');
    },
  });
  const recover = useMutation({
    mutationFn: async () => {
      const attempt = generationAttempt.current;
      if (!attempt) return;
      const controller = new AbortController();
      connection.current = controller;
      try {
        const result = await getBreakdownRequest(
          tenantId,
          projectId,
          requirementId,
          attempt.key,
          controller.signal,
        );
        controller.signal.throwIfAborted();
        if (result.status === 'processing') {
          setLiveRequest(result.requestId);
          setMessage('原请求仍在处理中，可等待或停止；不会重复生成。');
        } else {
          generationAttempt.current = null;
          setGenerationLocked(false);
          setLiveRequest(null);
          setMessage(
            result.status === 'success'
              ? '上次拆解已完成，但临时草稿无法恢复。可重新评估后生成，不会自动创建任务。'
              : '上次请求已结束，可重新发起拆解。',
          );
        }
      } catch (error) {
        if (isAbortError(error)) return;
        if (error instanceof ApiError && error.status === 404) generate.mutate();
        else throw error;
      }
    },
    onError: () => setMessage('原请求状态读取失败，请稍后再检查，不要重复生成。'),
  });
  const stop = useMutation({
    mutationFn: async () => {
      if (liveRequest) {
        const result = await cancelBreakdownRequest(
          tenantId,
          projectId,
          requirementId,
          liveRequest,
        );
        generationAttempt.current = null;
        setGenerationLocked(false);
        setLiveRequest(null);
        setMessage(
          result.status === 'success'
            ? '拆解已完成，临时结果如未显示可重新评估。'
            : '已停止拆解，已发生用量仍计入。',
        );
      } else setMessage('已停止连接，请检查上次请求以确认最终状态。');
      connection.current?.abort();
      setProgress(null);
    },
    onError: () => {
      connection.current?.abort();
      setProgress(null);
      setGenerationLocked(true);
      setMessage('停止结果尚未确定，请检查上次请求。');
    },
  });
  function close() {
    connection.current?.abort();
    connection.current = null;
    setProgress(null);
    setLiveRequest(null);
    setDrafts([]);
    setRequestId(null);
    setMessage(null);
    setCreated([]);
    onOpenChange(false);
  }
  const confirm = useMutation({
    mutationFn: () => {
      setConfirmationLocked(true);
      confirmationAttempt.current ??= {
        key: crypto.randomUUID(),
        body: {
          requestId: requestId ?? '',
          sourceVersion: evaluation?.sourceVersion ?? requirementVersion,
          tasks: selected.flatMap((index) => {
            const draft = drafts[index];
            return draft
              ? [
                  {
                    ...draft,
                    title: draft.title.trim(),
                    descriptionMd: draft.descriptionMd?.trim() || null,
                    estimateHours: normaliseEstimate(estimateValue(draft.estimateHours)),
                  },
                ]
              : [];
          }),
        },
      };
      const attempt = confirmationAttempt.current;
      return confirmBreakdown(tenantId, projectId, requirementId, attempt.body, attempt.key);
    },
    onSuccess: async (result) => {
      setConfirmationLocked(false);
      confirmationAttempt.current = null;
      setEvaluation(null);
      setCreated(result.createdTasks);
      setDrafts([]);
      setSelected([]);
      setRequestId(null);
      await Promise.all([
        invalidateRequirementScope(queryClient, tenantId, projectId, requirementId),
        queryClient.invalidateQueries({
          queryKey: ['tenant', tenantId, 'project', projectId, 'tasks'],
        }),
        queryClient.invalidateQueries({
          queryKey: ['tenant', tenantId, 'project', projectId, 'dashboard'],
        }),
      ]);
    },
    onError: (error: unknown) => {
      if (isAbortError(error)) return;
      if (!outcomeUnknown(error)) {
        confirmationAttempt.current = null;
        setConfirmationLocked(false);
      }
      setMessage(
        error instanceof ApiError && error.code === serverErrorCodes.SOURCE_CHANGED
          ? '参考资料或已有任务已变化，请重新评估。本人草稿已保留。'
          : error instanceof ApiError
            ? error.message
            : '创建结果尚未确定，请检查上次提交。',
      );
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
        else onOpenChange(true);
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>AI 需求拆解</DialogTitle>
          <DialogDescription>
            综合需求说明、所选 PRD、交互稿与已有任务，评估覆盖和缺口；勾选草稿并确认后创建任务。AI
            生成，需人工核对。
          </DialogDescription>
        </DialogHeader>
        {message && (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertDescription>{message}</AlertDescription>
          </Alert>
        )}
        {!evaluation && (
          <section className="space-y-3 rounded-lg border p-4" aria-label="选择分析资料">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">参考 PRD（可多选）</span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={generate.isPending || generationLocked}
                  onClick={() => setPrdIds(files.map((f) => f.id))}
                >
                  全选
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={generate.isPending || generationLocked}
                  onClick={() => setPrdIds([])}
                >
                  清空
                </Button>
              </div>
            </div>
            {prds.isPending ? (
              <p className="text-sm text-muted-foreground">正在加载 PRD 列表…</p>
            ) : prds.isError ? (
              <p role="alert" className="text-sm text-destructive">
                PRD 列表读取失败。
                <Button variant="ghost" onClick={() => void prds.refetch()}>
                  重试
                </Button>
              </p>
            ) : files.length ? (
              <div className="max-h-40 space-y-2 overflow-y-auto">
                {files.map((file) => (
                  <label key={file.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={prdIds.includes(file.id)}
                      disabled={generate.isPending || generationLocked}
                      onChange={(event) =>
                        setPrdIds((ids) =>
                          event.target.checked
                            ? [...ids, file.id]
                            : ids.filter((id) => id !== file.id),
                        )
                      }
                    />
                    <span className="break-all">{fileLabel(file)}</span>
                  </label>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">当前需求暂无 PRD。</p>
            )}
            <p className="text-xs text-muted-foreground">
              {prdIds.length ? `已选择 ${prdIds.length} 份 PRD。` : '未选择 PRD，本次不参考 PRD。'}
              始终参考需求说明、全部交互稿及已有任务描述。交互稿仅分析静态结构，不含脚本运行、图片与视觉效果。
            </p>
          </section>
        )}
        {evaluation && (
          <section className="space-y-3" aria-label="需求覆盖评估">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-medium">覆盖评估</h3>
              <Button
                variant="outline"
                size="sm"
                disabled={confirm.isPending || confirmationLocked}
                onClick={() => {
                  setEvaluation(null);
                  setRequestId(null);
                  setSelected([]);
                  setMessage(null);
                  void prds.refetch();
                }}
              >
                调整资料并重新评估
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              本次参考：{evaluation.sources.map((s) => s.name).join('、')}
              ；关联任务包含描述。交互稿仅静态分析。
            </p>
            <div className="space-y-2">
              {evaluation.assessment.map((item, index) => (
                <div key={index} className="rounded-lg border p-3">
                  <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                    <span className="rounded bg-muted px-2 py-0.5 text-xs">
                      {
                        {
                          covered: '已覆盖',
                          partial: '部分覆盖',
                          uncovered: '未覆盖',
                          uncertain: '待确认',
                        }[item.coverage]
                      }
                    </span>
                    <span className="font-medium">{item.requirement}</span>
                  </div>
                  <MarkdownPreview source={item.explanation} />
                  <p className="mt-2 text-xs text-muted-foreground">
                    依据：
                    {item.sourceIds
                      .map(
                        (id) =>
                          evaluation.sources.find((s) => s.sourceId === id)?.name ?? '来源不可用',
                      )
                      .join('、')}
                    {item.taskIds.length > 0 && ` · 关联 ${item.taskIds.length} 个已有任务`}
                  </p>
                </div>
              ))}
            </div>
            {evaluation.questions.length > 0 && (
              <div className="rounded-lg border p-3">
                <h4 className="mb-2 text-sm font-medium">待确认问题</h4>
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {evaluation.questions.map((q, i) => (
                    <li key={i}>{q}</li>
                  ))}
                </ul>
              </div>
            )}
            {drafts.length === 0 && (
              <Alert>
                <AlertTitle>本次无需新增任务，或需要先澄清</AlertTitle>
                <AlertDescription>
                  请结合覆盖评估与待确认问题核对；本次没有创建任务。
                </AlertDescription>
              </Alert>
            )}
          </section>
        )}
        {created.length > 0 && (
          <Alert>
            <AlertTitle>已创建 {created.length} 个任务</AlertTitle>
            <AlertDescription>
              <p>任务已创建，可以继续推进执行；未确认草稿已清理。</p>
              <div className="flex flex-wrap gap-2">
                {created.map((task, index) => (
                  <Button
                    key={task.id}
                    size="sm"
                    variant="outline"
                    render={
                      <Link
                        onClick={close}
                        to={withDetailReturn(
                          paths.task(tenantId, projectId, task.id),
                          `${paths.requirement(tenantId, projectId, requirementId)}?tab=overview#related-tasks`,
                        )}
                      />
                    }
                  >
                    查看本次任务 {index + 1}
                  </Button>
                ))}
                <Button
                  size="sm"
                  variant="outline"
                  render={
                    <Link
                      onClick={close}
                      to={requirementTasksPath(tenantId, projectId, requirementId)}
                    />
                  }
                >
                  查看全部关联任务
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        )}
        {generate.isPending && (
          <section
            aria-label="拆解流式进度"
            className="space-y-3 rounded-lg border border-dashed p-4"
            aria-live="polite"
          >
            <p className="text-sm font-medium">正在拆解 · 临时预览，尚未校验</p>
            {!progress && (
              <p className="text-sm text-muted-foreground">正在读取参考资料并等待模型输出…</p>
            )}
            {progress?.assessment.map((item, index) => (
              <article key={index} className="space-y-1 text-sm">
                <h4 className="font-medium">{item.requirement || '正在评估覆盖…'}</h4>
                <p className="whitespace-pre-wrap break-words">{item.explanation}</p>
              </article>
            ))}
            {Boolean(progress?.questions.length) && (
              <div className="space-y-1 text-sm">
                <h4 className="font-medium">待澄清问题</h4>
                {progress?.questions.map((text, index) => (
                  <p key={index} className="whitespace-pre-wrap break-words">
                    {text}
                  </p>
                ))}
              </div>
            )}
            {progress?.drafts.map((draft, index) => (
              <article key={index} className="space-y-1 rounded-md border p-3 text-sm">
                <h4 className="font-medium">
                  任务草稿 {index + 1} · {draft.title || '正在生成标题…'}
                </h4>
                <p className="whitespace-pre-wrap break-words">{draft.descriptionMd}</p>
              </article>
            ))}
            <p className="text-xs text-muted-foreground">
              完整校验通过后才能编辑和确认创建；当前没有创建任务。
            </p>
          </section>
        )}
        {!evaluation ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">
              先评估已有任务覆盖，再生成本批 0–8 条增量草稿。估算与优先级为建议值。
            </p>
            <Button
              type="button"
              onClick={() => (generationLocked ? recover.mutate() : generate.mutate())}
              disabled={
                generate.isPending ||
                recover.isPending ||
                stop.isPending ||
                prds.isPending ||
                prds.isError
              }
            >
              {generate.isPending && <Spinner />}
              {generate.isPending
                ? '正在综合评估…'
                : generationLocked
                  ? '检查上次请求'
                  : '开始拆解'}
            </Button>
          </div>
        ) : (
          <fieldset disabled={confirmationLocked} className="flex flex-col gap-2">
            {drafts.map((draft, index) => {
              const issue = selected.includes(index) ? draftIssue(draft) : null;
              return (
                <div
                  key={index}
                  className="flex items-start gap-3 rounded-lg p-3 ring-1 ring-border"
                >
                  <input
                    type="checkbox"
                    className="mt-2 size-4 accent-[var(--primary)]"
                    checked={selected.includes(index)}
                    onChange={(event) =>
                      setSelected((previous) =>
                        event.target.checked
                          ? [...previous, index]
                          : previous.filter((value) => value !== index),
                      )
                    }
                    aria-label={`选择草稿 ${index + 1}`}
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <Input
                      value={draft.title}
                      aria-label={`草稿 ${index + 1} 标题`}
                      aria-invalid={Boolean(issue)}
                      onChange={(event) => updateDraft(index, { title: event.target.value })}
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <Select
                        value={draft.priority}
                        onValueChange={(value) =>
                          updateDraft(index, {
                            priority: value as BreakdownDraft['priority'],
                          })
                        }
                      >
                        <SelectTrigger className="w-28" aria-label={`草稿 ${index + 1} 优先级`}>
                          <SelectValue>{draft.priority}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {priorities.map((priority) => (
                            <SelectItem key={priority} value={priority}>
                              {priority}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Input
                        className="w-28"
                        inputMode="decimal"
                        placeholder="未估"
                        aria-label={`草稿 ${index + 1} 预估工时`}
                        value={estimateValue(draft.estimateHours)}
                        onChange={(event) =>
                          updateDraft(index, { estimateHours: event.target.value || null })
                        }
                      />
                      <span className="text-xs text-muted-foreground">小时</span>
                      {issue && <span className="text-xs text-destructive">{issue}</span>}
                    </div>
                    <Textarea
                      rows={2}
                      placeholder="描述（可选）"
                      aria-label={`草稿 ${index + 1} 描述`}
                      value={draft.descriptionMd ?? ''}
                      onChange={(event) =>
                        updateDraft(index, { descriptionMd: event.target.value || null })
                      }
                    />
                    <p className="text-xs text-muted-foreground">
                      任务依据：
                      {evaluation.drafts[index]?.sourceIds
                        .map(
                          (id) =>
                            evaluation.sources.find((s) => s.sourceId === id)?.name ?? '来源不可用',
                        )
                        .join('、')}
                    </p>
                  </div>
                </div>
              );
            })}
          </fieldset>
        )}
        {selectedIssues.length > 0 && (
          <p className="text-xs text-destructive">
            选中的草稿还有 {selectedIssues.length} 条待修正（标题不能为空，预估工时需大于 0）。
          </p>
        )}
        <DialogFooter>
          {(generate.isPending || liveRequest) && (
            <Button variant="outline" disabled={stop.isPending} onClick={() => stop.mutate()}>
              停止拆解
            </Button>
          )}
          <Button type="button" variant="outline" onClick={close}>
            关闭
          </Button>
          {drafts.length > 0 && (
            <Button
              type="button"
              disabled={selected.length === 0 || selectedIssues.length > 0 || confirm.isPending}
              onClick={() => confirm.mutate()}
            >
              {confirm.isPending && <Spinner />}
              确认创建 {selected.length} 个任务
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
export function BreakdownButton({
  tenantId,
  projectId,
  requirementId,
  requirementVersion,
  primary = false,
}: {
  tenantId: string;
  projectId: string;
  requirementId: string;
  requirementVersion: number;
  primary?: boolean;
}) {
  const session = useSession();
  const [open, setOpen] = useState(false);
  const availability = useQuery(aiAvailabilityQuery(tenantId));
  const feature = featureAvailability(availability.data, 'breakdown');
  const title = feature.available
    ? '用 AI 生成任务草稿，人工确认后创建'
    : aiUnavailableMessage(feature.reason);
  return (
    <>
      <Button
        type="button"
        variant={primary ? 'default' : 'outline'}
        size="sm"
        disabled={!feature.available}
        title={title}
        onClick={() => setOpen(true)}
      >
        <Sparkles data-icon="inline-start" />
        AI 拆解
      </Button>
      {open && (
        <BreakdownDialog
          key={`${tenantId}-${projectId}-${requirementId}-${session.scopeVersion}`}
          tenantId={tenantId}
          projectId={projectId}
          requirementId={requirementId}
          requirementVersion={requirementVersion}
          open={open}
          onOpenChange={setOpen}
        />
      )}
    </>
  );
}
