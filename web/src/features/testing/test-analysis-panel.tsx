import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Sparkles } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api/client';
import { clientErrorCodes } from '@/lib/api/error-codes';
import type { RequirementDetail } from '@/features/requirements/schemas';
import {
  confirmGeneration,
  confirmTestBasis,
  startGeneration,
  type BasisConfirmationBody,
  type GenerationConfirmBody,
} from './api';
import { testGenerationQuery, testingScope } from './queries';
import type { BasisPoint, Generation, GenerationProposal } from './schemas';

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
}: {
  tenantId: string;
  projectId: string;
  requirement: RequirementDetail;
  basis: {
    id: string | null;
    seq: number | null;
    contentChanged: boolean;
    points: BasisPoint[] | null;
    coverageIssues: { pointId: string | null; kind: string; reason: string }[];
    sourceRevisions: {
      testingSourceRevision: number;
      sources: {
        kind: 'requirement' | 'document';
        documentId?: string | null;
        contentRevision?: number | null;
      }[];
    };
  };
}) {
  const queryClient = useQueryClient();
  const [pointText, setPointText] = useState(() => initialPointText(requirement, basis.points));
  const [analysis, setAnalysis] = useState<Generation | null>(null);
  const [analysisPoints, setAnalysisPoints] = useState<BasisPoint[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [proposalTitles, setProposalTitles] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const basisKey = useRef<string | null>(null);
  const generationKey = useRef<string | null>(null);
  const confirmKey = useRef<string | null>(null);
  const points = useMemo(() => pointsFromText(pointText, basis.points), [basis.points, pointText]);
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
    if (selected.size || !effectiveAnalysis || analysis?.status !== 'processing') return selected;
    return new Set((effectiveAnalysis.proposals ?? []).map((item) => item.proposalId));
  }, [analysis?.status, effectiveAnalysis, selected]);
  const effectiveTitles = useMemo(() => {
    if (
      Object.keys(proposalTitles).length ||
      !effectiveAnalysis ||
      analysis?.status !== 'processing'
    )
      return proposalTitles;
    return Object.fromEntries(
      (effectiveAnalysis.proposals ?? [])
        .filter((item) => item.caseDraft)
        .map((item) => [item.proposalId, item.caseDraft?.title ?? '']),
    );
  }, [analysis?.status, effectiveAnalysis, proposalTitles]);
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
        sources: basis.sourceRevisions.sources.length
          ? basis.sourceRevisions.sources
          : [{ kind: 'requirement' }],
        coverageIssues: [],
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
      setError(null);
      basisKey.current = null;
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
          testingRevision: basis.sourceRevisions.testingSourceRevision,
          expectedBasisId: basis.id,
          force,
        },
        (generationKey.current ??= crypto.randomUUID()),
      ),
    onSuccess: (result) => {
      setAnalysis(result);
      setAnalysisPoints(result.basisPoints ?? []);
      setSelected(new Set((result.proposals ?? []).map((item) => item.proposalId)));
      setProposalTitles(
        Object.fromEntries(
          (result.proposals ?? [])
            .filter((item) => item.caseDraft)
            .map((item) => [item.proposalId, item.caseDraft?.title ?? '']),
        ),
      );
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
          caseDraft: item.caseDraft
            ? { ...item.caseDraft, title: effectiveTitles[item.proposalId] ?? item.caseDraft.title }
            : null,
        })),
        expectedBasisId: basis.id,
        testingRevision: basis.sourceRevisions.testingSourceRevision,
        resolvedCoverageIssues: [],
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
      setAnalysis(null);
      setAnalysisPoints([]);
      setSelected(new Set());
      setProposalTitles({});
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
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">测试依据</CardTitle>
          <CardDescription>
            每行一个可验证依据点。确认后，执行批次和 AI 增量分析都固定使用这份快照。
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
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
            {basis.contentChanged && <Badge variant="outline">需求内容已变化</Badge>}
            <span className="text-xs text-muted-foreground">{points.length}/200 个依据点</span>
            <Button
              size="sm"
              disabled={!points.length || confirmBasisMutation.isPending}
              onClick={() => void runMutation(() => confirmBasisMutation.mutateAsync())}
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
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between gap-3 text-base">
            <span>AI 增量分析</span>
            <Button
              size="sm"
              variant="outline"
              disabled={generateMutation.isPending}
              onClick={() =>
                void runMutation(() => generateMutation.mutateAsync(Boolean(effectiveAnalysis)))
              }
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
                    checked={effectiveSelected.has(proposal.proposalId)}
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
                    <span className="flex flex-wrap items-center gap-2 font-medium">
                      <Badge variant="outline">{proposalLabel(proposal)}</Badge>
                      {proposal.caseDraft ? (
                        <Input
                          value={effectiveTitles[proposal.proposalId] ?? proposal.caseDraft.title}
                          onChange={(event) =>
                            setProposalTitles((current) => ({
                              ...current,
                              [proposal.proposalId]: event.target.value,
                            }))
                          }
                          aria-label={`${proposal.proposalId} 建议标题`}
                          className="h-8 max-w-xl"
                        />
                      ) : (
                        (proposal.targetCaseId ?? proposal.proposalId)
                      )}
                    </span>
                    <span className="mt-1 block text-sm text-muted-foreground">
                      {proposal.reason}
                    </span>
                  </div>
                </div>
              ))}
              {(effectiveAnalysis.proposals?.length ?? 0) > 0 && (
                <Button
                  disabled={!effectiveSelected.size || confirmGenerationMutation.isPending}
                  onClick={() => void runMutation(() => confirmGenerationMutation.mutateAsync())}
                >
                  {confirmGenerationMutation.isPending && <Spinner />}确认选中的建议（
                  {effectiveSelected.size}）
                </Button>
              )}
            </>
          )}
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
