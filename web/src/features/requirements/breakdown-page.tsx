import { MarkdownEditor } from '@/components/business/markdown-editor';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  MessageSquarePlus,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { StatusBadge } from '@/components/business/status-badge';
import { PriorityBadge } from '@/components/business/priority-badge';
import { ApiError, isAbortError } from '@/lib/api/client';
import { clientErrorCodes, serverErrorCodes } from '@/lib/api/error-codes';
import { paths } from '@/lib/paths';
import { useSession } from '@/lib/auth/session';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { projectQuery, requirementStatusLabels } from '@/features/projects';
import { aiAvailabilityQuery, featureAvailability } from '@/features/ai/availability';
import { AiAvailabilityNotice, aiFailureMessage } from '@/features/ai/availability-notice';
import {
  cancelBreakdownRequest,
  confirmBreakdown,
  getBreakdownRequest,
  sendBreakdownMessage,
} from '@/features/ai/api';
import type { BreakdownDraft, BreakdownMessage, BreakdownResult } from '@/features/ai/schemas';
import { invalidateRequirementScope, requirementDetailQuery } from './queries';
import { resourceTreeQuery } from './resource-queries';

const priorities = ['P0', 'P1', 'P2', 'P3'] as const;
type SuccessResult = Extract<BreakdownResult, { status: 'success' }>;
type Source = SuccessResult['sources'][number];
type DraftWithSources = BreakdownDraft & { sourceIds: string[] };
type Turn = {
  id: string;
  role: 'user' | 'assistant';
  contentMd: string;
  status: 'sending' | 'done' | 'failed' | 'processing';
  requestId?: string;
  result?: SuccessResult;
};
type DraftSet = {
  requestId: string;
  sourceVersion: number;
  drafts: DraftWithSources[];
  sources: Source[];
};
const suggestions = [
  '请概括这个需求的目标、用户和主要流程。',
  '对照现有任务，指出未覆盖的验收点并给出补充任务。',
  '结合 PRD 和交互稿，拆解出可执行的任务草稿。',
];
const coverageLabels: Record<
  Extract<SuccessResult, { status: 'success' }>['assessment'][number]['coverage'],
  string
> = {
  covered: '已覆盖',
  partial: '部分覆盖',
  uncovered: '未覆盖',
  uncertain: '待确认',
};
const estimateValue = (value: string | null) => value ?? '';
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
function outcomeUnknown(error: unknown): boolean {
  return (
    !(error instanceof ApiError) ||
    error.code === clientErrorCodes.NETWORK_ERROR ||
    (error.status !== null && error.status >= 500 && (error.status === 500 || !error.aiRequestId))
  );
}
function PageSkeleton() {
  return (
    <div
      role="status"
      aria-label="正在加载 AI 拆解"
      className="grid gap-4 lg:grid-cols-[1fr_320px]"
    >
      <Skeleton className="h-[520px] rounded-xl" />
      <Skeleton className="h-[360px] rounded-xl" />
      <span className="sr-only">正在加载 AI 拆解</span>
    </div>
  );
}

export function BreakdownPage() {
  const { tenantId = '', projectId = '', requirementId = '' } = useParams();
  const session = useSession();
  const key = `${session.scopeVersion}:${tenantId}:${projectId}:${requirementId}`;
  return (
    <BreakdownPageBody
      key={key}
      tenantId={tenantId}
      projectId={projectId}
      requirementId={requirementId}
    />
  );
}

function BreakdownPageBody({
  tenantId,
  projectId,
  requirementId,
}: {
  tenantId: string;
  projectId: string;
  requirementId: string;
}) {
  const queryClient = useQueryClient();
  const scope = { tenantId, projectId, requirementId };
  const requirement = useQuery(requirementDetailQuery(tenantId, projectId, requirementId));
  const project = useQuery(projectQuery(tenantId, projectId));
  const prds = useQuery(resourceTreeQuery(scope, 'prd'));
  const prototypes = useQuery(resourceTreeQuery(scope, 'prototype'));
  const availability = useQuery(aiAvailabilityQuery(tenantId));
  const gate = featureAvailability(availability.data, 'breakdown');
  const archived = project.data?.status === 'archived';
  const blocked = archived || requirement.data?.status === 'cancelled';
  const files = useMemo(
    () => prds.data?.items.filter((node) => node.nodeType === 'file') ?? [],
    [prds.data],
  );
  const prototypeCount =
    prototypes.data?.items.filter((node) => node.nodeType === 'file').length ?? 0;
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState('');
  const [selectedPrds, setSelectedPrds] = useState<string[]>([]);
  const [draftSet, setDraftSet] = useState<DraftSet | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [liveRequest, setLiveRequest] = useState<string | null>(null);
  const [created, setCreated] = useState<{ id: string }[]>([]);
  const [confirmLocked, setConfirmLocked] = useState(false);
  const [confirmUnknown, setConfirmUnknown] = useState(false);
  const [keepCompleted, setKeepCompleted] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const connection = useRef<AbortController | null>(null);
  const attempt = useRef<{
    key: string;
    messages: BreakdownMessage[];
    selectedPrds: Array<{ resourceId: string; contentRevision: number }>;
    requestId?: string;
  } | null>(null);
  const confirmation = useRef<{
    key: string;
    body: { requestId: string; sourceVersion: number; tasks: BreakdownDraft[] };
  } | null>(null);
  const chatEnd = useRef<HTMLDivElement | null>(null);
  useEffect(() => () => connection.current?.abort(), []);
  useEffect(() => {
    chatEnd.current?.scrollIntoView?.({ block: 'end' });
  }, [turns, preview]);

  const selectedIssues = selected
    .flatMap((index) => {
      const draft = draftSet?.drafts[index];
      return draft ? [{ index, issue: draftIssue(draft) }] : [];
    })
    .filter((entry) => entry.issue !== null);
  const pendingRequest = liveRequest;

  function updateDraft(index: number, patch: Partial<BreakdownDraft>): void {
    setDraftSet((previous) =>
      previous
        ? {
            ...previous,
            drafts: previous.drafts.map((draft, current) =>
              current === index ? { ...draft, ...patch } : draft,
            ),
          }
        : previous,
    );
  }
  function removeDraft(index: number): void {
    setDraftSet((previous) =>
      previous ? { ...previous, drafts: previous.drafts.filter((_, i) => i !== index) } : previous,
    );
    setSelected((previous) =>
      previous
        .filter((value) => value !== index)
        .map((value) => (value > index ? value - 1 : value)),
    );
  }
  async function refresh(): Promise<void> {
    await Promise.all([requirement.refetch(), prds.refetch(), prototypes.refetch()]);
  }
  async function send(recover = false): Promise<void> {
    if (blocked || (!recover && (!question.trim() || !gate.available)) || sending) return;
    if (!requirement.data) {
      setError('需求仍在加载，请稍后再试。');
      return;
    }
    if (selectedPrds.some((id) => !files.some((file) => file.id === id))) {
      setError('所选 PRD 已变化，请重新选择参考资料。');
      return;
    }
    setError(null);
    if (recover) {
      const saved = attempt.current;
      if (!saved) return;
      setSending(true);
      try {
        const status = await getBreakdownRequest(
          tenantId,
          projectId,
          requirementId,
          saved.key,
          new AbortController().signal,
        );
        if (status.status === 'processing') {
          setLiveRequest(status.requestId);
          setUncertain(true);
          setError('原请求仍在处理中，可等待或停止；不会重复生成。');
        } else {
          const lastUser = saved.messages.at(-1)?.contentMd ?? '';
          attempt.current = null;
          setUncertain(false);
          setLiveRequest(null);
          setTurns((previous) =>
            previous.map((turn, index) =>
              index === previous.length - 1 && turn.role === 'user'
                ? { ...turn, status: 'failed' }
                : turn,
            ),
          );
          if (!question.trim()) setQuestion(lastUser);
          setError(
            status.status === 'success'
              ? '上次回答已完成，但临时内容无法恢复。请重新发送这条消息；不会重复生成任务。'
              : '上次请求已结束，未产生有效回答。可重新发送这条消息。',
          );
        }
      } catch (cause) {
        if (cause instanceof ApiError && cause.status === 404) {
          attempt.current = null;
          setUncertain(false);
          setError('未找到原请求，可重新发送当前消息。');
        } else if (!isAbortError(cause)) {
          setError('原请求状态读取失败，请稍后再检查，避免重复发送。');
        }
      } finally {
        setSending(false);
      }
      return;
    }
    const controller = new AbortController();
    connection.current = controller;
    const latest = requirement.data;
    const selectedReferences = files
      .filter((file) => selectedPrds.includes(file.id))
      .map((file) => ({ resourceId: file.id, contentRevision: file.contentRevision }));
    const history: BreakdownMessage[] = turns
      .filter((turn) => turn.status === 'done')
      .map((turn) => ({
        role: turn.role,
        contentMd: turn.contentMd,
        ...(turn.role === 'assistant' && turn.result?.drafts.length
          ? {
              drafts: turn.result.drafts.map(
                ({ title, descriptionMd, priority, estimateHours }) => ({
                  title,
                  descriptionMd,
                  priority,
                  estimateHours,
                }),
              ),
            }
          : {}),
      }));
    const messages: BreakdownMessage[] = [...history, { role: 'user', contentMd: question.trim() }];
    const saved = {
      key: crypto.randomUUID(),
      messages,
      selectedPrds: selectedReferences,
      requestId: undefined as string | undefined,
    };
    attempt.current = saved;
    const userTurn: Turn = {
      id: crypto.randomUUID(),
      role: 'user',
      contentMd: messages.at(-1)!.contentMd,
      status: 'sending',
    };
    setTurns((previous) => [...previous, userTurn]);
    setQuestion('');
    setSending(true);
    setPreview('');
    setCreated([]);
    try {
      const result = await sendBreakdownMessage(
        tenantId,
        projectId,
        requirementId,
        {
          sourceVersion: latest.version,
          selectedPrds: selectedReferences,
          messages,
        },
        saved.key,
        {
          signal: controller.signal,
          onProgress: (event) => {
            if (controller.signal.aborted) return;
            if (event.type === 'started') {
              saved.requestId = event.requestId;
              setLiveRequest(event.requestId);
            } else setPreview(event.type === 'reset' ? '' : event.text);
          },
        },
      );
      if (controller.signal.aborted) return;
      setPreview('');
      if (result.status === 'success') {
        attempt.current = null;
        setUncertain(false);
        setLiveRequest(null);
        const assistantTurn: Turn = {
          id: crypto.randomUUID(),
          role: 'assistant',
          contentMd: result.answerMd,
          status: 'done',
          requestId: result.requestId,
          result,
        };
        setTurns((previous) => [
          ...previous.map((turn) =>
            turn.id === userTurn.id
              ? { ...turn, status: 'done' as const, requestId: result.requestId }
              : turn,
          ),
          assistantTurn,
        ]);
        if (result.drafts.length > 0) {
          setDraftSet({
            requestId: result.requestId,
            sourceVersion: result.sourceVersion,
            drafts: result.drafts,
            sources: result.sources,
          });
          setSelected(result.drafts.map((_, index) => index));
        }
      } else {
        saved.requestId = result.requestId;
        setLiveRequest(result.requestId);
        setUncertain(true);
        setTurns((previous) =>
          previous.map((turn) =>
            turn.id === userTurn.id ? { ...turn, status: 'processing' } : turn,
          ),
        );
        setError('模型仍在生成。可检查上次请求；结果不会自动写入任务。');
      }
    } catch (cause) {
      if (isAbortError(cause) || controller.signal.aborted) return;
      void queryClient.invalidateQueries({ queryKey: ['tenant', tenantId, 'ai', 'availability'] });
      setPreview('');
      const unknown = outcomeUnknown(cause);
      setUncertain(unknown && Boolean(attempt.current));
      if (!unknown) {
        attempt.current = null;
        setLiveRequest(null);
        setQuestion(messages.at(-1)!.contentMd);
        setTurns((previous) =>
          previous.map((turn) => (turn.id === userTurn.id ? { ...turn, status: 'failed' } : turn)),
        );
      }
      if (cause instanceof ApiError && cause.code === serverErrorCodes.SOURCE_CHANGED)
        setError(
          '需求、所选资料或已有任务已变化，本轮回答未生效。已保留输入，请刷新资料后重新发送；未确认草稿不会创建任务。',
        );
      else if (cause instanceof ApiError && cause.code === serverErrorCodes.FIELD_VALIDATION)
        setError('消息未被接受，请检查内容长度与参考资料后重试。');
      else if (cause instanceof ApiError && cause.code === serverErrorCodes.AI_INPUT_TOO_LARGE)
        setError('对话或参考资料超出模型预算，请减少参考 PRD、缩短消息或新建对话后重试。');
      else if (cause instanceof ApiError && typeof cause.code === 'number')
        setError(aiFailureMessage(cause));
      else if (unknown) setError('网络结果尚未确定，请先检查上次请求，避免重复生成。');
      else setError('本次拆解未完成，请稍后重试。');
    } finally {
      if (connection.current === controller) connection.current = null;
      if (!controller.signal.aborted) {
        setPreview('');
        setSending(false);
      }
    }
  }
  async function stop(): Promise<void> {
    if (!pendingRequest) return;
    try {
      const result = await cancelBreakdownRequest(
        tenantId,
        projectId,
        requirementId,
        pendingRequest,
      );
      attempt.current = null;
      setUncertain(false);
      setLiveRequest(null);
      setTurns((previous) =>
        previous.map((turn) =>
          turn.status === 'processing' || turn.status === 'sending'
            ? { ...turn, status: 'failed' }
            : turn,
        ),
      );
      setError(
        result.status === 'success'
          ? '拆解已完成，临时结果如未显示可重新发送。'
          : '已停止拆解，已发生用量仍计入。',
      );
    } catch (cause) {
      if (!isAbortError(cause)) {
        setUncertain(true);
        setError('停止结果尚未确定，请检查上次请求。');
      }
    } finally {
      connection.current?.abort();
      connection.current = null;
      setPreview('');
      setSending(false);
    }
  }
  function resetConversation(): void {
    connection.current?.abort();
    connection.current = null;
    attempt.current = null;
    confirmation.current = null;
    setTurns([]);
    setDraftSet(null);
    setSelected([]);
    setPreview('');
    setError(null);
    setSending(false);
    setUncertain(false);
    setLiveRequest(null);
    setCreated([]);
    setConfirmLocked(false);
    setConfirmUnknown(false);
    setKeepCompleted(false);
    setQuestion('');
    setResetConfirmOpen(false);
  }
  const confirm = useMutation({
    mutationFn: () => {
      if (!draftSet) throw new Error('没有可创建的任务草稿。');
      setConfirmLocked(true);
      confirmation.current ??= {
        key: crypto.randomUUID(),
        body: {
          requestId: draftSet.requestId,
          sourceVersion: draftSet.sourceVersion,
          ...(requirement.data?.status === 'done' && keepCompleted
            ? { confirmCompletedRequirement: true }
            : {}),
          tasks: selected.flatMap((index) => {
            const draft = draftSet.drafts[index];
            return draft
              ? [
                  {
                    title: draft.title.trim(),
                    descriptionMd: draft.descriptionMd?.trim() || null,
                    priority: draft.priority,
                    estimateHours: normaliseEstimate(estimateValue(draft.estimateHours)),
                  },
                ]
              : [];
          }),
        },
      };
      return confirmBreakdown(
        tenantId,
        projectId,
        requirementId,
        confirmation.current.body,
        confirmation.current.key,
      );
    },
    onSuccess: async (result) => {
      setConfirmLocked(false);
      setConfirmUnknown(false);
      confirmation.current = null;
      setCreated(result.createdTasks);
      setDraftSet(null);
      setSelected([]);
      setError(null);
      await Promise.all([
        invalidateRequirementScope(queryClient, tenantId, projectId, requirementId),
        queryClient.invalidateQueries({
          queryKey: ['tenant', tenantId, 'project', projectId, 'tasks'],
        }),
      ]);
    },
    onError: (cause: unknown) => {
      if (isAbortError(cause)) return;
      const unknown = outcomeUnknown(cause);
      setConfirmUnknown(unknown);
      if (!unknown) {
        confirmation.current = null;
        setConfirmLocked(false);
      }
      setError(
        cause instanceof ApiError && cause.code === serverErrorCodes.SOURCE_CHANGED
          ? '参考资料或已有任务已变化，本次草稿不能创建。已保留你的编辑，请重新评估后确认。'
          : cause instanceof ApiError
            ? cause.message
            : '创建结果尚未确定，请检查上次提交，避免重复创建。',
      );
    },
  });
  if (requirement.isPending || project.isPending) return <PageSkeleton />;
  if (requirement.isError || project.isError)
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <AlertTitle>无法加载需求或项目</AlertTitle>
        <AlertDescription>
          <p>请检查网络与项目权限后重试。</p>
          <Button size="sm" variant="secondary" onClick={() => void refresh()}>
            重新加载
          </Button>
        </AlertDescription>
      </Alert>
    );
  const detail = requirement.data;
  const needsConfirmCompleted = detail.status === 'done';
  const canSend =
    !blocked &&
    gate.available &&
    !sending &&
    !uncertain &&
    question.trim().length > 0 &&
    !prds.isPending &&
    !prds.isError;
  const referenceChanged =
    draftSet !== null &&
    (draftSet.sourceVersion !== detail.version ||
      draftSet.drafts.some((draft) =>
        draft.sourceIds.some((id) => !draftSet.sources.some((s) => s.sourceId === id)),
      ));
  return (
    <div className="flex min-w-0 w-full flex-col gap-4">
      <UnsavedNavigation
        dirty={
          Boolean(draftSet) ||
          Boolean(question.trim()) ||
          sending ||
          uncertain ||
          confirmUnknown ||
          confirm.isPending
        }
        saving={confirm.isPending}
        description="离开后对话、未确认草稿和当前输入不会保留，已发生的 AI 用量仍会计入。"
      />
      <nav aria-label="面包屑" className="flex items-center gap-2 text-xs text-muted-foreground">
        <Link
          to={paths.requirement(tenantId, projectId, requirementId)}
          className="inline-flex items-center gap-1 hover:text-foreground"
        >
          <ArrowLeft className="size-3" />
          {detail.code}
        </Link>
        <span aria-hidden="true">/</span>
        <span>AI 需求拆解</span>
      </nav>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="break-words text-xl font-semibold tracking-tight [overflow-wrap:anywhere]">
              AI 需求拆解
            </h1>
            <StatusBadge status={detail.status} label={requirementStatusLabels[detail.status]} />
            <PriorityBadge priority={detail.priority} />
          </div>
          <p className="break-words text-sm text-muted-foreground [overflow-wrap:anywhere]">
            {detail.title}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={sending || confirm.isPending}
            onClick={() => setResetConfirmOpen(true)}
          >
            <RotateCcw data-icon="inline-start" />
            新建对话
          </Button>
          <Button
            variant="secondary"
            size="sm"
            render={<Link to={paths.requirement(tenantId, projectId, requirementId)} />}
          >
            返回需求详情
          </Button>
        </div>
      </header>
      {archived && (
        <Alert>
          <AlertTitle>项目已归档</AlertTitle>
          <AlertDescription>归档项目只可阅读，不能发起新的 AI 拆解或创建任务。</AlertDescription>
        </Alert>
      )}
      {detail.status === 'cancelled' && (
        <Alert>
          <AlertTitle>需求已取消</AlertTitle>
          <AlertDescription>已取消需求不能继续 AI 拆解。</AlertDescription>
        </Alert>
      )}
      {detail.status === 'done' && (
        <Alert>
          <AlertTitle>需求已完成</AlertTitle>
          <AlertDescription>
            拆解草稿仍可生成；确认创建任务时需要明确保留需求的完成状态。
          </AlertDescription>
        </Alert>
      )}
      <div className="grid min-h-0 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section
          aria-label="AI 拆解对话"
          className="flex min-h-[620px] min-w-0 flex-col rounded-xl border bg-card"
        >
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 md:p-5" aria-live="polite">
            {turns.length === 0 && !sending && (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyTitle>从对话开始拆解</EmptyTitle>
                  <EmptyDescription>
                    结合需求说明、项目背景、所选
                    PRD、交互稿静态结构和已有任务，边聊边生成任务草稿。草稿需要你确认后才会创建任务。
                  </EmptyDescription>
                </EmptyHeader>
                <div className="flex w-full max-w-xl flex-col gap-2">
                  {suggestions.map((text) => (
                    <Button
                      key={text}
                      variant="secondary"
                      size="sm"
                      className="h-auto w-full justify-start whitespace-normal py-2 text-left"
                      disabled={blocked || !gate.available}
                      onClick={() => setQuestion(text)}
                    >
                      <Sparkles data-icon="inline-start" />
                      {text}
                    </Button>
                  ))}
                </div>
              </Empty>
            )}
            {turns.map((turn) =>
              turn.role === 'user' ? (
                <article key={turn.id} className="flex flex-col items-end gap-1">
                  <span className="text-xs text-muted-foreground">你</span>
                  <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-muted px-4 py-2 text-sm">
                    <MarkdownPreview source={turn.contentMd} />
                  </div>
                  {turn.status === 'failed' && (
                    <p className="text-xs text-destructive">
                      这条消息未获得回答，可编辑后重新发送。
                    </p>
                  )}
                  {turn.status === 'processing' && (
                    <p className="text-xs text-muted-foreground">模型仍在处理…</p>
                  )}
                </article>
              ) : (
                <article key={turn.id} className="space-y-3">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Sparkles className="size-3.5" />
                    <span>AI 助手 · 基于本次参考资料</span>
                    {turn.status === 'failed' && <Badge variant="destructive">未完成</Badge>}
                  </div>
                  {turn.contentMd && <MarkdownPreview source={turn.contentMd} />}
                  {turn.result && turn.result.assessment.length > 0 && (
                    <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
                      <h4 className="text-xs font-medium text-muted-foreground">覆盖评估</h4>
                      {turn.result.assessment.map((item, index) => (
                        <div key={index} className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge
                              variant={item.coverage === 'uncovered' ? 'destructive' : 'secondary'}
                            >
                              {coverageLabels[item.coverage]}
                            </Badge>
                            <span className="text-sm font-medium">{item.requirement}</span>
                          </div>
                          <MarkdownPreview source={item.explanation} />
                          <p className="text-xs text-muted-foreground">
                            依据：
                            {item.sourceIds
                              .map(
                                (id) =>
                                  turn.result?.sources.find((source) => source.sourceId === id)
                                    ?.name ?? '来源不可用',
                              )
                              .join('、')}
                            {item.taskIds.length > 0 && ` · 关联 ${item.taskIds.length} 个已有任务`}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                  {turn.result && turn.result.questions.length > 0 && (
                    <div className="rounded-lg border p-3">
                      <h4 className="mb-1 text-xs font-medium text-muted-foreground">待确认问题</h4>
                      <ul className="list-disc space-y-1 pl-5 text-sm">
                        {turn.result.questions.map((text, index) => (
                          <li key={index}>{text}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </article>
              ),
            )}
            {sending && (
              <article
                aria-label="流式回答预览"
                className="space-y-2 rounded-lg border border-dashed p-3"
              >
                <p className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Spinner />
                  正在回应 · 临时预览，尚未校验
                </p>
                <p className="whitespace-pre-wrap break-words text-sm">
                  {preview || '正在读取参考资料并等待模型输出…'}
                </p>
              </article>
            )}
            <div ref={chatEnd} />
          </div>
          <div className="space-y-2 border-t p-4">
            {!gate.available && <AiAvailabilityNotice tenantId={tenantId} feature="breakdown" />}
            {(error || availability.isError) && (
              <Alert variant="destructive">
                <AlertCircle />
                <AlertDescription>
                  <p>{error || 'AI 能力检查失败，暂时无法确认是否可用。'}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {uncertain && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={sending}
                        onClick={() => void send(true)}
                      >
                        检查上次请求
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setError(null);
                        void refresh();
                        void availability.refetch();
                      }}
                    >
                      刷新资料
                    </Button>
                  </div>
                </AlertDescription>
              </Alert>
            )}
            <label htmlFor="breakdown-question" className="sr-only">
              输入拆解对话消息
            </label>
            <Textarea
              id="breakdown-question"
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              maxLength={20000}
              placeholder="描述要拆解的范围，或追问覆盖情况、验收点和任务边界…"
              className="min-h-24"
              disabled={blocked || sending || uncertain}
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                  event.preventDefault();
                  void send();
                }
              }}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                {question.length}/20000 · Ctrl/⌘ + Enter 发送 · 临时会话，刷新后不保留
              </span>
              <div className="flex gap-2">
                {pendingRequest && (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={sending && !pendingRequest}
                    onClick={() => void stop()}
                  >
                    <Square data-icon="inline-start" />
                    停止
                  </Button>
                )}
                <Button size="sm" disabled={!canSend} onClick={() => void send()}>
                  <Send data-icon="inline-start" />
                  {sending || pendingRequest ? '拆解中' : '发送'}
                </Button>
              </div>
            </div>
          </div>
        </section>
        <aside className="flex min-w-0 flex-col gap-4">
          <Card size="sm">
            <CardHeader>
              <CardTitle>参考资料</CardTitle>
              <CardDescription>
                每次发送都会附带以下已授权内容；未选 PRD 时不参考 PRD。
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1 text-sm">
                <p className="font-medium">项目背景</p>
                <p className="text-muted-foreground">
                  {project.data.name}
                  {project.data.description ? ` · ${project.data.description}` : ''}
                </p>
              </div>
              <div className="space-y-1 text-sm">
                <p className="font-medium">需求说明</p>
                <div className="max-h-48 overflow-y-auto">
                  <MarkdownPreview
                    source={detail.descriptionMd || '未填写需求说明'}
                    document={detail.documents?.descriptionMd}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  验收标准：
                  {detail.acceptanceCriteriaMd ? '已填写，参与评估' : '未填写，将列为待确认'}
                </p>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">PRD（可多选）</span>
                  <div className="flex gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={draftSet !== null || blocked || sending}
                      onClick={() => setSelectedPrds(files.map((file) => file.id))}
                    >
                      全选
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={draftSet !== null || blocked || sending}
                      onClick={() => setSelectedPrds([])}
                    >
                      清空
                    </Button>
                  </div>
                </div>
                {prds.isPending ? (
                  <p className="text-sm text-muted-foreground">正在加载 PRD…</p>
                ) : prds.isError ? (
                  <div className="text-sm text-destructive">
                    PRD 列表读取失败。
                    <Button variant="ghost" size="sm" onClick={() => void prds.refetch()}>
                      重试
                    </Button>
                  </div>
                ) : files.length ? (
                  <div className="max-h-44 space-y-2 overflow-y-auto pr-1">
                    {files.map((file) => (
                      <label key={file.id} className="flex items-start gap-2 text-sm">
                        <Checkbox
                          className="mt-0.5"
                          checked={selectedPrds.includes(file.id)}
                          disabled={draftSet !== null || blocked || sending}
                          onCheckedChange={(checked) =>
                            setSelectedPrds((ids) =>
                              checked ? [...ids, file.id] : ids.filter((id) => id !== file.id),
                            )
                          }
                          aria-label={file.name}
                        />
                        <span className="break-all">{file.name}</span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">当前需求暂无 PRD。</p>
                )}
              </div>
              <div className="space-y-1 text-sm">
                <p className="font-medium">交互稿</p>
                <p className="text-muted-foreground">
                  {prototypeCount > 0
                    ? `${prototypeCount} 份，仅分析静态 HTML 结构；脚本、图片与动态效果不参与。`
                    : '暂无交互稿。'}
                </p>
              </div>
              {draftSet && (
                <p className="text-xs text-muted-foreground">
                  已生成草稿，参考资料锁定；如需更换资料，请新建对话。
                </p>
              )}
            </CardContent>
          </Card>
          <Card size="sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <MessageSquarePlus className="size-4" />
                任务草稿
              </CardTitle>
              <CardDescription>
                {draftSet
                  ? `来自最近一次生成 · ${draftSet.drafts.length} 条 · 可编辑、勾选或移除`
                  : 'AI 在对话中给出草稿后会显示在这里。'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {!draftSet && (
                <p className="text-sm text-muted-foreground">
                  尚未生成草稿。可以继续对话澄清，再让 AI 输出任务建议。
                </p>
              )}
              {draftSet && (
                <>
                  {referenceChanged && (
                    <p className="text-xs text-destructive">
                      需求或参考资料已变化，这些草稿可能需要重新评估才能创建。
                    </p>
                  )}
                  <div className="flex gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={confirm.isPending || confirmLocked}
                      onClick={() => setSelected(draftSet.drafts.map((_, index) => index))}
                    >
                      全选
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={confirm.isPending || confirmLocked}
                      onClick={() => setSelected([])}
                    >
                      清空选择
                    </Button>
                  </div>
                  <div className="space-y-3">
                    {draftSet.drafts.map((draft, index) => {
                      const issue = selected.includes(index) ? draftIssue(draft) : null;
                      return (
                        <div
                          key={index}
                          className="space-y-2 rounded-lg border p-3"
                          aria-label={`任务草稿 ${index + 1}`}
                        >
                          <div className="flex items-start gap-2">
                            <Checkbox
                              className="mt-1"
                              checked={selected.includes(index)}
                              disabled={confirm.isPending || confirmLocked}
                              onCheckedChange={(checked) =>
                                setSelected((previous) =>
                                  checked
                                    ? [...previous, index]
                                    : previous.filter((value) => value !== index),
                                )
                              }
                              aria-label={`选择草稿 ${index + 1}`}
                            />
                            <Input
                              value={draft.title}
                              aria-label={`草稿 ${index + 1} 标题`}
                              aria-invalid={Boolean(issue)}
                              disabled={confirm.isPending || confirmLocked}
                              onChange={(event) =>
                                updateDraft(index, { title: event.target.value })
                              }
                            />
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`移除草稿 ${index + 1}`}
                              disabled={confirm.isPending || confirmLocked}
                              onClick={() => removeDraft(index)}
                            >
                              <Trash2 />
                            </Button>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Select
                              value={draft.priority}
                              disabled={confirm.isPending || confirmLocked}
                              onValueChange={(value) =>
                                updateDraft(index, {
                                  priority: value as BreakdownDraft['priority'],
                                })
                              }
                            >
                              <SelectTrigger
                                className="w-24"
                                aria-label={`草稿 ${index + 1} 优先级`}
                              >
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
                              className="w-24"
                              inputMode="decimal"
                              placeholder="未估"
                              aria-label={`草稿 ${index + 1} 预估工时`}
                              value={estimateValue(draft.estimateHours)}
                              disabled={confirm.isPending || confirmLocked}
                              onChange={(event) =>
                                updateDraft(index, {
                                  estimateHours: event.target.value || null,
                                })
                              }
                            />
                            <span className="text-xs text-muted-foreground">小时</span>
                            {issue && <span className="text-xs text-destructive">{issue}</span>}
                          </div>
                          <MarkdownEditor
                            height={180}
                            placeholder="描述（可选）"
                            ariaLabel={`草稿 ${index + 1} 描述`}
                            value={draft.descriptionMd ?? ''}
                            disabled={confirm.isPending || confirmLocked}
                            onChange={(next) => updateDraft(index, { descriptionMd: next || null })}
                          />
                          <p className="text-xs text-muted-foreground">
                            依据：
                            {draft.sourceIds
                              .map(
                                (id) =>
                                  draftSet.sources.find((source) => source.sourceId === id)?.name ??
                                  '来源不可用',
                              )
                              .join('、')}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                  {draftSet.drafts.length === 0 && (
                    <p className="text-sm text-muted-foreground">
                      最近一次回答没有新的草稿；可继续对话或新建对话。
                    </p>
                  )}
                  {selectedIssues.length > 0 && (
                    <p className="text-xs text-destructive">
                      选中的草稿还有 {selectedIssues.length} 条待修正（标题不能为空，预估工时需大于
                      0）。
                    </p>
                  )}
                  {needsConfirmCompleted && (
                    <div className="flex items-start gap-2 text-xs text-muted-foreground">
                      <Checkbox
                        id="breakdown-keep-completed"
                        className="mt-0.5"
                        checked={keepCompleted}
                        disabled={confirm.isPending || confirmLocked}
                        onCheckedChange={(checked) => setKeepCompleted(Boolean(checked))}
                        aria-label="保留需求完成状态并创建任务"
                      />
                      <label htmlFor="breakdown-keep-completed">
                        该需求已完成；我确认保留完成状态并创建这些任务。
                      </label>
                    </div>
                  )}
                  <Button
                    className="w-full"
                    size="sm"
                    disabled={
                      selected.length === 0 ||
                      selectedIssues.length > 0 ||
                      confirm.isPending ||
                      confirmLocked ||
                      blocked ||
                      (needsConfirmCompleted && !keepCompleted)
                    }
                    onClick={() => confirm.mutate()}
                  >
                    {confirm.isPending && <Spinner />}
                    确认创建 {selected.length} 个任务
                  </Button>
                  {confirmUnknown && (
                    <Button
                      className="w-full"
                      size="sm"
                      variant="secondary"
                      disabled={confirm.isPending}
                      onClick={() => confirm.mutate()}
                    >
                      重试确认（同一幂等键）
                    </Button>
                  )}
                </>
              )}
              {created.length > 0 && (
                <Alert>
                  <CheckCircle2 />
                  <AlertTitle>已创建 {created.length} 个任务</AlertTitle>
                  <AlertDescription>
                    <div className="flex flex-wrap gap-2">
                      {created.map((task, index) => (
                        <Button
                          key={task.id}
                          size="sm"
                          variant="secondary"
                          render={<Link to={paths.task(tenantId, projectId, task.id)} />}
                        >
                          查看任务 {index + 1}
                        </Button>
                      ))}
                      <Button
                        size="sm"
                        variant="secondary"
                        render={<Link to={paths.requirement(tenantId, projectId, requirementId)} />}
                      >
                        返回需求详情
                      </Button>
                    </div>
                  </AlertDescription>
                </Alert>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>
      <Dialog open={resetConfirmOpen} onOpenChange={setResetConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新建拆解对话</DialogTitle>
            <DialogDescription>
              当前对话与未确认草稿不会保存，刷新或离开后也不会恢复。已创建的模型用量仍会保留。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setResetConfirmOpen(false)}>
              取消
            </Button>
            <Button variant="destructive" onClick={resetConversation}>
              确认新建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
