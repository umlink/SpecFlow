import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Sparkles } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Spinner } from '@/components/ui/spinner';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { paths } from '@/lib/paths';
import { businessModulesQuery } from '@/features/requirements/business-modules-api';
import type { RequirementDetail } from '@/features/requirements/schemas';
import { updateLabel } from '@/features/projects/format';
import { settingsQuery } from '@/features/settings/queries';
import {
  confirmTestCaseGeneration,
  markTestCaseChangeRead,
  startImpactAnalysis,
  startTestCaseGeneration,
} from './api';
import { testCaseAiContextQuery, testCaseAiRequestQuery, testingScope } from './queries';
import type { GenerationProposal } from './schemas';
import { TestProposalReview } from './test-proposal-review';

type DialogMode = 'initial' | 'impact';

/** 首次生成前向用户交代的规则说明；最终文案由产品提供后替换此处常量。 */
const GENERATION_RULE_COPY =
  '按当前需求的业务模块逐条覆盖正常路径、边界与异常分支，每条用例包含前置条件、操作步骤与对应预期。';

function errorMessage(cause: unknown): string {
  if (cause instanceof ApiError && cause.code === serverErrorCodes.VERSION_CONFLICT)
    return '用例已被修改，请重新进行增量分析后再确认建议。';
  return cause instanceof ApiError
    ? cause.message
    : cause instanceof Error
      ? cause.message
      : '请求未完成，请稍后重试。';
}

function requestFailureMessage(code: string | null): string {
  const messages: Record<string, string> = {
    AI_OUTPUT_INVALID: '模型返回格式或来源校验未通过，请重新生成。',
    AI_TIMEOUT: '模型生成超时，请稍后重试。',
    AI_CANCELLED: '本次生成已取消。',
    AI_QUOTA_EXCEEDED: '组织 AI 额度不足，请联系管理员。',
    UPSTREAM_ERROR: '模型服务暂时不可用，请稍后重试。',
  };
  return messages[code ?? ''] ?? '请求未完成，请核对当前权限、资料和 AI 配置后重试。';
}

function proposalLabel(operation: GenerationProposal['operation']): string {
  return { add: '新增', update: '修改', retire: '停用' }[operation];
}

function sourcesLabel(
  sources: Array<{ name: string; location?: string | null }> | undefined,
): string | null {
  const labels = (sources ?? []).map((source) =>
    source.location ? `${source.name} · ${source.location}` : source.name,
  );
  return labels.length ? labels.join('；') : null;
}

const changeFieldLabels: Record<string, string> = {
  title: '需求名称',
  descriptionMd: '需求概述',
  acceptanceCriteriaMd: '验收标准',
  content: '资料内容',
};

function changeFieldsLabel(fields: string[]): string {
  return fields.map((field) => changeFieldLabels[field] ?? field).join('、');
}

export function RequirementChangeNotice({
  tenantId,
  projectId,
  requirementId,
}: {
  tenantId: string;
  projectId: string;
  requirementId: string;
}) {
  const client = useQueryClient();
  const context = useQuery(testCaseAiContextQuery(tenantId, projectId, requirementId));
  const settings = useQuery(settingsQuery(tenantId));
  const readIntent = useRef<{ revision: number; key: string } | null>(null);
  const [confirmRead, setConfirmRead] = useState(false);
  const [confirmRevision, setConfirmRevision] = useState<number | null>(null);
  const read = useMutation({
    mutationFn: (revision: number) => {
      if (readIntent.current?.revision !== revision)
        readIntent.current = { revision, key: crypto.randomUUID() };
      return markTestCaseChangeRead(
        tenantId,
        projectId,
        requirementId,
        revision,
        readIntent.current.key,
      );
    },
    onSuccess: async () => {
      readIntent.current = null;
      setConfirmRevision(null);
      await client.invalidateQueries({
        queryKey: [...testingScope(tenantId, projectId), 'ai-context', requirementId],
      });
    },
  });
  const notice = context.data?.changeNotice;
  if (!notice) return null;
  const summary = notice.changes
    .map((change) => {
      const subject =
        change.sourceName ?? (change.sourceKind === 'requirement' ? '需求正文' : '需求资料');
      const fields = changeFieldsLabel(change.changedFields);
      const detail = fields ? `（${fields}）` : '';
      return `${subject}${detail}`;
    })
    .filter((value, index, values) => values.indexOf(value) === index);
  const latestChangeTime = notice.changes.reduce<string | null>(
    (latest, change) => (!latest || change.createdAt > latest ? change.createdAt : latest),
    null,
  );
  const time = latestChangeTime
    ? updateLabel(latestChangeTime, settings.data?.timezone ?? 'Asia/Shanghai')
    : null;
  return (
    <Alert className="shrink-0">
      <AlertTitle>需求内容有更新</AlertTitle>
      <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="min-w-0 flex-1 truncate" title={summary.join('；')}>
          {summary.join('；') || '需求资料已更新'}
        </span>
        {time && <span className="whitespace-nowrap text-muted-foreground">更新于 {time}</span>}
        <a
          href={paths.requirement(tenantId, projectId, requirementId)}
          className="inline-flex items-center gap-1 whitespace-nowrap underline underline-offset-3"
        >
          查看需求 <ExternalLink className="size-3" />
        </a>
        <Button
          size="sm"
          variant="secondary"
          disabled={read.isPending}
          onClick={() => {
            setConfirmRevision(notice.revision);
            setConfirmRead(true);
          }}
        >
          {read.isPending && <Spinner data-icon="inline-start" />}
          不再提示
        </Button>
      </AlertDescription>
      <Dialog open={confirmRead} onOpenChange={setConfirmRead}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>不再提示当前变更？</DialogTitle>
            <DialogDescription>
              仅隐藏你已看过的当前变更；后续需求内容更新仍会提示。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setConfirmRead(false)}>
              取消
            </Button>
            <Button
              type="button"
              disabled={read.isPending}
              onClick={() => {
                if (confirmRevision === null) return;
                setConfirmRead(false);
                read.mutate(confirmRevision);
              }}
            >
              确认不再提示
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Alert>
  );
}

export function TestCaseAiDialog({
  tenantId,
  projectId,
  requirement,
}: {
  tenantId: string;
  projectId: string;
  requirement: RequirementDetail;
}) {
  const context = useQuery(testCaseAiContextQuery(tenantId, projectId, requirement.id));
  const modules = useQuery(businessModulesQuery(tenantId, projectId, requirement.id));
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [mode, setMode] = useState<DialogMode>('initial');
  const [requestId, setRequestId] = useState<string | null>(null);
  const [phase, setPhase] = useState<'initial' | 'impact_analysis' | 'incremental' | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [drafts, setDrafts] = useState<
    Record<string, NonNullable<GenerationProposal['caseDraft']>>
  >({});
  const [dirty, setDirty] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const initialKey = useRef<string | null>(null);
  const impactKey = useRef<string | null>(null);
  const incrementKey = useRef<string | null>(null);
  const incrementSource = useRef<string | null>(null);
  const confirmKey = useRef<string | null>(null);
  const request = useQuery({
    ...testCaseAiRequestQuery(tenantId, projectId, requirement.id, requestId ?? ''),
    enabled: Boolean(requestId),
  });
  const startInitial = useMutation({
    onMutate: () => {
      setPhase('initial');
      setRequestId(null);
    },
    mutationFn: () =>
      startTestCaseGeneration(
        tenantId,
        projectId,
        requirement.id,
        { mode: 'initial' },
        (initialKey.current ??= crypto.randomUUID()),
      ),
    onSuccess: (result) => {
      initialKey.current = null;
      setRequestId(result.requestId);
      setPhase('initial');
      setError(null);
    },
    onError: (cause) => {
      if (cause instanceof ApiError && cause.aiRequestId) {
        setRequestId(cause.aiRequestId);
        setError(null);
      } else setError(errorMessage(cause));
      if (cause instanceof ApiError && cause.status !== null) initialKey.current = null;
    },
  });
  const startImpact = useMutation({
    onMutate: () => {
      setPhase('impact_analysis');
      setRequestId(null);
    },
    mutationFn: () =>
      startImpactAnalysis(
        tenantId,
        projectId,
        requirement.id,
        (impactKey.current ??= crypto.randomUUID()),
      ),
    onSuccess: (result) => {
      impactKey.current = null;
      setRequestId(result.requestId);
      setPhase('impact_analysis');
      setError(null);
    },
    onError: (cause) => {
      if (cause instanceof ApiError && cause.aiRequestId) {
        setRequestId(cause.aiRequestId);
        setError(null);
      } else setError(errorMessage(cause));
      if (cause instanceof ApiError && cause.status !== null) impactKey.current = null;
    },
  });
  const startIncrement = useMutation({
    onMutate: () => {
      incrementSource.current ??= requestId;
      setPhase('incremental');
      setRequestId(null);
    },
    mutationFn: () => {
      const analysisId = incrementSource.current ?? requestId;
      if (!analysisId) throw new Error('请先完成影响分析。');
      incrementSource.current = analysisId;
      return startTestCaseGeneration(
        tenantId,
        projectId,
        requirement.id,
        { mode: 'incremental', analysisRequestId: analysisId },
        (incrementKey.current ??= crypto.randomUUID()),
      );
    },
    onSuccess: (result) => {
      incrementKey.current = null;
      setRequestId(result.requestId);
      setPhase('incremental');
      setSelected(new Set());
      setDrafts({});
      setDirty({});
      setError(null);
    },
    onError: (cause) => {
      if (cause instanceof ApiError && cause.aiRequestId) {
        setRequestId(cause.aiRequestId);
        setError(null);
      } else setError(errorMessage(cause));
      if (cause instanceof ApiError && cause.status !== null) incrementKey.current = null;
    },
  });
  const confirm = useMutation({
    mutationFn: async () => {
      if (!requestId) throw new Error('没有可确认的建议。');
      const proposals = output?.proposals ?? [];
      const selections = proposals
        .filter((proposal) => selected.has(proposal.proposalId))
        .map((proposal) => ({
          proposalId: proposal.proposalId,
          ...(drafts[proposal.proposalId] ? { caseDraft: drafts[proposal.proposalId] } : {}),
        }));
      if (!selections.length) throw new Error('请至少勾选一条建议。');
      return confirmTestCaseGeneration(
        tenantId,
        projectId,
        requirement.id,
        requestId,
        { selections },
        (confirmKey.current ??= crypto.randomUUID()),
      );
    },
    onSuccess: async () => {
      confirmKey.current = null;
      await client.invalidateQueries({ queryKey: testingScope(tenantId, projectId) });
      close(true);
    },
    onError: (cause) => {
      if (cause instanceof ApiError && cause.status !== null) confirmKey.current = null;
      setError(errorMessage(cause));
    },
  });
  const output = request.data?.output;
  const analysis = request.data?.analysis;
  const activePhase = request.data?.phase ?? phase;
  const requestFailed =
    (request.data?.status === 'failed' || request.data?.status === 'invalid') &&
    !startInitial.isPending &&
    !startImpact.isPending &&
    !startIncrement.isPending;
  const displayedError = requestFailed
    ? requestFailureMessage(request.data?.errorCode ?? null)
    : (error ?? (request.isError ? errorMessage(request.error) : null));
  const isProcessing =
    request.data?.status === 'processing' ||
    startInitial.isPending ||
    startImpact.isPending ||
    startIncrement.isPending;
  const hasDirtyDraft = Object.values(dirty).some(Boolean);
  // 首次生成：小弹窗确认后等待请求成功，再打开结果弹窗，避免先弹出 85vh 空弹窗。
  const initialProcessing = startInitial.isPending || request.data?.status === 'processing';
  const initialReady = mode === 'initial' && request.data?.status === 'success';
  const showResult = open || (confirmOpen && initialReady);
  const proposals = output?.proposals ?? [];
  const grouped = (() => {
    const names = new Map((modules.data?.items ?? []).map((item) => [item.id, item.name]));
    return proposals.reduce<Map<string, GenerationProposal[]>>((groups, proposal) => {
      const name =
        (proposal.businessModuleId ? names.get(proposal.businessModuleId) : null) ??
        '未分类业务模块';
      groups.set(name, [...(groups.get(name) ?? []), proposal]);
      return groups;
    }, new Map());
  })();
  const title = mode === 'initial' ? 'AI 生成测试用例' : 'AI 增量分析';
  function close(force = false): void {
    if (!force && hasDirtyDraft) {
      setConfirmClose(true);
      return;
    }
    setOpen(false);
    setConfirmOpen(false);
    setRequestId(null);
    setPhase(null);
    setSelected(new Set());
    setDrafts({});
    setDirty({});
    setError(null);
    incrementSource.current = null;
  }
  function openDialog(): void {
    const nextMode = context.data?.hasCases ? 'impact' : 'initial';
    setMode(nextMode);
    // 首次生成先走小弹窗确认；增量分析保持直接进入结果弹窗。
    if (nextMode === 'impact') setOpen(true);
    else setConfirmOpen(true);
  }
  if (context.isPending) return null;
  const initial = !context.data?.hasCases;
  const available = initial
    ? context.data?.capabilities.initial
    : context.data?.capabilities.impactAnalysis;
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        disabled={!available}
        title={!available ? '当前 AI 能力不可用' : undefined}
        onClick={openDialog}
      >
        <Sparkles data-icon="inline-start" />
        {initial ? 'AI 生成测试用例' : 'AI 增量分析'}
      </Button>
      <UnsavedNavigation
        dirty={showResult && hasDirtyDraft}
        description="测试用例 AI 建议还有未保存修改，离开会丢失本次编辑。"
      />
      <Dialog
        open={confirmOpen && !showResult}
        onOpenChange={(next) => (next ? setConfirmOpen(true) : close(true))}
      >
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>AI 生成测试用例</DialogTitle>
            <DialogDescription>
              {context.data?.hasBusinessModules
                ? '确认生成规则后才开始分析，结果需要你再次勾选确认。'
                : '生成前会先校验当前需求是否已有业务模块。'}
            </DialogDescription>
          </DialogHeader>
          {context.data?.hasBusinessModules ? (
            <div className="flex flex-col gap-3">
              <p className="text-muted-foreground">生成规则：{GENERATION_RULE_COPY}</p>
              <div className="flex flex-wrap gap-2">
                {(modules.data?.items ?? []).map((item) => (
                  <Badge key={item.id} variant="secondary">
                    {item.name}
                  </Badge>
                ))}
              </div>
              {displayedError && (
                <p role="alert" className="text-destructive">
                  {displayedError}
                </p>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <Alert variant="destructive">
                <AlertTitle>请先维护业务模块</AlertTitle>
                <AlertDescription>
                  当前需求还没有业务模块，请联系产品生成业务模块后再使用 AI 生成。
                </AlertDescription>
              </Alert>
              <p className="text-muted-foreground">
                业务模块是生成用例的分组依据，缺少时不会发起分析。
              </p>
            </div>
          )}
          <DialogFooter>
            {context.data?.hasBusinessModules ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={startInitial.isPending || initialProcessing}
                  onClick={() => close(true)}
                >
                  取消
                </Button>
                <Button
                  type="button"
                  disabled={startInitial.isPending || initialProcessing}
                  onClick={() => {
                    if (requestFailed) {
                      initialKey.current = null;
                      setError(null);
                    }
                    startInitial.mutate();
                  }}
                >
                  {startInitial.isPending || initialProcessing ? (
                    <>
                      <Spinner data-icon="inline-start" />
                      分析中…
                    </>
                  ) : requestFailed ? (
                    '重新生成'
                  ) : (
                    '开始生成'
                  )}
                </Button>
              </>
            ) : (
              <Button type="button" onClick={() => close(true)}>
                我知道了
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={showResult} onOpenChange={(next) => (next ? setOpen(true) : close())}>
        <DialogContent
          scrollable={false}
          className="flex h-[85dvh] max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl"
        >
          <DialogHeader className="shrink-0 border-b p-4 pr-14">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              {mode === 'initial'
                ? 'AI 会按当前业务模块和需求资料生成临时用例，勾选确认后才会创建。'
                : '先分析需求变化和现有用例，再由你确认生成调整建议。'}
            </DialogDescription>
          </DialogHeader>
          <ScrollArea
            className="min-h-0 flex-1"
            scrollbarVisibility="scroll"
            contentClassName="p-4"
          >
            <div className="flex flex-col gap-4">
              {isProcessing && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Spinner /> 正在读取资料并生成结果…
                </div>
              )}
              {request.data?.sourceWarnings?.map((warning) => (
                <Alert key={warning}>
                  <AlertTitle>资料参考受限</AlertTitle>
                  <AlertDescription>{warning}</AlertDescription>
                </Alert>
              ))}
              {activePhase === 'impact_analysis' && analysis && (
                <section className="flex flex-col gap-3">
                  <h3 className="font-medium">影响分析结果</h3>
                  <p className="whitespace-pre-wrap text-sm">{analysis.summary}</p>
                  {sourcesLabel(analysis.changedSources) && (
                    <p className="text-sm text-muted-foreground">
                      相关来源：{sourcesLabel(analysis.changedSources)}
                    </p>
                  )}
                  {analysis.moduleImpacts.map((impact) => (
                    <div key={impact.businessModuleId} className="rounded-lg border p-3 text-sm">
                      <p className="font-medium">
                        {modules.data?.items.find((item) => item.id === impact.businessModuleId)
                          ?.name ?? '未分类业务模块'}
                      </p>
                      <p className="mt-1">{impact.reason}</p>
                      {sourcesLabel(impact.sourceRefs) && (
                        <p className="mt-1 text-muted-foreground">
                          来源：{sourcesLabel(impact.sourceRefs)}
                        </p>
                      )}
                    </div>
                  ))}
                  {analysis.caseIssues.map((issue, index) => (
                    <p
                      key={`${issue.targetCaseId}:${index}`}
                      className="text-sm text-muted-foreground"
                    >
                      {issue.suggestedOperation === 'retire' ? '建议停用' : '建议修改'}：
                      {issue.reason}
                      {sourcesLabel(issue.sourceRefs)
                        ? `（来源：${sourcesLabel(issue.sourceRefs)}）`
                        : ''}
                    </p>
                  ))}
                  {analysis.questions.length > 0 && (
                    <Alert>
                      <AlertTitle>需要澄清</AlertTitle>
                      <AlertDescription>{analysis.questions.join('；')}</AlertDescription>
                    </Alert>
                  )}
                </section>
              )}
              {output && (
                <section className="flex flex-col gap-4">
                  {Array.from(grouped.entries()).map(([moduleName, entries]) => (
                    <div key={moduleName} className="flex flex-col gap-2">
                      <h3 className="font-medium">{moduleName}</h3>
                      {entries.map((proposal) => (
                        <div key={proposal.proposalId} className="rounded-lg border p-3">
                          <div className="flex items-start gap-3">
                            <Checkbox
                              id={`ai-proposal-${proposal.proposalId}`}
                              aria-label={`选择建议 ${proposal.caseDraft?.title ?? proposal.proposalId}`}
                              checked={selected.has(proposal.proposalId)}
                              onCheckedChange={(checked) =>
                                setSelected((current) => {
                                  const next = new Set(current);
                                  if (checked) next.add(proposal.proposalId);
                                  else next.delete(proposal.proposalId);
                                  return next;
                                })
                              }
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge variant="secondary">
                                  {proposalLabel(proposal.operation)}
                                </Badge>
                                <span className="font-medium">
                                  {proposal.caseDraft?.title ??
                                    proposal.targetCaseTitle ??
                                    proposal.beforeCase?.title ??
                                    '待停用用例'}
                                </span>
                              </div>
                              <p className="mt-1 text-sm text-muted-foreground">
                                {proposal.reason}
                              </p>
                              {sourcesLabel(proposal.sourceRefs) && (
                                <p className="mt-1 text-xs text-muted-foreground">
                                  来源：{sourcesLabel(proposal.sourceRefs)}
                                </p>
                              )}
                              <TestProposalReview
                                tenantId={tenantId}
                                projectId={projectId}
                                requirementId={requirement.id}
                                proposal={proposal}
                                draft={drafts[proposal.proposalId] ?? proposal.caseDraft ?? null}
                                onDraftChange={(draft) => {
                                  setDrafts((current) => ({
                                    ...current,
                                    [proposal.proposalId]: draft,
                                  }));
                                }}
                                onDirtyChange={(value) =>
                                  setDirty((current) => ({
                                    ...current,
                                    [proposal.proposalId]: value,
                                  }))
                                }
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ))}
                  {!proposals.length && (
                    <p className="text-sm text-muted-foreground">本次没有可执行的建议。</p>
                  )}
                </section>
              )}
              {displayedError && (
                <p role="alert" className="text-sm text-destructive">
                  {displayedError}
                </p>
              )}
            </div>
          </ScrollArea>
          <DialogFooter className="mx-0 mb-0 shrink-0">
            <Button
              type="button"
              variant="secondary"
              disabled={isProcessing || confirm.isPending}
              onClick={() => close()}
            >
              取消
            </Button>
            {mode === 'initial' && !requestId && (
              <Button
                disabled={!context.data?.hasBusinessModules || isProcessing}
                onClick={() => startInitial.mutate()}
              >
                {startInitial.error instanceof ApiError && startInitial.error.status === null
                  ? '回查原请求'
                  : '开始生成'}
              </Button>
            )}
            {mode === 'impact' && !requestId && (
              <Button disabled={isProcessing} onClick={() => startImpact.mutate()}>
                {startImpact.error instanceof ApiError && startImpact.error.status === null
                  ? '回查原请求'
                  : '开始分析'}
              </Button>
            )}
            {requestId && request.isError && (
              <Button disabled={request.isFetching} onClick={() => void request.refetch()}>
                回查原请求
              </Button>
            )}
            {requestFailed && (
              <Button
                disabled={isProcessing}
                onClick={() => {
                  setError(null);
                  if (activePhase === 'incremental') {
                    incrementKey.current = null;
                    startIncrement.mutate();
                  } else if (activePhase === 'impact_analysis') {
                    impactKey.current = null;
                    startImpact.mutate();
                  } else {
                    initialKey.current = null;
                    startInitial.mutate();
                  }
                }}
              >
                {activePhase === 'impact_analysis'
                  ? '重新分析'
                  : activePhase === 'incremental'
                    ? '重新生成建议'
                    : '重新生成'}
              </Button>
            )}
            {mode === 'impact' && activePhase === 'impact_analysis' && analysis && (
              <Button
                disabled={isProcessing || !context.data?.capabilities.incremental}
                onClick={() => startIncrement.mutate()}
              >
                {startIncrement.error instanceof ApiError && startIncrement.error.status === null
                  ? '回查原请求'
                  : '确认并生成建议'}
              </Button>
            )}
            {output && (
              <Button
                disabled={!selected.size || isProcessing || confirm.isPending || hasDirtyDraft}
                onClick={() => confirm.mutate()}
              >
                {confirm.isPending && <Spinner data-icon="inline-start" />}确认选中的建议（
                {selected.size}）
              </Button>
            )}
          </DialogFooter>
          <Dialog open={confirmClose} onOpenChange={setConfirmClose}>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>放弃建议编辑？</DialogTitle>
                <DialogDescription>未保存的建议修改会丢失。</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button type="button" variant="secondary" onClick={() => setConfirmClose(false)}>
                  继续编辑
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => {
                    setConfirmClose(false);
                    close(true);
                  }}
                >
                  放弃并关闭
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </DialogContent>
      </Dialog>
    </>
  );
}
