import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Play, Send, Square } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { ApiError } from '@/lib/api/client';
import { clientErrorCodes } from '@/lib/api/error-codes';
import { CreateDefectDialog } from '@/features/defects/create-defect-dialog';
import { finishRun, startRun, submitHumanResult } from './api';
import { testRunQuery, testingScope } from './queries';

type Draft = { observedMd: string; failedStepId: string; evidenceRefs: string };

export function TestRunDetailSheet({
  tenantId,
  projectId,
  runId,
  onClose,
}: {
  tenantId: string;
  projectId: string;
  runId: string | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [error, setError] = useState<string | null>(null);
  const startKey = useRef<string | null>(null);
  const finishKey = useRef<string | null>(null);
  const resultKeys = useRef<Record<string, string>>({});
  const query = useQuery({
    ...testRunQuery(tenantId, projectId, runId ?? ''),
    enabled: Boolean(runId),
  });
  const invalidate = async () => {
    await queryClient.invalidateQueries({
      queryKey: [...testingScope(tenantId, projectId), 'run', runId],
    });
    await queryClient.invalidateQueries({
      queryKey: [...testingScope(tenantId, projectId), 'runs'],
    });
  };
  const startMutation = useMutation({
    mutationFn: () => {
      if (!query.data) throw new Error('批次尚未加载。');
      return startRun(
        tenantId,
        projectId,
        query.data.id,
        query.data.version,
        (startKey.current ??= crypto.randomUUID()),
      );
    },
    onSuccess: async () => {
      startKey.current = null;
      await invalidate();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code !== clientErrorCodes.NETWORK_ERROR)
        startKey.current = null;
    },
  });
  const finishMutation = useMutation({
    mutationFn: () => {
      if (!query.data) throw new Error('批次尚未加载。');
      return finishRun(
        tenantId,
        projectId,
        query.data.id,
        query.data.version,
        (finishKey.current ??= crypto.randomUUID()),
      );
    },
    onSuccess: async () => {
      finishKey.current = null;
      await invalidate();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code !== clientErrorCodes.NETWORK_ERROR)
        finishKey.current = null;
    },
  });
  const resultMutation = useMutation({
    mutationFn: ({
      itemId,
      status,
    }: {
      itemId: string;
      status: 'passed' | 'failed' | 'blocked' | 'skipped';
    }) => {
      const run = query.data;
      const item = run?.items.find((candidate) => candidate.id === itemId);
      if (!run || !item) throw new Error('测试项尚未加载。');
      const draft = drafts[itemId] ?? { observedMd: '', failedStepId: '', evidenceRefs: '' };
      if (!draft.observedMd.trim()) throw new Error('请填写实际观察或未执行原因。');
      const evidence = draft.evidenceRefs.trim()
        ? {
            refs: draft.evidenceRefs
              .split(',')
              .map((ref) => ref.trim())
              .filter(Boolean),
          }
        : undefined;
      return submitHumanResult(
        tenantId,
        projectId,
        run.id,
        item.id,
        status === 'failed'
          ? {
              status,
              version: item.version,
              observedMd: draft.observedMd,
              failedStepId: draft.failedStepId,
              ...(evidence ? { evidence } : {}),
            }
          : {
              status,
              version: item.version,
              observedMd: draft.observedMd,
              ...(evidence ? { evidence } : {}),
            },
        (resultKeys.current[item.id] ??= crypto.randomUUID()),
      );
    },
    onSuccess: async (_result, variables) => {
      delete resultKeys.current[variables.itemId];
      await invalidate();
    },
    onError: (error, variables) => {
      if (error instanceof ApiError && error.code !== clientErrorCodes.NETWORK_ERROR)
        delete resultKeys.current[variables.itemId];
    },
  });
  async function act(action: () => Promise<unknown>): Promise<void> {
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : cause instanceof Error
            ? cause.message
            : '操作未完成，请重试。',
      );
    }
  }
  const busy = startMutation.isPending || finishMutation.isPending || resultMutation.isPending;
  return (
    <Sheet
      open={Boolean(runId)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent className="w-full overflow-y-auto sm:max-w-3xl">
        <SheetHeader>
          <SheetTitle>
            {query.data
              ? `${query.data.channel === 'human' ? '人工' : 'AI 客户端自报'}测试批次`
              : '执行批次'}
          </SheetTitle>
          <SheetDescription>
            {query.data
              ? `${query.data.itemCount} 条用例 · ${query.data.context.environmentId} · ${query.data.channel === 'ai' ? '结果由本地 AI 客户端自报，平台未验证真实命令执行' : ''} · ${query.data.validity === 'outdated' ? '内容已变化' : '依据有效性待确认'}`
              : '逐项查看并回写执行结果'}
          </SheetDescription>
        </SheetHeader>
        {query.isPending ? (
          <Skeleton className="mt-6 h-64" />
        ) : query.isError ? (
          <p className="mt-6 text-sm text-destructive">执行批次加载失败，请重试。</p>
        ) : (
          query.data && (
            <div className="mt-6 flex flex-col gap-5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={query.data.status === 'finished' ? 'secondary' : 'outline'}>
                  {query.data.status}
                </Badge>
                <span className="text-xs text-muted-foreground">
                  通过 {query.data.resultCounts.passed ?? 0} · 失败{' '}
                  {query.data.resultCounts.failed ?? 0} · 未执行{' '}
                  {query.data.resultCounts.not_run ?? 0}
                </span>
                {query.data.channel === 'human' && query.data.status === 'pending' && (
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() => void act(() => startMutation.mutateAsync())}
                  >
                    <Play data-icon="inline-start" />
                    开始
                  </Button>
                )}
                {query.data.channel === 'human' && query.data.status === 'running' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void act(() => finishMutation.mutateAsync())}
                  >
                    <Square data-icon="inline-start" />
                    结束批次
                  </Button>
                )}
              </div>
              {query.data.items.map((item) => {
                const failedStepIndex = item.steps.findIndex(
                  (step) => step.stepId === item.failedStepId,
                );
                const draft = drafts[item.id] ?? {
                  observedMd: item.observedMd ?? '',
                  failedStepId: item.failedStepId ?? '',
                  evidenceRefs: '',
                };
                return (
                  <div key={item.id} className="flex flex-col gap-3 rounded-xl border p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-medium">
                          {item.caseCode ?? '测试用例'} · {item.caseTitle ?? item.caseId}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          用例版本 {item.caseVersion} · 条目版本 {item.version}
                          {item.outdated ? ' · 已过期' : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant={item.status === 'passed' ? 'secondary' : 'outline'}>
                          {item.status}
                        </Badge>
                        {item.status === 'failed' && (
                          <CreateDefectDialog
                            tenantId={tenantId}
                            projectId={projectId}
                            sourceTestRunItemId={item.id}
                            initialTitle={`${item.caseCode ?? '测试用例'}：${item.caseTitle ?? '测试失败'}`}
                            trigger={
                              <Button type="button" size="sm" variant="secondary">
                                创建缺陷
                              </Button>
                            }
                          />
                        )}
                      </div>
                    </div>
                    <ol className="flex min-w-0 flex-col gap-2 text-sm">
                      {item.steps.map((step, index) => (
                        <li key={step.stepId} className="break-words [overflow-wrap:anywhere]">
                          <p>
                            步骤 {index + 1}：{step.action}
                          </p>
                          <p className="text-muted-foreground">预期：{step.expected}</p>
                        </li>
                      ))}
                    </ol>
                    {item.failedStepId && (
                      <p className="break-words text-sm [overflow-wrap:anywhere]">
                        失败步骤：
                        {failedStepIndex >= 0 ? `步骤 ${failedStepIndex + 1}` : item.failedStepId}
                      </p>
                    )}
                    {item.observedMd && (
                      <section aria-label="已提交的实际观察" className="min-w-0">
                        <h4 className="mb-2 text-sm font-medium">实际观察 / 未执行原因</h4>
                        <MarkdownPreview source={item.observedMd} />
                      </section>
                    )}
                    {item.evidence && (item.evidence.refs.length > 0 || item.evidence.notesMd) && (
                      <section aria-label="已提交的证据" className="flex min-w-0 flex-col gap-2">
                        <h4 className="text-sm font-medium">证据</h4>
                        <ul className="flex flex-col gap-1 text-sm">
                          {item.evidence.refs.map((ref, index) => (
                            <li key={`${index}-${ref}`} className="break-all">
                              {ref.startsWith('https://') ? (
                                <a
                                  href={ref}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="underline underline-offset-4"
                                >
                                  {ref}
                                </a>
                              ) : (
                                <code>{ref}</code>
                              )}
                            </li>
                          ))}
                        </ul>
                        {item.evidence.notesMd && (
                          <MarkdownPreview source={item.evidence.notesMd} />
                        )}
                      </section>
                    )}
                    {query.data.channel === 'human' &&
                      query.data.status === 'running' &&
                      !item.outdated &&
                      ['not_run', 'running'].includes(item.status) && (
                        <FieldGroup>
                          <Field>
                            <FieldLabel htmlFor={`observed-${item.id}`}>
                              实际观察 / 未执行原因
                            </FieldLabel>
                            <Textarea
                              id={`observed-${item.id}`}
                              value={draft.observedMd}
                              onChange={(event) =>
                                setDrafts((current) => ({
                                  ...current,
                                  [item.id]: { ...draft, observedMd: event.target.value },
                                }))
                              }
                              rows={3}
                              placeholder="实际观察、断言或未执行原因"
                              aria-label={`${item.caseTitle ?? item.caseId} 实际观察`}
                            />
                          </Field>
                          <Field>
                            <FieldLabel htmlFor={`failed-step-${item.id}`}>
                              失败步骤（标记失败时必选）
                            </FieldLabel>
                            <Select
                              value={draft.failedStepId || null}
                              onValueChange={(value) =>
                                setDrafts((current) => ({
                                  ...current,
                                  [item.id]: { ...draft, failedStepId: value ?? '' },
                                }))
                              }
                              disabled={busy}
                            >
                              <SelectTrigger id={`failed-step-${item.id}`} className="w-full">
                                <SelectValue placeholder="选择本批次的失败步骤">
                                  {draft.failedStepId
                                    ? `步骤 ${item.steps.findIndex((step) => step.stepId === draft.failedStepId) + 1}`
                                    : undefined}
                                </SelectValue>
                              </SelectTrigger>
                              <SelectContent>
                                <SelectGroup>
                                  {item.steps.map((step, index) => (
                                    <SelectItem
                                      key={step.stepId}
                                      value={step.stepId}
                                      className="max-w-full whitespace-normal break-words"
                                    >
                                      步骤 {index + 1}：{step.action}
                                    </SelectItem>
                                  ))}
                                </SelectGroup>
                              </SelectContent>
                            </Select>
                          </Field>
                          <Field>
                            <FieldLabel htmlFor={`evidence-${item.id}`}>证据引用</FieldLabel>
                            <Input
                              id={`evidence-${item.id}`}
                              value={draft.evidenceRefs}
                              onChange={(event) =>
                                setDrafts((current) => ({
                                  ...current,
                                  [item.id]: { ...draft, evidenceRefs: event.target.value },
                                }))
                              }
                              placeholder="证据引用（多个用逗号分隔，支持 https 或仓库相对路径）"
                              aria-label="证据引用"
                            />
                          </Field>
                          <div className="flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              disabled={busy}
                              onClick={() =>
                                void act(() =>
                                  resultMutation.mutateAsync({ itemId: item.id, status: 'passed' }),
                                )
                              }
                            >
                              <Send data-icon="inline-start" />
                              通过
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              disabled={busy || !draft.failedStepId.trim()}
                              onClick={() =>
                                void act(() =>
                                  resultMutation.mutateAsync({ itemId: item.id, status: 'failed' }),
                                )
                              }
                            >
                              失败
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={busy}
                              onClick={() =>
                                void act(() =>
                                  resultMutation.mutateAsync({
                                    itemId: item.id,
                                    status: 'blocked',
                                  }),
                                )
                              }
                            >
                              阻塞
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={busy}
                              onClick={() =>
                                void act(() =>
                                  resultMutation.mutateAsync({
                                    itemId: item.id,
                                    status: 'skipped',
                                  }),
                                )
                              }
                            >
                              跳过
                            </Button>
                          </div>
                        </FieldGroup>
                      )}
                  </div>
                );
              })}
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
            </div>
          )
        )}
      </SheetContent>
    </Sheet>
  );
}
