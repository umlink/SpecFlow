import { useEffect, useMemo, useRef, useState } from 'react';
import type { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Sparkles } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api/client';
import { clientErrorCodes } from '@/lib/api/error-codes';
import type { RequirementDetail } from '@/features/requirements/schemas';
import { resourceTreeQuery } from '@/features/requirements';
import {
  confirmGeneration,
  confirmTestBasis,
  startGeneration,
  type BasisConfirmationBody,
  type GenerationConfirmBody,
} from './api';
import { testGenerationQuery, testingScope } from './queries';
import type { BasisPoint, Generation, GenerationProposal, CoverageIssue } from './schemas';
import { basisSchema, caseDraftSchema } from './schemas';
import { TestProposalReview } from './test-proposal-review';

function pointsFromText(text: string, existing: BasisPoint[] | null): BasisPoint[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 200)
    .map((quote, index) => ({
      pointId: existing?.[index]?.pointId ?? `P-${String(index + 1).padStart(3, '0')}`,
      kind: existing?.[index]?.kind ?? ('acceptance' as const),
      source: existing?.[index]?.source ?? ('requirement' as const),
      quote,
      ...(existing?.[index]?.documentId ? { documentId: existing[index].documentId } : {}),
      ...(existing?.[index]?.location ? { location: existing[index].location } : {}),
    }));
}

function initialPointText(requirement: RequirementDetail, points: BasisPoint[] | null): string {
  if (points?.length) return points.map((point) => point.quote).join('\n');
  return (requirement.acceptanceCriteriaMd ?? requirement.descriptionMd ?? requirement.title)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 200)
    .join('\n');
}

function proposalLabel(proposal: GenerationProposal): string {
  return { add: '新增', update: '修改', retire: '停用', reuse: '复用' }[proposal.operation];
}

export function TestAnalysisPanel({
  tenantId,
  projectId,
  requirement,
  basis,
  onDirtyChange,
}: {
  tenantId: string;
  projectId: string;
  requirement: RequirementDetail;
  basis: z.infer<typeof basisSchema>;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [pointText, setPointText] = useState(() => initialPointText(requirement, basis.points));
  const [analysis, setAnalysis] = useState<Generation | null>(null);
  const [analysisPoints, setAnalysisPoints] = useState<BasisPoint[]>([]);
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [proposalDrafts, setProposalDrafts] = useState<
    Record<string, z.infer<typeof caseDraftSchema>>
  >({});
  const [dirtyProposals, setDirtyProposals] = useState<Record<string, boolean>>({});
  const [selectedDocuments, setSelectedDocuments] = useState<string[] | null>(null);
  const [resolutionReasons, setResolutionReasons] = useState<Record<string, string>>({});
  const hasPendingDraft = Boolean(
    analysis ||
    Object.values(dirtyProposals).some(Boolean) ||
    selectedDocuments !== null ||
    Object.values(resolutionReasons).some((value) => value.trim()) ||
    pointText !== initialPointText(requirement, basis.points),
  );
  useEffect(() => {
    onDirtyChange?.(hasPendingDraft);
    return () => onDirtyChange?.(false);
  }, [hasPendingDraft, onDirtyChange]);
  const resources = useQuery(
    resourceTreeQuery({ tenantId, projectId, requirementId: requirement.id }, 'prd'),
  );
  const documents = (resources.data?.items ?? []).filter((item) => item.nodeType === 'file');
  const basisDocumentIds = basis.sourceRevisions.sources.flatMap((source) =>
    source.kind === 'document' && source.documentId ? [source.documentId] : [],
  );
  const documentIds = selectedDocuments ?? basisDocumentIds;
  const sourcesChanged =
    [...documentIds].sort().join(',') !== [...basisDocumentIds].sort().join(',');
  const [error, setError] = useState<string | null>(null);
  const basisKey = useRef<string | null>(null);
  const generationKey = useRef<string | null>(null);
  const confirmKey = useRef<string | null>(null);
  const points = pointsFromText(pointText, basis.points).filter(
    (point) =>
      point.source === 'requirement' ||
      (point.documentId && documentIds.includes(point.documentId)),
  );
  const generationRequest = useQuery({
    ...testGenerationQuery(tenantId, projectId, requirement.id, analysis?.requestId ?? ''),
    enabled: Boolean(analysis?.requestId && analysis.status === 'processing'),
  });
  const effectiveAnalysis = useMemo(() => {
    const output = generationRequest.data?.output;
    return output && analysis?.requestId && analysis.status === 'processing'
      ? { requestId: analysis.requestId, status: 'success' as const, ...output }
      : analysis;
  }, [analysis, generationRequest.data?.output]);
  const effectiveSelected = useMemo(() => {
    return selected ?? new Set((effectiveAnalysis?.proposals ?? []).map((item) => item.proposalId));
  }, [effectiveAnalysis?.proposals, selected]);
  const effectiveDrafts = useMemo(
    () =>
      Object.fromEntries(
        (effectiveAnalysis?.proposals ?? []).flatMap((item) => {
          const draft = proposalDrafts[item.proposalId] ?? item.caseDraft;
          return draft ? [[item.proposalId, draft]] : [];
        }),
      ),
    [effectiveAnalysis?.proposals, proposalDrafts],
  );
  const coverageIssues = useMemo(() => {
    const all: CoverageIssue[] = [
      ...basis.coverageIssues,
      ...(effectiveAnalysis?.analysisComplete === false
        ? [
            {
              pointId: null,
              kind: 'unassessed_source' as const,
              reason: '本次AI未完成全部来源评估，请继续分析或人工复核。',
            },
          ]
        : []),
      ...(effectiveAnalysis?.coverage ?? [])
        .filter((item) => item.status !== 'covered')
        .map((item) => ({
          pointId: item.pointId,
          kind:
            item.status === 'uncertain'
              ? ('unconfirmed_point' as const)
              : ('uncovered_point' as const),
          reason: item.reason,
        })),
    ];
    return all.filter(
      (issue, index) =>
        all.findIndex((other) => other.pointId === issue.pointId && other.kind === issue.kind) ===
        index,
    );
  }, [basis.coverageIssues, effectiveAnalysis?.coverage, effectiveAnalysis?.analysisComplete]);
  const resolvedCoverageIssues = coverageIssues.flatMap((issue) => {
    const reason = resolutionReasons[`${issue.kind}:${issue.pointId ?? ''}`]?.trim();
    return reason ? [{ pointId: issue.pointId, kind: issue.kind, reason }] : [];
  });
  const effectivePoints =
    effectiveAnalysis && analysis?.status === 'processing' && analysisPoints.length === 0
      ? (effectiveAnalysis.basisPoints ?? points)
      : analysisPoints.length
        ? analysisPoints
        : points;
  const confirmBasisMutation = useMutation({
    mutationFn: () => {
      const body: BasisConfirmationBody = {
        points,
        testingRevision: basis.testingRevision,
        expectedBasisId: basis.id,
        sources: [
          { kind: 'requirement' },
          ...documentIds.map((id) => {
            const document = documents.find((item) => item.id === id);
            if (!document) throw new Error('选定PRD已删除或未加载，请重新选择。');
            return {
              kind: 'document' as const,
              documentId: id,
              contentRevision: document.contentRevision,
            };
          }),
        ],
        coverageIssues: basis.coverageIssues.filter(
          (issue) => !resolutionReasons[`${issue.kind}:${issue.pointId ?? ''}`]?.trim(),
        ),
        resolvedCoverageIssues,
      };
      return confirmTestBasis(
        tenantId,
        projectId,
        requirement.id,
        body,
        (basisKey.current ??= crypto.randomUUID()),
      );
    },
    onSuccess: async () => {
      setAnalysis(null);
      setAnalysisPoints([]);
      setSelected(new Set());
      setProposalDrafts({});
      setDirtyProposals({});
      setError(null);
      basisKey.current = null;
      setResolutionReasons({});
      setSelectedDocuments(null);
      await queryClient.invalidateQueries({ queryKey: testingScope(tenantId, projectId) });
    },
    onError: (cause) => {
      if (cause instanceof ApiError && cause.code !== clientErrorCodes.NETWORK_ERROR)
        basisKey.current = null;
    },
  });
  const generateMutation = useMutation({
    mutationFn: (force: boolean) =>
      startGeneration(
        tenantId,
        projectId,
        requirement.id,
        {
          sourceVersion: requirement.version,
          testingRevision: basis.testingRevision,
          expectedBasisId: basis.id,
          force,
        },
        (generationKey.current ??= crypto.randomUUID()),
      ),
    onSuccess: (result) => {
      setAnalysis(result);
      setAnalysisPoints(result.basisPoints ?? []);
      setSelected(
        result.status === 'processing'
          ? null
          : new Set((result.proposals ?? []).map((item) => item.proposalId)),
      );
      setProposalDrafts({});
      setDirtyProposals({});
      setError(null);
      generationKey.current = null;
    },
    onError: (cause) => {
      if (cause instanceof ApiError && cause.code !== clientErrorCodes.NETWORK_ERROR)
        generationKey.current = null;
    },
  });
  const confirmGenerationMutation = useMutation({
    mutationFn: () => {
      if (!effectiveAnalysis?.requestId) throw new Error('当前没有可确认的分析结果。');
      const proposals = (effectiveAnalysis.proposals ?? []).filter((item) =>
        effectiveSelected.has(item.proposalId),
      );
      const body: GenerationConfirmBody = {
        requestId: effectiveAnalysis.requestId,
        selections: proposals.map((item) => ({
          proposalId: item.proposalId,
          caseDraft: effectiveDrafts[item.proposalId] ?? null,
        })),
        expectedBasisId: basis.id,
        testingRevision: basis.testingRevision,
        resolvedCoverageIssues,
        points: effectivePoints,
      };
      return confirmGeneration(
        tenantId,
        projectId,
        requirement.id,
        body,
        (confirmKey.current ??= crypto.randomUUID()),
      );
    },
    onSuccess: async () => {
      setPointText(effectivePoints.map((point) => point.quote).join('\n'));
      setAnalysis(null);
      setAnalysisPoints([]);
      setSelected(new Set());
      setProposalDrafts({});
      setDirtyProposals({});
      setResolutionReasons({});
      setError(null);
      confirmKey.current = null;
      await queryClient.invalidateQueries({ queryKey: testingScope(tenantId, projectId) });
    },
    onError: (cause) => {
      if (cause instanceof ApiError && cause.code !== clientErrorCodes.NETWORK_ERROR)
        confirmKey.current = null;
    },
  });
  async function runMutation(action: () => Promise<unknown>): Promise<void> {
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
  return (
    <div className="flex shrink-0 flex-col gap-6">
      <Card variant="section" className="border-b-0 py-0">
        <CardHeader>
          <CardTitle className="text-base">测试依据</CardTitle>
          <CardDescription>
            每行一个可验证依据点。确认后，执行批次和 AI 增量分析都固定使用这份快照。
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <FieldGroup>
            <Field>
              <FieldLabel>测试来源</FieldLabel>
              <p className="text-sm text-muted-foreground">
                需求正文与验收标准始终纳入；勾选需要的PRD后先确认依据，再分析变更。取消资料时，其依据点不再纳入快照。
              </p>
            </Field>
            {resources.isPending ? (
              <p>正在加载PRD…</p>
            ) : resources.isError ? (
              <p role="alert">PRD读取失败，请刷新后选择。</p>
            ) : documents.length ? (
              documents.map((document) => (
                <Field key={document.id} orientation="horizontal">
                  <Checkbox
                    id={`basis-document-${document.id}`}
                    checked={documentIds.includes(document.id)}
                    disabled={!documentIds.includes(document.id) && documentIds.length >= 9}
                    onCheckedChange={(checked) => {
                      setSelectedDocuments((current) => {
                        const ids = current ?? basisDocumentIds;
                        return checked
                          ? [...ids, document.id]
                          : ids.filter((id) => id !== document.id);
                      });
                    }}
                  />
                  <FieldLabel htmlFor={`basis-document-${document.id}`}>
                    {document.name} · v{document.contentRevision}
                  </FieldLabel>
                </Field>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">
                没有PRD资料，本次仅依据需求正文与验收标准。
              </p>
            )}
            {!resources.isPending &&
              !resources.isError &&
              documentIds
                .filter((id) => !documents.some((document) => document.id === id))
                .map((id) => (
                  <Field key={id} orientation="horizontal">
                    <Checkbox
                      id={`missing-basis-document-${id}`}
                      checked
                      onCheckedChange={(checked) => {
                        if (!checked)
                          setSelectedDocuments(
                            documentIds.filter((documentId) => documentId !== id),
                          );
                      }}
                    />
                    <FieldLabel htmlFor={`missing-basis-document-${id}`}>
                      已移除PRD（{id}），请取消选择
                    </FieldLabel>
                  </Field>
                ))}
            {sourcesChanged && (
              <p className="text-sm text-muted-foreground">
                来源范围已更改，请先确认当前依据；原AI建议须重新分析。
              </p>
            )}
          </FieldGroup>
          <Textarea
            value={pointText}
            onChange={(event) => setPointText(event.target.value)}
            rows={5}
            placeholder="例如：有权限的成员可以创建需求"
            aria-label="测试依据点"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={basis.id && !basis.contentChanged ? 'secondary' : 'outline'}>
              {basis.id ? `第 ${basis.seq ?? '-'} 版` : '尚未确认'}
            </Badge>
            {basis.contentChanged && <Badge variant="secondary">需求内容已变化</Badge>}
            <span className="text-xs text-muted-foreground">{points.length}/200 个依据点</span>
            <Button
              size="sm"
              disabled={
                !points.length ||
                confirmBasisMutation.isPending ||
                resources.isPending ||
                resources.isError
              }
              onClick={() => {
                if (
                  effectiveAnalysis &&
                  !window.confirm('确认新的依据会使当前AI建议及编辑草稿失效，是否继续？')
                )
                  return;
                void runMutation(() => confirmBasisMutation.mutateAsync());
              }}
            >
              {confirmBasisMutation.isPending && <Spinner />}确认当前依据
            </Button>
          </div>
          {basis.coverageIssues.length > 0 && (
            <Alert>
              <AlertTitle>仍有覆盖问题</AlertTitle>
              <AlertDescription>
                {basis.coverageIssues.map((issue) => issue.reason).join('；')}
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>
      <Card variant="section" className="border-b-0 py-0">
        <CardHeader>
          <CardTitle className="flex items-center justify-between gap-3 text-base">
            <span>AI 增量分析</span>
            <Button
              size="sm"
              variant="secondary"
              disabled={generateMutation.isPending || sourcesChanged}
              onClick={() => {
                if (
                  effectiveAnalysis &&
                  !window.confirm('重新分析将替换当前建议及编辑草稿，是否继续？')
                )
                  return;
                void runMutation(() => generateMutation.mutateAsync(Boolean(effectiveAnalysis)));
              }}
            >
              {generateMutation.isPending ? <Spinner /> : <Sparkles data-icon="inline-start" />}{' '}
              {effectiveAnalysis ? '重新分析' : '分析当前变更'}
            </Button>
          </CardTitle>
          <CardDescription>
            只分析当前需求相对已确认依据和用例集合的变化，建议需逐项确认后才会写入正式用例。
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {!basis.id && (
            <p className="text-sm text-muted-foreground">
              当前是首次分析，AI 会先返回依据点和用例建议；确认后才建立第一版基线。
            </p>
          )}
          {effectiveAnalysis && (
            <>
              {analysisPoints.length > 0 && (
                <Alert>
                  <AlertTitle>AI 提取的依据点</AlertTitle>
                  <AlertDescription>
                    <ul className="list-disc space-y-1 pl-5">
                      {analysisPoints.map((point) => (
                        <li key={point.pointId}>
                          <span className="font-mono">{point.pointId}</span> · {point.quote}
                        </li>
                      ))}
                    </ul>
                  </AlertDescription>
                </Alert>
              )}
              {effectiveAnalysis.status === 'up_to_date' && (
                <Alert>
                  <Check />
                  <AlertTitle>当前无需更新</AlertTitle>
                  <AlertDescription>服务端判断依据和用例集合没有需要生成的变更。</AlertDescription>
                </Alert>
              )}
              {effectiveAnalysis.questions?.length ? (
                <Alert>
                  <AlertTitle>需要澄清</AlertTitle>
                  <AlertDescription>
                    <ul className="list-disc space-y-1 pl-5">
                      {effectiveAnalysis.questions.map((question) => (
                        <li key={question}>{question}</li>
                      ))}
                    </ul>
                  </AlertDescription>
                </Alert>
              ) : null}
              {(effectiveAnalysis.proposals ?? []).map((proposal) => (
                <div key={proposal.proposalId} className="flex gap-3 rounded-lg border p-3">
                  <Checkbox
                    id={`proposal-${proposal.proposalId}`}
                    aria-label={`采纳建议 ${proposal.proposalId}`}
                    checked={effectiveSelected.has(proposal.proposalId)}
                    onCheckedChange={(checked) =>
                      setSelected((current) => {
                        const next = new Set(current ?? effectiveSelected);
                        if (checked) next.add(proposal.proposalId);
                        else next.delete(proposal.proposalId);
                        return next;
                      })
                    }
                  />
                  <div className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2 font-medium">
                      <Badge variant="secondary">{proposalLabel(proposal)}</Badge>
                      {effectiveDrafts[proposal.proposalId]?.title ??
                        proposal.targetCaseId ??
                        proposal.proposalId}
                    </span>
                    <TestProposalReview
                      tenantId={tenantId}
                      projectId={projectId}
                      proposal={proposal}
                      draft={effectiveDrafts[proposal.proposalId] ?? null}
                      onDraftChange={(draft) =>
                        setProposalDrafts((current) => ({
                          ...current,
                          [proposal.proposalId]: draft,
                        }))
                      }
                      onDirtyChange={(dirty) =>
                        setDirtyProposals((current) =>
                          current[proposal.proposalId] === dirty
                            ? current
                            : { ...current, [proposal.proposalId]: dirty },
                        )
                      }
                    />
                    <span className="mt-1 block text-sm text-muted-foreground">
                      {proposal.reason}
                    </span>
                  </div>
                </div>
              ))}
              {effectiveAnalysis.status === 'success' && (
                <Button
                  disabled={
                    confirmGenerationMutation.isPending ||
                    sourcesChanged ||
                    Object.values(dirtyProposals).some(Boolean) ||
                    effectiveAnalysis.status !== 'success'
                  }
                  onClick={() => void runMutation(() => confirmGenerationMutation.mutateAsync())}
                >
                  {confirmGenerationMutation.isPending && <Spinner />}确认选中的建议（
                  {effectiveSelected.size}）
                </Button>
              )}
              {Object.values(dirtyProposals).some(Boolean) && (
                <p role="status" className="text-sm text-muted-foreground">
                  请先保留各建议的编辑草稿，再确认。
                </p>
              )}
            </>
          )}
          {coverageIssues.map((issue) => (
            <Field key={`${issue.kind}:${issue.pointId ?? ''}`}>
              <FieldLabel>
                {issue.pointId ?? '范围缺口'}：{issue.reason}
              </FieldLabel>
              <Textarea
                aria-label={`覆盖处理理由 ${issue.pointId ?? issue.kind}`}
                placeholder="若已由用例覆盖或确认不适用，请填写用例及理由；留空则继续保留缺口。"
                value={resolutionReasons[`${issue.kind}:${issue.pointId ?? ''}`] ?? ''}
                maxLength={2000}
                onChange={(event) =>
                  setResolutionReasons((current) => ({
                    ...current,
                    [`${issue.kind}:${issue.pointId ?? ''}`]: event.target.value,
                  }))
                }
              />
            </Field>
          ))}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
