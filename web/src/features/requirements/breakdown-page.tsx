import { useEffect, useRef, useState, useCallback } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  queryOptions,
} from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  Copy,
  FileText,
  Plus,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import {
  InputGroup,
  InputGroupTextarea,
  InputGroupAddon,
  InputGroupButton,
  InputGroupText,
} from '@/components/ui/input-group';
import { Message, MessageContent, MessageHeader, MessageFooter } from '@/components/ui/message';
import { Bubble, BubbleContent } from '@/components/ui/bubble';
import {
  MessageScrollerProvider,
  MessageScroller,
  MessageScrollerViewport,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerButton,
} from '@/components/ui/message-scroller';
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
  TraceLine,
  TraceTitle,
  TraceIcon,
  TraceDescription,
} from '@/components/ui/trace';
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { HoverCard, HoverCardTrigger, HoverCardContent } from '@/components/ui/hover-card';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/common/option-dropdown';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { useSession } from '@/lib/auth/session';
import { paths } from '@/lib/paths';
import { detailReturnPath } from '@/lib/detail-navigation';
import { ApiError, isAbortError, retryReadFailure } from '@/lib/api/client';
import { cn } from '@/lib/utils';
import { projectQuery } from '@/features/projects';
import { aiAvailabilityQuery, featureAvailability } from '@/features/ai/availability';
import { AiAvailabilityNotice, aiFailureMessage } from '@/features/ai/availability-notice';
import { requirementDetailQuery } from './queries';
import {
  resourceTreeQuery,
  resourceKeys,
  analysisConversationsQuery,
  analysisMessagesQuery,
  analysisKeys,
} from './resource-queries';
import {
  createAnalysisConversation,
  deleteAnalysisConversation,
  streamAnalysisMessage,
  getAssistantDrafts,
  getAssistantRequestByKey,
  getAnalysisRequest,
  cancelAnalysisRequest,
} from './requirement-assistant-api';
import { AssistantDraftEditor } from './requirement-assistant-drafts';
import { createAssistantTextPlayback, AssistantStreamingMarkdown } from './assistant-text-playback';
import type { ResourceScope, AnalysisInput, AnalysisMessage } from './resource-schemas';

const suggestions = [
  '帮我解释这个需求的目标、角色和主要流程',
  '找出需要澄清的问题与范围边界',
  '检查验收标准的遗漏',
  '检查已有任务覆盖',
];
const statuses = {
  pending: '生成中…',
  failed: '生成失败，可重新提问',
  cancelled: '已取消',
  invalid: '请求已失效',
  completed: '',
};
const requestFailureMessages: Readonly<Record<string, string>> = {
  SOURCE_CHANGED: '参考资料已变化，本次生成未保存，请重新核对资料。',
  AI_CANCELLED: '本次生成已主动取消。',
  AI_TIMEOUT: '模型生成超时，请稍后重试。',
  AI_OUTPUT_INVALID: '模型返回格式或来源校验未通过，请重新生成。',
  AI_QUOTA_EXCEEDED: '组织 AI 额度不足，请联系管理员。',
  AI_FEATURE_DISABLED: '该 AI 能力已停用，已有对话仍可阅读。',
  AI_PROVIDER_DISABLED: '模型服务已停用，请联系管理员。',
  UPSTREAM_ERROR: '模型服务暂时不可用，请稍后重试。',
};
const requestFailureText = (code: string | null) =>
  requestFailureMessages[code ?? ''] ?? '请求未完成，请核对当前权限、资料和 AI 配置后重试。';
const coverage = {
  covered: '已覆盖',
  partial: '部分覆盖',
  uncovered: '未覆盖',
  uncertain: '待确认',
};
export function BreakdownPage() {
  const { tenantId = '', projectId = '', requirementId = '' } = useParams();
  const [params] = useSearchParams();
  const session = useSession();
  return (
    <AssistantSession
      key={`${session.scopeVersion}:${tenantId}:${projectId}:${requirementId}:${params.get('conversationId') ?? ''}`}
      scope={{ tenantId, projectId, requirementId }}
      requestedCid={params.get('conversationId') ?? ''}
    />
  );
}
function AssistantSession({ scope, requestedCid }: { scope: ResourceScope; requestedCid: string }) {
  const { tenantId, projectId, requirementId } = scope;
  const [params, setParams] = useSearchParams();
  const client = useQueryClient();
  const requirement = useQuery(requirementDetailQuery(tenantId, projectId, requirementId));
  const project = useQuery(projectQuery(tenantId, projectId));
  const documents = useQuery(resourceTreeQuery(scope, 'prd'));
  const prototypes = useQuery(resourceTreeQuery(scope, 'prototype'));
  const availability = useQuery(aiAvailabilityQuery(tenantId));
  const conversations = useInfiniteQuery(analysisConversationsQuery(scope));
  const list = conversations.data?.pages.flatMap((p) => p.items) ?? [];
  const [createdCid, setCreatedCid] = useState<string | null>(null);
  if (createdCid === null && conversations.isSuccess)
    setCreatedCid(requestedCid || list[0]?.id || '');
  const cid = createdCid ?? (requestedCid || list[0]?.id || '');
  const messages = useInfiniteQuery(analysisMessagesQuery(scope, cid));
  const draftQuery = useQuery(
    queryOptions({
      queryKey: [...analysisKeys(scope), 'draft-set', cid],
      queryFn: ({ signal }) => getAssistantDrafts(scope, cid, signal),
      enabled: Boolean(cid),
      retry: retryReadFailure,
      refetchInterval: messages.data?.pages[0]?.conversation.inFlightRequestId ? 2000 : false,
    }),
  );
  const rows =
    messages.data?.pages
      .slice()
      .reverse()
      .flatMap((p) => p.items) ?? [];
  type ConversationEntry = { kind: 'message'; row: AnalysisMessage } | { kind: 'drafts' };
  const draftSet = draftQuery.data?.draftSet;
  const conversationEntries = rows.flatMap<ConversationEntry>((row) => [
    { kind: 'message', row },
    ...(draftSet?.sourceMessageId === row.id ? [{ kind: 'drafts' as const }] : []),
  ]);
  if (draftSet && !rows.some((row) => row.id === draftSet.sourceMessageId)) {
    conversationEntries.push({ kind: 'drafts' });
  }
  const conversation = messages.data?.pages[0]?.conversation;
  const [question, setQuestion] = useState('');
  const [submission, setSubmission] = useState<{
    question: string;
    requestId: string | null;
  } | null>(null);
  const submittedQuestion = useRef('');
  type Selection = {
    mode: 'all' | 'selected';
    selected: string[];
    includeTasks: boolean;
    includePrototypes: boolean;
  };
  const [selection, setSelection] = useState<Selection | null>(null);
  const manifest = messages.data?.pages[0]?.items.at(-1)?.sourceManifest;
  const currentSelection: Selection = selection ?? {
    mode: manifest?.mode ?? 'all',
    selected:
      manifest?.sources
        .filter((s) => s.resourceId && s.category !== 'prototype')
        .map((s) => s.resourceId ?? '') ?? [],
    includeTasks: manifest?.sources.some((s) => s.category === 'task') ?? false,
    includePrototypes: manifest?.sources.some((s) => s.category === 'prototype') ?? false,
  };
  const { mode, selected, includeTasks, includePrototypes } = currentSelection;
  const setMode = (mode: Selection['mode']) => setSelection({ ...currentSelection, mode });
  const setSelected = (value: string[] | ((previous: string[]) => string[])) =>
    setSelection({
      ...currentSelection,
      selected: typeof value === 'function' ? value(selected) : value,
    });
  const setIncludeTasks = (includeTasks: boolean) =>
    setSelection({ ...currentSelection, includeTasks });
  const setIncludePrototypes = (includePrototypes: boolean) =>
    setSelection({ ...currentSelection, includePrototypes });
  const [preview, setPreview] = useState('');
  const [playback] = useState(createAssistantTextPlayback);
  const [animatedRequestId, setAnimatedRequestId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [dirtyDraft, setDirtyDraft] = useState(false);
  const onDirty = useCallback((dirty: boolean) => setDirtyDraft(dirty), []);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletedCid, setDeletedCid] = useState('');
  const [localRequest, setLocalRequest] = useState<string | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const operation = useRef<{ cid: string; body: AnalysisInput; key: string } | null>(null);
  const controller = useRef<AbortController | null>(null);
  const promptForm = useRef<HTMLFormElement>(null);
  const localCompleted = rows.some(
    (row) =>
      row.aiRequestId === localRequest && row.role === 'assistant' && row.status !== 'pending',
  );
  const pending = conversation?.inFlightRequestId ?? (localCompleted ? null : localRequest);
  const files = documents.data?.items.filter((n) => n.nodeType === 'file') ?? [];
  const archived = project.data?.status === 'archived';
  const returnTo =
    detailReturnPath(params.get('returnTo'), tenantId, projectId) ??
    paths.requirement(tenantId, projectId, requirementId);
  const refresh = useCallback(async () => {
    await client.invalidateQueries({ queryKey: resourceKeys(scope) });
  }, [client, scope]);
  useEffect(() => () => controller.current?.abort(), []);
  const mutation = useMutation({
    mutationFn: async (intent: 'discussion' | 'breakdown' | 'recover' | 'retry') => {
      setError('');
      if (intent === 'recover') {
        if (!operation.current) return;
        const result = await getAssistantRequestByKey(
          scope,
          operation.current.cid,
          operation.current.key,
          new AbortController().signal,
        );
        setLocalRequest(result.status === 'processing' ? result.requestId : null);
        setSubmission((old) => (old ? { ...old, requestId: result.requestId } : old));
        setUncertain(false);
        if (result.status === 'success' || result.status === 'processing') setQuestion('');
        if (result.status === 'failed' || result.status === 'invalid')
          setError(requestFailureText(result.errorCode));
        await refresh();
        if (result.status !== 'processing') setSubmission(null);
        return;
      }
      if (dirtyDraft) throw new Error('请先保存任务草稿，再讨论或生成。');
      if (intent !== 'retry') {
        if (!requirement.data || !documents.data) return;
        if (intent === 'breakdown' && draftQuery.data?.draftSet?.state === 'pending') {
          setError('再次生成会替换当前草稿；请点击“确认重新生成”。');
          return;
        }
        const sentQuestion =
          question.trim() ||
          (intent === 'breakdown' ? '请基于当前需求、讨论和已保存草稿生成完整任务草稿。' : '');
        submittedQuestion.current = sentQuestion;
        playback.reset();
        setAnimatedRequestId(null);
        operation.current = null;
        setSubmission({ question: sentQuestion, requestId: null });
        setQuestion('');
        let current = conversation;
        let activeCid = cid;
        if (!activeCid) {
          current = await createAnalysisConversation(scope, crypto.randomUUID());
          activeCid = current.id;
          setCreatedCid(activeCid);
        }
        if (!current) throw new Error('会话尚未加载完成，请稍后重试。');
        operation.current = {
          cid: activeCid,
          key: crypto.randomUUID(),
          body: {
            intent,
            conversationVersion: current.version,
            draftVersion: draftQuery.data?.draftVersion ?? current.draftVersion,
            question: sentQuestion,
            context: {
              mode,
              requirementVersion: requirement.data.version,
              prdVersion: documents.data.prdVersion,
              includeLinkedTasks: includeTasks,
              includePrototypes,
              ...(mode === 'selected'
                ? {
                    documents: files
                      .filter((f) => selected.includes(f.id))
                      .map((f) => ({ resourceId: f.id, contentRevision: f.contentRevision })),
                  }
                : {}),
            },
          },
        };
      }
      const attempt = operation.current;
      if (!attempt) return;
      if (intent === 'retry') playback.reset();
      if (intent === 'retry' && !submission) {
        playback.reset();
        setAnimatedRequestId(null);
        submittedQuestion.current = attempt.body.question;
        setSubmission({ question: attempt.body.question, requestId: null });
        setQuestion('');
      }
      const abort = new AbortController();
      controller.current = abort;
      setPreview('');
      setUncertain(false);
      const result = await streamAnalysisMessage(
        scope,
        attempt.cid,
        attempt.body,
        attempt.key,
        abort.signal,
        (event) => {
          if (event.type === 'started') {
            setAnimatedRequestId(event.requestId);
            setLocalRequest(event.requestId);
            setSubmission((old) => (old ? { ...old, requestId: event.requestId } : old));
            setQuestion('');
            void refresh();
          } else if (event.type === 'preview') setPreview(event.text);
          else {
            playback.reset();
            setPreview('');
          }
        },
      );
      setLocalRequest(result.status === 'processing' ? result.requestId : null);
      setQuestion('');
      if (result.status === 'failed' || result.status === 'invalid')
        setError(requestFailureText(result.errorCode));
      await refresh();
      setPreview('');
      if (result.status !== 'processing') setSubmission(null);
    },
    onError: (failure, intent) => {
      playback.reset();
      setAnimatedRequestId(null);
      if (isAbortError(failure)) return;
      setPreview('');
      const unknown =
        !(failure instanceof ApiError) ||
        failure.status === null ||
        failure.status >= 500 ||
        (intent === 'recover' && failure.status === 404);
      const recoverable = Boolean(operation.current) && unknown;
      setUncertain(recoverable);
      if (!recoverable) {
        setQuestion((current) => current || submittedQuestion.current);
        setSubmission(null);
      }
      setError(failure instanceof Error ? failure.message : '请求失败，请回查原操作。');
      void refresh();
    },
  });
  const manage = useMutation({
    mutationFn: async (action: 'new' | 'delete' | 'stop') => {
      setError('');
      if (action === 'new') {
        const row = await createAnalysisConversation(scope, crypto.randomUUID());
        setParams((old) => {
          const next = new URLSearchParams(old);
          next.set('conversationId', row.id);
          return next;
        });
      } else if (action === 'delete' && conversation) {
        await deleteAnalysisConversation(scope, cid, conversation.version);
        await client.invalidateQueries({ queryKey: [...analysisKeys(scope), 'conversations'] });
        setQuestion('');
        setUncertain(false);
        operation.current = null;
        setDeleteOpen(false);
        setCreatedCid('');
        if (requestedCid) setDeletedCid(cid);
      } else if (action === 'stop' && pending) {
        playback.reset();
        setAnimatedRequestId(null);
        await cancelAnalysisRequest(scope, cid, pending);
        setLocalRequest(null);
        controller.current?.abort();
        setPreview('');
      }
      await refresh();
    },
    onError: (failure) => setError(failure instanceof Error ? failure.message : '操作失败。'),
  });
  // Clear the deleted URL only after the local editors have released their leave guards.
  useEffect(() => {
    if (deletedCid && !dirtyDraft && !question && !uncertain) {
      setParams(
        (old) => {
          const next = new URLSearchParams(old);
          next.delete('conversationId');
          return next;
        },
        { replace: true },
      );
    }
  }, [deletedCid, dirtyDraft, question, uncertain, setParams]);
  const [regenerate, setRegenerate] = useState(false);
  const sessionReady = !cid || Boolean(conversation && draftQuery.data);
  const readFailure =
    messages.isError || documents.isError || draftQuery.isError || conversations.isError;
  const busy = mutation.isPending || manage.isPending || Boolean(pending);
  const activeRequestId = submission?.requestId ?? localRequest;
  const replyFinished =
    Boolean(activeRequestId) &&
    rows.some(
      (row) =>
        row.role === 'assistant' && row.status !== 'pending' && row.aiRequestId === activeRequestId,
    );
  const waitingForReply = (mutation.isPending || Boolean(pending)) && !replyFinished;
  const forbidden = [
    requirement.error,
    project.error,
    messages.error,
    conversations.error,
    draftQuery.error,
  ].some((e) => e instanceof ApiError && (e.status === 403 || e.status === 404));
  if (forbidden)
    return (
      <Alert variant="destructive">
        <AlertDescription>需求或会话不存在，或当前已无权访问。</AlertDescription>
      </Alert>
    );
  if (requirement.isPending || project.isPending || conversations.isPending)
    return <Skeleton className="h-96 w-full" />;
  if (!requirement.data || !project.data)
    return (
      <Alert variant="destructive">
        <AlertDescription>需求加载失败，请刷新重试。</AlertDescription>
      </Alert>
    );
  const sourceLink = (
    row: AnalysisMessage,
    source: NonNullable<AnalysisMessage['sourceManifest']>['sources'][number],
  ) => {
    const current = (source.category === 'prototype' ? (prototypes.data?.items ?? []) : files).find(
      (f) => f.id === source.resourceId,
    );
    const valid = current?.contentRevision === source.contentRevision;
    const query = new URLSearchParams({
      tab: source.category === 'prototype' ? 'prototype' : 'prd',
      resourceId: source.resourceId ?? '',
    });
    const heading = row.sourceManifest?.citations.find(
      (c) => c.sourceId === source.sourceId,
    )?.headingId;
    if (heading) query.set('heading', heading);
    const target = source.taskId
      ? paths.task(tenantId, projectId, source.taskId)
      : source.resourceId
        ? `${paths.requirement(tenantId, projectId, requirementId)}?${query}`
        : paths.requirement(tenantId, projectId, requirementId);
    const unavailable = Boolean(source.resourceId) && !valid;
    return (
      <HoverCard key={source.sourceId}>
        <HoverCardTrigger
          render={
            unavailable ? (
              <span aria-disabled="true" />
            ) : (
              <Link to={target} target="_blank" rel="noreferrer" />
            )
          }
        >
          <TraceLine status={unavailable ? 'error' : undefined}>
            <TraceIcon>
              <FileText />
            </TraceIcon>
            <TraceTitle>
              {source.name}
              <span className="sr-only">（在新标签页打开）</span>
            </TraceTitle>
            <TraceIcon>
              <ArrowUpRight />
            </TraceIcon>
          </TraceLine>
        </HoverCardTrigger>
        <HoverCardContent>
          <p>
            {source.name} · 修订 {source.contentRevision}
          </p>
          <p className="text-sm text-muted-foreground">
            {unavailable ? '来源已更新或不可用。' : '来源定位将重新检查当前权限。'}
          </p>
        </HoverCardContent>
      </HoverCard>
    );
  };
  const canSend = !(
    archived ||
    busy ||
    uncertain ||
    dirtyDraft ||
    !question.trim() ||
    !documents.data ||
    !sessionReady ||
    !featureAvailability(availability.data, 'requirement_analysis').available
  );
  const sources = (
    <section className="flex flex-col gap-3 text-foreground">
      <p className="text-xs text-muted-foreground">
        需求描述与验收标准始终采用。资料与会话补充将发送至组织配置的模型。
      </p>
      <FieldGroup>
        <Field orientation="horizontal">
          <Checkbox
            checked={mode === 'all'}
            disabled={busy}
            onCheckedChange={(v) => setMode(v ? 'all' : 'selected')}
            id="assistant-all-prd"
          />
          <FieldLabel htmlFor="assistant-all-prd">采用全部 PRD</FieldLabel>
        </Field>
        {mode === 'selected' &&
          files.map((f) => (
            <Field key={f.id} orientation="horizontal">
              <Checkbox
                checked={selected.includes(f.id)}
                disabled={busy}
                onCheckedChange={(v) =>
                  setSelected((old) => (v ? [...old, f.id] : old.filter((id) => id !== f.id)))
                }
                id={`source-${f.id}`}
              />
              <FieldLabel htmlFor={`source-${f.id}`}>
                {f.name} · r{f.contentRevision}
              </FieldLabel>
            </Field>
          ))}
        <Field orientation="horizontal">
          <Checkbox
            checked={includeTasks}
            disabled={busy}
            onCheckedChange={(v) => setIncludeTasks(v === true)}
            id="assistant-tasks"
          />
          <FieldLabel htmlFor="assistant-tasks">讨论时参考已有任务</FieldLabel>
        </Field>
        <Field orientation="horizontal">
          <Checkbox
            checked={includePrototypes}
            disabled={busy}
            onCheckedChange={(v) => setIncludePrototypes(v === true)}
            id="assistant-prototypes"
          />
          <FieldLabel htmlFor="assistant-prototypes">讨论时参考交互稿静态结构</FieldLabel>
        </Field>
      </FieldGroup>
      <p className="text-xs text-muted-foreground">
        生成任务草稿时始终检查已有任务和交互稿，防止重复拆解。
      </p>
    </section>
  );
  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="返回需求"
            nativeButton={false}
            role="link"
            render={<Link to={returnTo} />}
          >
            <ArrowLeft />
          </Button>
          <div className="flex items-baseline gap-1">
            <h1 className="text-lg font-semibold">AI 助手</h1>
            <span className="text-sm text-muted-foreground">：{requirement.data.code}</span>
          </div>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          <Select
            value={cid || null}
            disabled={manage.isPending}
            onValueChange={(id) => {
              if (id)
                setParams((old) => {
                  const next = new URLSearchParams(old);
                  next.set('conversationId', id);
                  return next;
                });
            }}
          >
            <SelectTrigger aria-label="历史会话" className="max-w-60">
              <SelectValue placeholder="新会话" />
            </SelectTrigger>
            <SelectContent>
              {list.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.title} · {new Date(c.updatedAt).toLocaleString()}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {conversations.hasNextPage && (
            <Button size="sm" variant="ghost" onClick={() => void conversations.fetchNextPage()}>
              更多历史
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            disabled={archived || manage.isPending}
            onClick={() => manage.mutate('new')}
          >
            <Plus data-icon="inline-start" />
            新会话
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="删除当前会话"
            disabled={!conversation || archived || busy}
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 />
          </Button>
        </div>
      </div>
      {readFailure && (
        <Alert variant="destructive">
          <AlertDescription>
            会话或资料加载失败，已保留当前内容。
            <Button variant="secondary" size="sm" onClick={() => void refresh()}>
              重新加载
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>
            {error}
            {uncertain && (
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => mutation.mutate('recover')}
                >
                  回查原请求
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => mutation.mutate('retry')}
                >
                  按原键重试
                </Button>
              </div>
            )}
          </AlertDescription>
        </Alert>
      )}
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4">
          <MessageScrollerProvider defaultScrollPosition="end">
            <MessageScroller className="min-h-32 flex-1">
              <MessageScrollerViewport preserveScrollOnPrepend>
                <MessageScrollerContent className="mx-auto w-full max-w-3xl gap-8 px-1 py-6 md:py-8">
                  {messages.hasNextPage && (
                    <Button size="sm" variant="ghost" onClick={() => void messages.fetchNextPage()}>
                      加载更早消息
                    </Button>
                  )}
                  {!rows.length && !busy && (
                    <Empty>
                      <EmptyHeader>
                        <EmptyTitle>先把需求聊清楚</EmptyTitle>
                        <EmptyDescription>
                          理解目标、澄清边界与验收，再生成可编辑的任务草稿。
                        </EmptyDescription>
                      </EmptyHeader>
                      <div className="flex flex-wrap justify-center gap-2">
                        {suggestions.map((text) => (
                          <Button
                            key={text}
                            variant="outline"
                            size="sm"
                            disabled={archived || busy || uncertain}
                            onClick={() => {
                              setQuestion(text);
                              if (text.includes('已有任务')) setIncludeTasks(true);
                            }}
                          >
                            {text}
                          </Button>
                        ))}
                      </div>
                    </Empty>
                  )}
                  {conversationEntries.map((entry) => {
                    if (entry.kind === 'drafts')
                      return (
                        <MessageScrollerItem
                          key="current-drafts"
                          messageId={`drafts-${draftSet?.sourceRequestId ?? cid}`}
                        >
                          <Message>
                            <MessageContent>
                              <MessageHeader>AI 助手 · 任务草稿</MessageHeader>
                              <Bubble variant="outline" className="w-full max-w-full">
                                <BubbleContent className="flex w-full flex-col gap-4">
                                  <AssistantDraftEditor
                                    scope={scope}
                                    cid={cid}
                                    data={draftQuery.data}
                                    disabled={
                                      archived || busy || requirement.data.status === 'cancelled'
                                    }
                                    discarding={
                                      Boolean(deletedCid) ||
                                      (manage.isPending && manage.variables === 'delete')
                                    }
                                    completedRequirement={requirement.data.status === 'done'}
                                    onRefresh={refresh}
                                    onDirty={onDirty}
                                  />
                                </BubbleContent>
                              </Bubble>
                            </MessageContent>
                          </Message>
                        </MessageScrollerItem>
                      );
                    const row = entry.row;
                    if (
                      row.role === 'assistant' &&
                      row.status === 'pending' &&
                      waitingForReply &&
                      row.aiRequestId === pending
                    )
                      return null;
                    return (
                      <MessageScrollerItem
                        key={`message-${row.id}`}
                        messageId={row.id}
                        scrollAnchor={row.role === 'user'}
                      >
                        <Message align={row.role === 'user' ? 'end' : 'start'}>
                          <MessageContent>
                            <MessageHeader className="sr-only">
                              {row.role === 'user' ? '你' : 'AI 助手'}
                              {row.intent === 'breakdown' && ' · 任务评估'}
                            </MessageHeader>
                            <Bubble
                              variant={row.role === 'user' ? 'tinted' : 'ghost'}
                              className={cn(row.role === 'assistant' && 'w-full max-w-full')}
                            >
                              <BubbleContent
                                className={cn(
                                  row.role === 'assistant'
                                    ? 'flex w-full flex-col gap-4'
                                    : 'rounded-3xl px-4 py-2.5',
                                )}
                              >
                                {row.contentMd &&
                                  (animatedRequestId &&
                                  row.role === 'assistant' &&
                                  row.aiRequestId === animatedRequestId ? (
                                    <AssistantStreamingMarkdown
                                      playback={playback}
                                      source={row.contentMd}
                                    />
                                  ) : (
                                    <MarkdownPreview source={row.contentMd} />
                                  ))}
                                {statuses[row.status] && (
                                  <p role="status" className="text-xs text-muted-foreground">
                                    {statuses[row.status]}
                                  </p>
                                )}
                                {(row.status === 'failed' || row.status === 'invalid') &&
                                  row.aiRequestId && (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => {
                                        if (row.aiRequestId)
                                          void getAnalysisRequest(
                                            scope,
                                            cid,
                                            row.aiRequestId,
                                            new AbortController().signal,
                                          )
                                            .then((result) =>
                                              setError(requestFailureText(result.errorCode)),
                                            )
                                            .catch((failure) =>
                                              setError(aiFailureMessage(failure)),
                                            );
                                      }}
                                    >
                                      查看失败原因
                                    </Button>
                                  )}
                                {row.role === 'assistant' && row.sourceManifest && (
                                  <Trace>
                                    <TraceCollapsible>
                                      <TraceCollapsibleTrigger>
                                        <TraceLine>
                                          <TraceIcon>
                                            <FileText />
                                          </TraceIcon>
                                          <TraceTitle>参考来源</TraceTitle>
                                          <TraceDescription>
                                            {row.sourceManifest.sources.length} 项
                                          </TraceDescription>
                                        </TraceLine>
                                      </TraceCollapsibleTrigger>
                                      <TraceCollapsibleContent>
                                        <Trace>
                                          {row.sourceManifest.sources.map((s) =>
                                            sourceLink(row, s),
                                          )}
                                        </Trace>
                                      </TraceCollapsibleContent>
                                    </TraceCollapsible>
                                  </Trace>
                                )}
                                {row.payload?.output.assessment.length ? (
                                  <Trace>
                                    <TraceCollapsible>
                                      <TraceCollapsibleTrigger>
                                        <TraceLine>
                                          <TraceTitle>任务覆盖评估</TraceTitle>
                                        </TraceLine>
                                      </TraceCollapsibleTrigger>
                                      <TraceCollapsibleContent>
                                        <div className="flex flex-col gap-3">
                                          {row.payload.output.assessment.map((a, i) => (
                                            <div key={i}>
                                              <Badge variant="outline">
                                                {coverage[a.coverage]}
                                              </Badge>
                                              <p className="text-sm">{a.requirement}</p>
                                              <MarkdownPreview source={a.explanation} />
                                            </div>
                                          ))}
                                        </div>
                                      </TraceCollapsibleContent>
                                    </TraceCollapsible>
                                  </Trace>
                                ) : null}
                                {Boolean(row.payload?.output.questions.length) && (
                                  <Trace>
                                    <TraceCollapsible>
                                      <TraceCollapsibleTrigger>
                                        <TraceLine>
                                          <TraceTitle>待澄清问题</TraceTitle>
                                          <TraceDescription>
                                            {row.payload?.output.questions.length} 项
                                          </TraceDescription>
                                        </TraceLine>
                                      </TraceCollapsibleTrigger>
                                      <TraceCollapsibleContent>
                                        <div className="flex flex-col gap-2">
                                          {row.payload?.output.questions.map((question, index) => (
                                            <MarkdownPreview key={index} source={question} />
                                          ))}
                                        </div>
                                      </TraceCollapsibleContent>
                                    </TraceCollapsible>
                                  </Trace>
                                )}
                                {Boolean(row.payload?.output.drafts.length) &&
                                  row.id !== draftSet?.sourceMessageId && (
                                    <Trace>
                                      <TraceCollapsible>
                                        <TraceCollapsibleTrigger>
                                          <TraceLine>
                                            <TraceTitle>本轮生成草稿</TraceTitle>
                                            <TraceDescription>
                                              {row.payload?.output.drafts.length} 项
                                            </TraceDescription>
                                          </TraceLine>
                                        </TraceCollapsibleTrigger>
                                        <TraceCollapsibleContent>
                                          <div className="flex flex-col gap-3">
                                            {row.payload?.output.drafts.map((draft, index) => (
                                              <div key={index}>
                                                <p className="text-sm font-medium">
                                                  {draft.title} · {draft.priority}
                                                </p>
                                                <MarkdownPreview
                                                  source={draft.descriptionMd ?? ''}
                                                />
                                              </div>
                                            ))}
                                          </div>
                                        </TraceCollapsibleContent>
                                      </TraceCollapsible>
                                    </Trace>
                                  )}
                                {row.payload?.confirmation &&
                                  row.id !== draftSet?.sourceMessageId && (
                                    <div className="flex flex-wrap gap-2">
                                      {row.payload.confirmation.createdTasks.map((t) => (
                                        <Button
                                          key={t.id}
                                          variant="link"
                                          size="sm"
                                          nativeButton={false}
                                          role="link"
                                          render={
                                            <Link to={paths.task(tenantId, projectId, t.id)} />
                                          }
                                        >
                                          {t.code}
                                        </Button>
                                      ))}
                                    </div>
                                  )}
                              </BubbleContent>
                            </Bubble>
                            {row.role === 'assistant' && row.contentMd && (
                              <MessageFooter>
                                <Tooltip>
                                  <TooltipTrigger
                                    render={<Button variant="ghost" size="icon-sm" />}
                                    aria-label="复制回答"
                                    onClick={() =>
                                      void navigator.clipboard
                                        .writeText(row.contentMd)
                                        .catch(() => setError('复制失败，请选择文字复制。'))
                                    }
                                  >
                                    <Copy />
                                  </TooltipTrigger>
                                  <TooltipContent>复制回答</TooltipContent>
                                </Tooltip>
                              </MessageFooter>
                            )}
                          </MessageContent>
                        </Message>
                      </MessageScrollerItem>
                    );
                  })}
                  {submission &&
                    !(
                      submission.requestId &&
                      rows.some(
                        (row) => row.role === 'user' && row.aiRequestId === submission.requestId,
                      )
                    ) && (
                      <MessageScrollerItem messageId="submitted-question" scrollAnchor>
                        <Message align="end">
                          <MessageContent>
                            <MessageHeader className="sr-only">你</MessageHeader>
                            <Bubble variant="tinted">
                              <BubbleContent className="rounded-3xl px-4 py-2.5">
                                <MarkdownPreview source={submission.question} />
                              </BubbleContent>
                            </Bubble>
                          </MessageContent>
                        </Message>
                      </MessageScrollerItem>
                    )}
                  {(waitingForReply ||
                    (preview && !replyFinished) ||
                    (submission && uncertain)) && (
                    <MessageScrollerItem
                      messageId="stream-preview"
                      aria-label={preview ? '流式回答预览' : '助手正在回复'}
                    >
                      <Message>
                        <MessageContent>
                          <MessageHeader className="sr-only">AI 助手</MessageHeader>
                          <Bubble variant="ghost" className="w-full max-w-full">
                            <BubbleContent className="flex w-full flex-col gap-3">
                              <p
                                role="status"
                                aria-label="助手回复状态"
                                className="text-sm text-muted-foreground"
                              >
                                {uncertain
                                  ? '发送结果待确认'
                                  : preview
                                    ? '正在回答…'
                                    : pending
                                      ? '正在思考…'
                                      : '正在发送…'}
                              </p>
                              {preview && (
                                <AssistantStreamingMarkdown playback={playback} source={preview} />
                              )}
                            </BubbleContent>
                          </Bubble>
                        </MessageContent>
                      </Message>
                    </MessageScrollerItem>
                  )}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton aria-label="滚动到最新消息" />
            </MessageScroller>
          </MessageScrollerProvider>
          <div className="mx-auto flex w-full max-w-3xl shrink-0 flex-col gap-2 px-1">
            {archived ? (
              <p className="text-sm text-muted-foreground">项目已归档，仅可阅读历史。</p>
            ) : (
              <>
                {(!featureAvailability(availability.data, 'requirement_analysis').available ||
                  availability.isError) && (
                  <section aria-label="需求讨论能力">
                    <p className="text-xs text-muted-foreground">需求讨论</p>
                    <AiAvailabilityNotice tenantId={tenantId} feature="requirement_analysis" />
                  </section>
                )}
                {(!featureAvailability(availability.data, 'breakdown').available ||
                  availability.isError) && (
                  <section aria-label="任务草稿生成能力">
                    <p className="text-xs text-muted-foreground">任务草稿生成</p>
                    <AiAvailabilityNotice tenantId={tenantId} feature="breakdown" />
                  </section>
                )}
              </>
            )}
            <form
              ref={promptForm}
              onSubmit={(event) => {
                event.preventDefault();
                if (canSend) mutation.mutate('discussion');
              }}
            >
              <TraceCollapsible>
                <InputGroup className="rounded-3xl bg-background! shadow-sm has-disabled:opacity-100">
                  <InputGroupAddon align="block-start" className="p-0">
                    <TraceCollapsibleContent className="mx-3 max-h-44 overflow-y-auto border-l-0 px-1">
                      {sources}
                    </TraceCollapsibleContent>
                  </InputGroupAddon>
                  <InputGroupTextarea
                    aria-label="需求讨论问题"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    maxLength={8000}
                    className="max-h-40 min-h-16 px-4 py-3 md:text-base"
                    onKeyDown={(event) => {
                      if (
                        event.key === 'Enter' &&
                        !event.shiftKey &&
                        !event.nativeEvent.isComposing
                      ) {
                        event.preventDefault();
                        promptForm.current?.requestSubmit();
                      }
                    }}
                    placeholder="讨论需求细节、补充边界，或询问任务方案…"
                    disabled={archived || busy || uncertain || !documents.data || !sessionReady}
                  />
                  <InputGroupAddon align="block-end" className="flex-wrap gap-2 px-3 pb-3">
                    <TraceCollapsibleTrigger
                      aria-label="参考资料"
                      className="rounded-full border border-primary/20 bg-primary/5 px-2.5 py-1.5 text-primary"
                    >
                      <FileText className="size-3.5" aria-hidden="true" />
                      <span className="text-xs">
                        参考资料 · {mode === 'all' ? '全部 PRD' : `${selected.length} 份 PRD`}
                        {includeTasks ? ' · 已有任务' : ''}
                        {includePrototypes ? ' · 交互稿' : ''}
                      </span>
                    </TraceCollapsibleTrigger>
                    <InputGroupButton
                      variant="ghost"
                      className="h-8 rounded-full border border-primary/20 bg-primary/5 px-2.5 text-primary hover:bg-primary/10"
                      disabled={
                        archived ||
                        requirement.data.status === 'cancelled' ||
                        busy ||
                        uncertain ||
                        dirtyDraft ||
                        !documents.data ||
                        !sessionReady ||
                        !featureAvailability(availability.data, 'breakdown').available
                      }
                      onClick={() => {
                        if (draftQuery.data?.draftSet?.state === 'pending') setRegenerate(true);
                        else mutation.mutate('breakdown');
                      }}
                    >
                      <Sparkles data-icon="inline-start" />
                      生成任务草稿
                    </InputGroupButton>
                    <div className="ml-auto flex items-center gap-2">
                      <InputGroupText className="text-xs">{question.length}/8000</InputGroupText>
                      {pending && (
                        <InputGroupButton
                          aria-label="停止生成"
                          size="icon-sm"
                          variant="outline"
                          className="rounded-full"
                          onClick={() => manage.mutate('stop')}
                          disabled={manage.isPending}
                        >
                          <Square />
                        </InputGroupButton>
                      )}
                      <InputGroupButton
                        type="submit"
                        size="icon-sm"
                        variant="default"
                        className="rounded-full"
                        aria-label="发送"
                        disabled={!canSend}
                      >
                        <ArrowUp />
                      </InputGroupButton>
                    </div>
                  </InputGroupAddon>
                </InputGroup>
              </TraceCollapsible>
            </form>
            <p className="text-center text-xs text-muted-foreground">
              仅本人可见 · 对话自动保存；草稿编辑需保存或确认创建，普通发送不会创建任务。
            </p>
          </div>
        </div>
      </div>
      <UnsavedNavigation
        dirty={
          !deletedCid &&
          !(manage.isPending && manage.variables === 'delete') &&
          (Boolean(question.trim()) || uncertain)
        }
        description="还有未发送文字或结果未知的操作，请先回查或保留内容。"
      />
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除当前会话？</DialogTitle>
            <DialogDescription>
              聊天与当前草稿将删除，已创建任务和已发生用量保留。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setDeleteOpen(false)}>
              取消
            </Button>
            <Button
              variant="destructive"
              disabled={manage.isPending}
              onClick={() => manage.mutate('delete')}
            >
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={regenerate} onOpenChange={setRegenerate}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>替换当前任务草稿？</DialogTitle>
            <DialogDescription>
              成功生成后替换当前集合，原始生成结果仍在历史消息中保留；生成失败保留原草稿。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setRegenerate(false)}>
              取消
            </Button>
            <Button
              onClick={() => {
                setRegenerate(false);
                generateReplacement();
              }}
            >
              确认重新生成
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
  function generateReplacement() {
    if (!conversation || !requirement.data || !documents.data) return;
    operation.current = {
      cid,
      key: crypto.randomUUID(),
      body: {
        intent: 'breakdown',
        conversationVersion: conversation.version,
        draftVersion: draftQuery.data?.draftVersion ?? conversation.draftVersion,
        question: question.trim() || '请结合讨论和已保存草稿重新生成完整的任务草稿集合。',
        context: {
          mode,
          requirementVersion: requirement.data.version,
          prdVersion: documents.data.prdVersion,
          ...(mode === 'selected'
            ? {
                documents: files
                  .filter((f) => selected.includes(f.id))
                  .map((f) => ({ resourceId: f.id, contentRevision: f.contentRevision })),
              }
            : {}),
        },
      },
    };
    mutation.mutate('retry');
  }
}
