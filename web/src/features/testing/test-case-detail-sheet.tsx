import { MarkdownEditor } from '@/components/business/markdown-editor';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageCircleWarning, Pencil, Plus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { ApiError } from '@/lib/api/client';
import { clientErrorCodes } from '@/lib/api/error-codes';
import { createClarification, resolveClarification, retireTestCase } from './api';
import { testCaseClarificationsQuery, testCaseQuery, testingScope } from './queries';
import type { TestCase } from './schemas';
import { TestResultBadges } from './test-result-badges';
import { CopyForAiButton } from '@/components/business/copy-for-ai-button';

export function TestCaseDetailSheet({
  tenantId,
  projectId,
  caseId,
  onClose,
  onEdit,
}: {
  tenantId: string;
  projectId: string;
  caseId: string | null;
  onClose: () => void;
  onEdit?: (testCase: TestCase) => void;
}) {
  const queryClient = useQueryClient();
  const [question, setQuestion] = useState('');
  const [resolutionDrafts, setResolutionDrafts] = useState<Record<string, string>>({});
  const clarificationKey = useRef<string | null>(null);
  const lifecycleKey = useRef<string | null>(null);
  const resolveKeys = useRef<Record<string, string>>({});
  const query = useQuery({
    ...testCaseQuery(tenantId, projectId, caseId ?? ''),
    enabled: Boolean(caseId),
  });
  const clarifications = useQuery({
    ...testCaseClarificationsQuery(tenantId, projectId, caseId ?? ''),
    enabled: Boolean(caseId),
  });
  const markMutation = useMutation({
    mutationFn: () => {
      if (!caseId || !query.data) throw new Error('用例尚未加载。');
      return createClarification(
        tenantId,
        projectId,
        caseId,
        { caseVersion: query.data.version, issueType: 'other', questionMd: question.trim() },
        (clarificationKey.current ??= crypto.randomUUID()),
      );
    },
    onSuccess: async () => {
      setQuestion('');
      await queryClient.invalidateQueries({
        queryKey: [...testingScope(tenantId, projectId), 'clarifications', caseId],
      });
      clarificationKey.current = null;
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code !== clientErrorCodes.NETWORK_ERROR)
        clarificationKey.current = null;
    },
  });
  const lifecycleMutation = useMutation({
    mutationFn: (action: 'retire' | 'restore') => {
      if (!caseId || !query.data) throw new Error('用例尚未加载。');
      return retireTestCase(
        tenantId,
        projectId,
        caseId,
        { version: query.data.version, testingRevision: query.data.testingRevision },
        action,
        (lifecycleKey.current ??= crypto.randomUUID()),
      );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: testingScope(tenantId, projectId) });
      await query.refetch();
      lifecycleKey.current = null;
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code !== clientErrorCodes.NETWORK_ERROR)
        lifecycleKey.current = null;
    },
  });
  const resolveMutation = useMutation({
    mutationFn: (issueId: string) => {
      if (!caseId || !query.data) throw new Error('用例尚未加载。');
      const issue = clarifications.data?.items.find((item) => item.id === issueId);
      if (!issue) throw new Error('标注尚未加载。');
      const reason = resolutionDrafts[issueId]?.trim();
      if (!reason) throw new Error('请填写处理理由。');
      return resolveClarification(
        tenantId,
        projectId,
        caseId,
        issueId,
        {
          caseVersion: query.data.version,
          issueVersion: issue.version,
          clarityRevision: query.data.clarityRevision,
          resolution: 'no_change_needed',
          resolutionReasonMd: reason,
          requireRetest: true,
        },
        (resolveKeys.current[issueId] ??= crypto.randomUUID()),
      );
    },
    onSuccess: async (_result, issueId) => {
      setResolutionDrafts((current) => {
        const next = { ...current };
        delete next[issueId];
        return next;
      });
      delete resolveKeys.current[issueId];
      await queryClient.invalidateQueries({
        queryKey: [...testingScope(tenantId, projectId), 'clarifications', caseId],
      });
      await query.refetch();
    },
    onError: (cause, issueId) => {
      if (cause instanceof ApiError && cause.code !== clientErrorCodes.NETWORK_ERROR)
        delete resolveKeys.current[issueId];
    },
  });
  return (
    <Sheet
      open={Boolean(caseId)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>{query.data?.title ?? '测试用例详情'}</SheetTitle>
          <SheetDescription>
            {query.data?.code ?? '查看依据、步骤、预期和执行状态'}
          </SheetDescription>
        </SheetHeader>
        {query.isPending ? (
          <Skeleton className="mt-6 h-64" />
        ) : query.isError ? (
          <p className="mt-6 text-sm text-destructive">用例详情加载失败，请重试。</p>
        ) : (
          query.data && (
            <div className="mt-6 flex flex-col gap-5">
              <div className="flex flex-wrap gap-2">
                <CopyForAiButton
                  reference={{
                    tenantId,
                    projectId,
                    type: 'test_case',
                    id: query.data.id,
                  }}
                />
                <Badge>{query.data.priority}</Badge>
                <Badge variant="secondary">{query.data.method}</Badge>
                <Badge variant={query.data.state === 'active' ? 'secondary' : 'outline'}>
                  {query.data.state === 'active' ? '有效' : '已停用'}
                </Badge>
                {onEdit && (
                  <Button size="sm" variant="secondary" onClick={() => onEdit(query.data)}>
                    <Pencil data-icon="inline-start" />
                    编辑
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={lifecycleMutation.isPending}
                  onClick={() =>
                    void lifecycleMutation.mutateAsync(
                      query.data.state === 'active' ? 'retire' : 'restore',
                    )
                  }
                >
                  {query.data.state === 'active' ? '停用' : '恢复'}
                </Button>
              </div>
              {(['objectiveMd', 'preconditionMd', 'testDataMd', 'applicabilityMd'] as const).map(
                (key) =>
                  query.data[key] && (
                    <section key={key}>
                      <h3 className="mb-2 font-medium">
                        {
                          {
                            objectiveMd: '测试目的',
                            preconditionMd: '前置条件',
                            testDataMd: '测试数据',
                            applicabilityMd: '适用说明',
                          }[key]
                        }
                      </h3>
                      <MarkdownPreview source={query.data[key]} />
                    </section>
                  ),
              )}
              <Separator />
              <TestResultBadges testCase={query.data} />
              <section>
                <h3 className="mb-3 font-medium">步骤与预期</h3>
                <ol className="flex flex-col gap-3">
                  {query.data.steps.map((step, index) => (
                    <li key={step.stepId} className="rounded-lg border p-3">
                      <div className="text-xs text-muted-foreground">步骤 {index + 1}</div>
                      <MarkdownPreview source={step.action} />
                      <p className="mt-2 text-sm text-muted-foreground">预期</p>
                      <MarkdownPreview source={step.expected} />
                    </li>
                  ))}
                </ol>
              </section>
              <section>
                <h3 className="mb-3 font-medium">需求依据</h3>
                <div className="flex flex-wrap gap-2">
                  {query.data.sourceRefs.length ? (
                    query.data.sourceRefs.map((ref) => (
                      <Badge variant="secondary" key={`${ref.kind}:${ref.id}`}>
                        {ref.kind === 'basis_point' ? '依据点' : 'PRD'} · {ref.id}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-sm text-muted-foreground">尚未关联结构化依据。</span>
                  )}
                </div>
              </section>
              <section className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-medium">不明确标注</h3>
                  <Badge variant="secondary">{clarifications.data?.total ?? 0}</Badge>
                </div>
                <div className="flex min-w-0 flex-col gap-2">
                  <MarkdownEditor
                    value={question}
                    onChange={(next) => setQuestion(next)}
                    height={160}
                    placeholder="记录无法判定的步骤、环境或预期"
                    ariaLabel="不明确问题"
                    disabled={markMutation.isPending}
                  />
                  <Button
                    className="self-end"
                    size="icon"
                    aria-label="添加不明确标注"
                    disabled={!question.trim() || markMutation.isPending}
                    onClick={() => void markMutation.mutate()}
                  >
                    {markMutation.isPending ? <Spinner /> : <Plus />}
                  </Button>
                </div>
                {clarifications.isPending ? (
                  <Skeleton className="h-16" />
                ) : (
                  clarifications.data?.items.map((item) => (
                    <div key={item.id} className="rounded-lg border p-3">
                      <div className="flex items-center gap-2">
                        <MessageCircleWarning className="size-4 text-amber-600" />
                        <Badge variant={item.state === 'open' ? 'outline' : 'secondary'}>
                          {item.state === 'open' ? '待澄清' : '已解决'}
                        </Badge>
                        <span className="text-xs text-muted-foreground">
                          {item.sourceChannel === 'ai' ? 'AI' : '人工'}
                        </span>
                      </div>
                      <MarkdownPreview source={item.questionMd} />
                      {item.resolutionReasonMd && (
                        <section>
                          <p className="text-xs text-muted-foreground">处理</p>
                          <MarkdownPreview source={item.resolutionReasonMd} />
                        </section>
                      )}
                      {item.state === 'open' && (
                        <div className="mt-3 flex min-w-0 flex-col gap-2">
                          <MarkdownEditor
                            value={resolutionDrafts[item.id] ?? ''}
                            onChange={(next) =>
                              setResolutionDrafts((current) => ({ ...current, [item.id]: next }))
                            }
                            height={160}
                            disabled={resolveMutation.isPending}
                            placeholder="填写人工处理理由"
                            ariaLabel={`${item.id} 处理理由`}
                          />
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={
                              resolveMutation.isPending || !resolutionDrafts[item.id]?.trim()
                            }
                            onClick={() => void resolveMutation.mutate(item.id)}
                          >
                            标记已解决
                          </Button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </section>
            </div>
          )
        )}
      </SheetContent>
    </Sheet>
  );
}
