import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ApiError, isAbortError } from '@/lib/api/client';
import {
  createAnalysisConversation,
  streamAnalysisMessage,
  getAssistantRequestByKey,
} from './requirement-assistant-api';
import { createAssistantTextPlayback } from './assistant-text-playback';
import type {
  ResourceScope,
  ResourceNode,
  AnalysisInput,
  AnalysisConversation,
} from './resource-schemas';

type AssistantSelection = {
  mode: 'all' | 'selected';
  selected: string[];
  includeTasks: boolean;
  includePrototypes: boolean;
};
type AssistantOperationOptions = {
  scope: ResourceScope;
  cid: string;
  conversation: AnalysisConversation | undefined;
  requirementVersion: number | undefined;
  prdVersion: number | undefined;
  draftVersion: number | undefined;
  hasPendingDraft: boolean;
  selection: AssistantSelection;
  files: ResourceNode[];
  dirtyDraft: boolean;
  onConversationCreated: (id: string) => void;
  refresh: () => Promise<void>;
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
export const requestFailureText = (code: string | null) =>
  requestFailureMessages[code ?? ''] ?? '请求未完成，请核对当前权限、资料和 AI 配置后重试。';
export function useAssistantOperation({
  scope,
  cid,
  conversation,
  requirementVersion,
  prdVersion,
  draftVersion,
  hasPendingDraft,
  selection,
  files,
  dirtyDraft,
  onConversationCreated: setCreatedCid,
  refresh,
}: AssistantOperationOptions) {
  const { mode, selected, includeTasks, includePrototypes } = selection;
  const [question, setQuestion] = useState('');
  const [submission, setSubmission] = useState<{
    question: string;
    requestId: string | null;
  } | null>(null);
  const submittedQuestion = useRef('');
  const [preview, setPreview] = useState('');
  const [playback] = useState(createAssistantTextPlayback);
  const [animatedRequestId, setAnimatedRequestId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [localRequest, setLocalRequest] = useState<string | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const operation = useRef<{ cid: string; body: AnalysisInput; key: string } | null>(null);
  const controller = useRef<AbortController | null>(null);
  async function recoverRequest() {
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
  async function prepareSubmission(intent: 'discussion' | 'breakdown'): Promise<boolean> {
    if (requirementVersion === undefined || prdVersion === undefined) return false;
    if (intent === 'breakdown' && hasPendingDraft) {
      setError('再次生成会替换当前草稿；请点击“确认重新生成”。');
      return false;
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
        draftVersion: draftVersion ?? current.draftVersion,
        question: sentQuestion,
        context: {
          mode,
          requirementVersion,
          prdVersion,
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
    return true;
  }
  async function streamAttempt(intent: 'discussion' | 'breakdown' | 'retry'): Promise<void> {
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
  }
  useEffect(() => () => controller.current?.abort(), []);
  const mutation = useMutation({
    mutationFn: async (intent: 'discussion' | 'breakdown' | 'recover' | 'retry') => {
      setError('');
      if (intent === 'recover') return recoverRequest();
      if (dirtyDraft) throw new Error('请先保存任务草稿，再讨论或生成。');
      if (intent !== 'retry' && !(await prepareSubmission(intent))) return;
      await streamAttempt(intent);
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
  function clearOperation() {
    operation.current = null;
  }
  function prepareStop() {
    playback.reset();
    setAnimatedRequestId(null);
  }
  function finishStop() {
    setLocalRequest(null);
    controller.current?.abort();
    setPreview('');
  }
  function retryWith(body: AnalysisInput) {
    operation.current = { cid, key: crypto.randomUUID(), body };
    mutation.mutate('retry');
  }
  return {
    question,
    setQuestion,
    submission,
    preview,
    playback,
    animatedRequestId,
    setError,
    error,
    localRequest,
    uncertain,
    setUncertain,
    mutation,
    clearOperation,
    prepareStop,
    finishStop,
    retryWith,
  };
}
