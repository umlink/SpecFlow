import { useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { Plus, Send, Square, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { ApiError, isAbortError } from '@/lib/api/client';
import { aiAvailabilityQuery, featureAvailability } from '@/features/ai/availability';
import {
  analysisKeys,
  analysisConversationsQuery,
  analysisMessagesQuery,
  resourceTreeQuery,
} from './resource-queries';
import {
  createAnalysisConversation,
  sendAnalysisMessage,
  cancelAnalysisRequest,
  deleteAnalysisConversation,
} from './resource-api';
import type { ResourceScope, AnalysisMessage } from './resource-schemas';

export function RequirementAnalysisPanel({
  scope,
  requirementVersion,
  archived,
  onSource,
}: {
  scope: ResourceScope;
  requirementVersion: number;
  archived: boolean;
  onSource: (id: string, heading?: string) => void;
}) {
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const cid = params.get('conversationId') ?? '';
  const [question, setQuestion] = useState(''),
    [selected, setSelected] = useState<string[]>([]),
    [mode, setMode] = useState<'all' | 'selected'>('all'),
    [error, setError] = useState(''),
    [sending, setSending] = useState(false),
    [confirmDelete, setConfirmDelete] = useState(false);
  const retainedSend = useRef<{ signature: string; key: string } | null>(null);
  const availability = useQuery(aiAvailabilityQuery(scope.tenantId)),
    gate = featureAvailability(availability.data, 'requirement_analysis');
  const documents = useQuery(resourceTreeQuery(scope, 'prd'));
  const conversations = useInfiniteQuery(analysisConversationsQuery(scope));
  const messages = useInfiniteQuery({
    ...analysisMessagesQuery(scope, cid),
    refetchInterval: sending
      ? 2000
      : (query) => (query.state.data?.pages[0]?.conversation.inFlightRequestId ? 2000 : false),
  });
  const conversation = messages.data?.pages[0]?.conversation;
  const pendingRequest = conversation?.inFlightRequestId;
  const rows =
    messages.data?.pages
      .slice()
      .reverse()
      .flatMap((p) => p.items) ?? [];
  const choose = (id: string) => {
    setParams(
      (old) => {
        const next = new URLSearchParams(old);
        next.set('conversationId', id);
        return next;
      },
      { replace: true },
    );
    setError('');
  };
  async function refresh() {
    await client.invalidateQueries({ queryKey: analysisKeys(scope) });
  }
  const mutation = useMutation({
    mutationFn: async (fn: () => Promise<unknown>) => fn(),
    onSuccess: refresh,
    onError: (cause) => {
      if (!isAbortError(cause))
        setError(
          cause instanceof ApiError
            ? cause.message
            : cause instanceof Error
              ? cause.message
              : '操作失败，请重试。',
        );
    },
  });
  const prds = documents.data?.items.filter((n) => n.nodeType === 'file') ?? [];
  const currentSources = mode === 'all' ? prds : prds.filter((n) => selected.includes(n.id));
  const last = rows.filter((row) => row.role === 'assistant').at(-1);
  const previous = last?.sourceManifest;
  const contextChanged = Boolean(
    previous &&
    (previous.requirementVersion !== requirementVersion ||
      previous.prdVersion !== documents.data?.prdVersion ||
      previous.mode !== mode ||
      previous.sources
        .filter((s) => s.resourceId)
        .map((s) => s.resourceId)
        .sort()
        .join(',') !==
        currentSources
          .map((n) => n.id)
          .sort()
          .join(',')),
  );
  async function send() {
    if (!question.trim() || !documents.data || !gate.available) return;
    setSending(true);
    setError('');
    try {
      const active =
        cid && conversation
          ? conversation
          : await createAnalysisConversation(scope, crypto.randomUUID());
      if (!cid) choose(active.id);
      const body = {
        conversationVersion: active.version,
        question: question.trim(),
        context: {
          mode,
          requirementVersion,
          prdVersion: documents.data.prdVersion,
          ...(mode === 'selected'
            ? {
                documents: currentSources.map((n) => ({
                  resourceId: n.id,
                  contentRevision: n.contentRevision,
                })),
              }
            : {}),
        },
      };
      const signature = JSON.stringify({ cid: active.id, body });
      const key =
        retainedSend.current?.signature === signature
          ? retainedSend.current.key
          : crypto.randomUUID();
      retainedSend.current = { signature, key };
      const result = await sendAnalysisMessage(scope, active.id, body, key);
      if (result.status === 'success') {
        setQuestion('');
        retainedSend.current = null;
      } else if (result.status !== 'processing')
        setError(result.errorCode ?? '本次回答未生效，请检查资料后重新提问。');
    } catch (cause) {
      if (!isAbortError(cause))
        setError(
          cause instanceof ApiError
            ? cause.status === 409
              ? '资料或会话已更新，请刷新后重试；已输入的问题保留。'
              : cause.message
            : '网络结果尚未确定，请刷新会话查看原请求，避免重复发送。',
        );
    } finally {
      setSending(false);
      await refresh();
    }
  }
  const statusLabel: Record<AnalysisMessage['status'], string> = {
    pending: '分析中…',
    completed: '',
    failed: '分析失败，可核对资料后重新提问。',
    cancelled: '已停止，已发生用量仍计入。',
    invalid: '本次回答已失效，未保存为有效结果。',
  };
  return (
    <section
      aria-label="AI 需求分析"
      className="flex min-h-[650px] min-w-0 flex-col rounded-xl border"
    >
      <div className="space-y-3 border-b p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">AI 需求分析</h3>
            <p className="mt-1 text-xs text-muted-foreground">个人会话 · AI 生成，需人工核对</p>
          </div>
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="新建分析会话"
              disabled={archived || sending || mutation.isPending}
              onClick={() =>
                mutation.mutate(async () => {
                  const created = await createAnalysisConversation(scope, crypto.randomUUID());
                  choose(created.id);
                })
              }
            >
              <Plus />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="删除分析会话"
              disabled={archived || !conversation || sending}
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 />
            </Button>
          </div>
        </div>
        <label className="block text-xs text-muted-foreground">
          历史会话
          <select
            className="mt-1 h-9 w-full rounded-md border bg-background px-2 text-sm text-foreground"
            value={cid}
            onChange={(event) => choose(event.target.value)}
            disabled={sending}
          >
            <option value="">新会话</option>
            {conversations.data?.pages
              .flatMap((p) => p.items)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title} · {new Date(c.updatedAt).toLocaleDateString()}
                </option>
              ))}
          </select>
        </label>
        {conversations.hasNextPage && (
          <Button variant="ghost" size="sm" onClick={() => void conversations.fetchNextPage()}>
            更多会话
          </Button>
        )}
        <div className="flex items-center gap-4 text-xs">
          <label className="flex items-center gap-1.5">
            <input
              type="radio"
              name="analysis-context"
              checked={mode === 'all'}
              onChange={() => setMode('all')}
              disabled={sending}
            />
            全部 PRD
          </label>
          <label className="flex items-center gap-1.5">
            <input
              type="radio"
              name="analysis-context"
              checked={mode === 'selected'}
              onChange={() => setMode('selected')}
              disabled={sending}
            />
            指定 PRD
          </label>
        </div>
        {mode === 'selected' && (
          <fieldset className="max-h-40 space-y-1 overflow-auto rounded-md border p-2">
            <legend className="px-1 text-xs text-muted-foreground">参考文档</legend>
            {prds.map((n) => (
              <label key={n.id} className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={selected.includes(n.id)}
                  disabled={sending}
                  onChange={(event) =>
                    setSelected((old) =>
                      event.target.checked ? [...old, n.id] : old.filter((id) => id !== n.id),
                    )
                  }
                />
                <span className="truncate">{n.name}</span>
              </label>
            ))}
            {prds.length === 0 && (
              <p className="text-xs text-muted-foreground">
                暂无 PRD，请使用全部模式参考简要说明。
              </p>
            )}
          </fieldset>
        )}
        <p className="text-xs text-muted-foreground">
          本次参考：需求简要说明
          {currentSources.length ? ` + ${currentSources.length} 份 PRD` : '（没有选中 PRD）'}
          。内容会发送至组织配置的模型。
        </p>
        {contextChanged && (
          <p role="status" className="text-xs text-muted-foreground">
            资料范围或修订已变化，下一轮开始新的上下文段；旧对话仍可查看。
          </p>
        )}
      </div>
      <div
        className="max-h-[650px] min-h-60 flex-1 space-y-4 overflow-y-auto p-4"
        aria-live="polite"
      >
        {messages.hasNextPage && (
          <Button variant="ghost" size="sm" onClick={() => void messages.fetchNextPage()}>
            加载更早消息
          </Button>
        )}
        {!rows.length && (
          <div className="space-y-3 py-5 text-sm text-muted-foreground">
            <p>从需求目标、流程和边界开始提问。</p>
            {['概括需求目标与主要流程', '检查遗漏、矛盾与待确认问题', '提炼验收点与测试关注点'].map(
              (text) => (
                <Button
                  key={text}
                  variant="outline"
                  size="sm"
                  className="h-auto w-full justify-start whitespace-normal py-2 text-left"
                  onClick={() => setQuestion(text)}
                >
                  {text}
                </Button>
              ),
            )}
          </div>
        )}
        {rows.map((row) => (
          <article
            key={row.id}
            className={
              row.role === 'user'
                ? 'rounded-lg bg-muted p-3'
                : 'space-y-2 border-b pb-4 last:border-b-0'
            }
          >
            <p className="mb-1 text-xs font-medium text-muted-foreground">
              {row.role === 'user' ? '你' : 'AI 助手'}
            </p>
            {row.contentMd && <MarkdownPreview source={row.contentMd} />}{' '}
            {statusLabel[row.status] && (
              <p className="text-xs text-muted-foreground">{statusLabel[row.status]}</p>
            )}
            {row.role === 'assistant' && row.sourceManifest && (
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer">
                  参考来源 · {row.sourceManifest.sources.length} 项
                </summary>
                <div className="mt-2 space-y-1">
                  {row.sourceManifest.sources.map((source) => {
                    const current = prds.find((n) => n.id === source.resourceId);
                    const valid =
                      !source.resourceId || current?.contentRevision === source.contentRevision;
                    const citations =
                      row.sourceManifest?.citations.filter((c) => c.sourceId === source.sourceId) ??
                      [];
                    return (
                      <div key={source.sourceId}>
                        <button
                          type="button"
                          className="text-left underline underline-offset-2 disabled:no-underline"
                          disabled={!source.resourceId || !valid}
                          onClick={() => {
                            if (source.resourceId)
                              onSource(source.resourceId, citations[0]?.headingId);
                          }}
                        >
                          {source.name} · 修订 {source.contentRevision}
                        </button>
                        {!valid && <span> · 已更新或不可用</span>}
                        {citations.length === 0 && <span> · 未提供章节引用</span>}
                      </div>
                    );
                  })}
                </div>
              </details>
            )}
          </article>
        ))}
      </div>
      {(error || messages.isError || conversations.isError) && (
        <Alert variant="destructive">
          <AlertDescription>
            {error || '会话加载失败。'}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void refresh();
                void documents.refetch();
              }}
            >
              刷新会话与资料
            </Button>
          </AlertDescription>
        </Alert>
      )}
      <div className="space-y-2 border-t p-4">
        {(!gate.available || archived) && (
          <p className="text-xs text-muted-foreground">
            {archived
              ? '归档项目只可阅读已有会话。'
              : `需求分析尚不可用${gate.reason ? `（${gate.reason}）` : ''}，请在组织 AI 设置中配置。`}
          </p>
        )}
        <label className="sr-only" htmlFor="requirement-analysis-question">
          需求分析问题
        </label>
        <Textarea
          id="requirement-analysis-question"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          maxLength={8000}
          placeholder="输入问题，AI 将基于上方参考资料回答…"
          className="min-h-24"
          disabled={archived}
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">{question.length}/8000</span>
          <div className="flex gap-2">
            {pendingRequest && (
              <Button
                variant="outline"
                size="sm"
                disabled={mutation.isPending}
                onClick={() =>
                  mutation.mutate(() => cancelAnalysisRequest(scope, cid, pendingRequest))
                }
              >
                <Square data-icon="inline-start" />
                停止
              </Button>
            )}
            <Button
              size="sm"
              disabled={
                archived ||
                sending ||
                Boolean(pendingRequest) ||
                !gate.available ||
                !question.trim() ||
                !documents.data ||
                (mode === 'selected' && !currentSources.length)
              }
              onClick={() => void send()}
            >
              <Send data-icon="inline-start" />
              {sending || pendingRequest ? '分析中' : '发送'}
            </Button>
          </div>
        </div>
      </div>
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除分析会话</DialogTitle>
            <DialogDescription>会话正文删除后不可恢复，已发生的模型用量仍保留。</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={() =>
                mutation.mutate(async () => {
                  if (conversation)
                    await deleteAnalysisConversation(scope, cid, conversation.version);
                  choose('');
                  setConfirmDelete(false);
                })
              }
            >
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
