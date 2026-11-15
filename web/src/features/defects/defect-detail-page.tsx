import { useProjectAccess } from '@/features/projects/use-project-access';
import { canEditDefect } from './permissions';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import type { RichDocument } from '@/lib/rich-text';
import { WorkItemAttachmentMedia } from '@/features/work-items/attachment-media';
import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { ArrowLeft, ExternalLink, Save } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusBadge } from '@/components/business/status-badge';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { CopyForAiButton } from '@/components/business/copy-for-ai-button';
import { ApiError } from '@/lib/api/client';
import { paths } from '@/lib/paths';
import { DocumentCommentsCard } from '@/features/work-items/comments-card';
import { defectHistoryQuery, defectDetailQuery, invalidateDefectScope } from './queries';
import { transitionDefect } from './api';
import type { DefectResolution, DefectStatus } from './schemas';
import { defectSceneLabels } from './schemas';

const statusLabels: Record<DefectStatus, string> = {
  reported: '待处理',
  in_progress: '处理中',
  waiting_design: '待需求设计',
  ready_for_retest: '已修复',
  closed: '已关闭',
  reopened: '已重开',
};
const resolutionLabels: Record<DefectResolution, string> = {
  fixed: '已修复',
  not_a_bug: '不是问题',
  duplicate: '重复缺陷',
  cannot_reproduce: '无法复现',
  wont_fix: '拒绝修复',
  design_change_required: '需求/设计调整',
};
const transitions: Record<DefectStatus, DefectStatus[]> = {
  reported: ['in_progress', 'closed'],
  in_progress: ['waiting_design', 'ready_for_retest', 'closed'],
  waiting_design: ['in_progress', 'closed'],
  ready_for_retest: ['closed', 'reopened'],
  closed: ['reopened'],
  reopened: ['in_progress', 'waiting_design', 'ready_for_retest', 'closed'],
};
function DetailSkeleton() {
  return (
    <div role="status" className="flex flex-col gap-5">
      <Skeleton className="h-10 w-2/3" />
      <Skeleton className="h-48 rounded-xl" />
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}

function MarkdownSection({
  title,
  source,
  document,
}: {
  title: string;
  source: string | null;
  document?: RichDocument;
}) {
  return (
    <section>
      <h2 className="text-sm font-medium">{title}</h2>
      <div className="mt-2 text-muted-foreground">
        {source?.trim() ? <MarkdownPreview document={document} source={source} /> : <p>未填写</p>}
      </div>
    </section>
  );
}
export function DefectDetailPage() {
  const { tenantId = '', projectId = '', defectId = '' } = useParams();
  const queryClient = useQueryClient();
  const access = useProjectAccess(tenantId, projectId);
  const detail = useQuery(defectDetailQuery(tenantId, projectId, defectId));
  const history = useQuery(defectHistoryQuery(tenantId, projectId, defectId));
  const [to, setTo] = useState<DefectStatus | ''>('');
  const [resolution, setResolution] = useState<DefectResolution | ''>('');
  const [reasonMd, setReasonMd] = useState('');
  const key = useRef<string | null>(null);
  const mutation = useMutation({
    mutationFn: () => {
      if (!detail.data || !to) throw new Error('请选择状态。');
      if (!canEditDefect(detail.data, access))
        throw new Error('当前无权修改该缺陷，或项目已只读。');
      key.current ??= crypto.randomUUID();
      return transitionDefect(
        tenantId,
        projectId,
        defectId,
        {
          version: detail.data.version,
          to,
          ...(resolution ? { resolution } : {}),
          ...(reasonMd.trim() ? { reasonMd: reasonMd.trim() } : {}),
        },
        key.current,
      );
    },
    onSuccess: async () => {
      key.current = null;
      setTo('');
      setResolution('');
      setReasonMd('');
      await invalidateDefectScope(queryClient, tenantId, projectId, defectId);
      await queryClient.invalidateQueries({
        queryKey: ['tenant', tenantId, 'project', projectId, 'defects', 'history', defectId],
      });
    },
  });
  if (detail.isPending) return <DetailSkeleton />;
  if (detail.isError || !detail.data)
    return (
      <div className="flex flex-col gap-4">
        <Alert variant="destructive">
          <AlertTitle>缺陷详情加载失败</AlertTitle>
          <AlertDescription>
            {detail.error instanceof ApiError ? detail.error.message : '请稍后重试。'}
          </AlertDescription>
        </Alert>
        <Link
          to={paths.defects(tenantId, projectId)}
          className={buttonVariants({ variant: 'secondary', size: 'sm', className: 'w-fit' })}
        >
          <ArrowLeft data-icon="inline-start" />
          返回缺陷列表
        </Link>
      </div>
    );
  const defect = detail.data;
  const canEdit = canEditDefect(defect, access);
  const nextStatuses = transitions[defect.status];
  const resolutionOptions =
    defect.status === 'ready_for_retest' && to === 'closed'
      ? ['fixed' as const]
      : defect.status === 'in_progress' && to === 'waiting_design'
        ? ['design_change_required' as const]
        : (['not_a_bug', 'duplicate', 'cannot_reproduce', 'wont_fix'] as const);
  return (
    <WorkItemAttachmentMedia tenantId={tenantId} projectId={projectId}>
      <div className="flex min-w-0 w-full flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              to={paths.defects(tenantId, projectId)}
              className={buttonVariants({ variant: 'ghost', size: 'icon' })}
              aria-label="返回缺陷列表"
            >
              <ArrowLeft />
            </Link>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm text-muted-foreground">{defect.code}</span>
                <StatusBadge status={defect.status} label={statusLabels[defect.status]} />
                <Badge variant="secondary">{defectSceneLabels[defect.scene]}</Badge>
                <Badge variant="secondary">{defect.severity}</Badge>
                <Badge variant="secondary">{defect.priority}</Badge>
              </div>
              <h1 className="mt-2 text-[18px] leading-8 font-semibold tracking-tight">
                {defect.title}
              </h1>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <CopyForAiButton
              reference={{
                tenantId,
                projectId,
                type: 'defect',
                id: defect.id,
              }}
            />
            <Button type="button" variant="secondary" onClick={() => void detail.refetch()}>
              刷新
            </Button>
          </div>
        </div>
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="flex min-w-0 flex-col gap-5">
            <Card variant="section">
              <CardHeader>
                <CardTitle>问题内容</CardTitle>
                <CardDescription>
                  报告人 {defect.reporter.displayName} · 负责人{' '}
                  {defect.assignee?.displayName ?? '未分配'}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <MarkdownSection
                  title="描述"
                  document={defect.documents?.descriptionMd}
                  source={defect.descriptionMd}
                />
                <div className="grid gap-4 md:grid-cols-2">
                  <MarkdownSection
                    title="期望结果"
                    document={defect.documents?.expectedMd}
                    source={defect.expectedMd}
                  />
                  <MarkdownSection
                    title="实际结果"
                    document={defect.documents?.actualMd}
                    source={defect.actualMd}
                  />
                </div>
                <MarkdownSection
                  title="复现步骤"
                  document={defect.documents?.reproStepsMd}
                  source={defect.reproStepsMd}
                />
                <MarkdownSection
                  title="环境信息"
                  document={defect.documents?.environmentMd}
                  source={defect.environmentMd}
                />
              </CardContent>
            </Card>
            <Card variant="section">
              <CardHeader>
                <CardTitle>来源与关联</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 text-sm md:grid-cols-2">
                <div>
                  <span className="text-muted-foreground">需求</span>
                  <p>
                    {defect.requirement?.code ?? defect.requirementSnapshot?.code ?? '未关联'}
                    {defect.requirement?.title ? ` · ${defect.requirement.title}` : ''}
                  </p>
                </div>
                <div>
                  <span className="text-muted-foreground">发现迭代</span>
                  <p>{defect.iteration?.code ?? defect.iterationSnapshot?.code ?? '未排期'}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">测试用例</span>
                  <p>{defect.source?.caseCode ?? '无测试来源'}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">关联任务</span>
                  <p>{defect.relatedTaskId ?? '未关联'}</p>
                </div>
              </CardContent>
            </Card>
            {defect.latestFix && (
              <Card variant="section">
                <CardHeader>
                  <CardTitle>最新修复证据</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-2 text-sm">
                  <div>提交：{defect.latestFix.commitSha ?? '未提供'}</div>
                  <div>分支：{defect.latestFix.branch ?? '未提供'}</div>
                  {defect.latestFix.pullRequestUrl && (
                    <a
                      href={defect.latestFix.pullRequestUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-primary hover:underline"
                    >
                      打开 PR <ExternalLink className="size-3" />
                    </a>
                  )}
                  {defect.latestFix.ciRunUrl && (
                    <a
                      href={defect.latestFix.ciRunUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-primary hover:underline"
                    >
                      打开 CI 运行 <ExternalLink className="size-3" />
                    </a>
                  )}
                  {defect.latestFix.summaryMd?.trim() ? (
                    <MarkdownPreview source={defect.latestFix.summaryMd} />
                  ) : (
                    <p className="text-muted-foreground">暂无说明</p>
                  )}
                </CardContent>
              </Card>
            )}
            <Card variant="section">
              <CardHeader>
                <CardTitle>状态历史</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {history.data?.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-col gap-1 border-l-2 border-border pl-3 text-sm"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={item.toStatus} label={statusLabels[item.toStatus]} />
                      <span className="text-muted-foreground">
                        {item.actor.displayName} ·{' '}
                        {new Date(item.createdAt).toLocaleString('zh-CN')}
                      </span>
                    </div>
                    {item.resolution && (
                      <div className="text-muted-foreground">
                        结论：{resolutionLabels[item.resolution]}
                      </div>
                    )}
                    {item.reasonMd && <MarkdownPreview source={item.reasonMd} />}
                  </div>
                ))}
              </CardContent>
            </Card>
            <DocumentCommentsCard
              tenantId={tenantId}
              projectId={projectId}
              documentType="defect"
              documentId={defect.id}
            />
          </div>
          <div className="flex flex-col gap-5">
            <Card variant="section">
              <CardHeader>
                <CardTitle>更新状态</CardTitle>
                <CardDescription>
                  开发修复完成后标记为已修复；测试人员复测通过后手动关闭。
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {!canEdit && (
                  <p className="text-sm text-muted-foreground">
                    当前无权修改该缺陷，或项目已只读。
                  </p>
                )}
                <Field>
                  <FieldLabel htmlFor="defect-next-status">下一状态</FieldLabel>
                  <Select
                    disabled={!canEdit || mutation.isPending}
                    value={to}
                    onValueChange={(value) => {
                      setTo(value as DefectStatus);
                      setResolution('');
                    }}
                  >
                    <SelectTrigger id="defect-next-status">
                      <SelectValue placeholder="选择状态" />
                    </SelectTrigger>
                    <SelectContent>
                      {nextStatuses.map((value) => (
                        <SelectItem key={value} value={value}>
                          {statusLabels[value]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                {to && (
                  <Field>
                    <FieldLabel htmlFor="defect-resolution">处理结论</FieldLabel>
                    <Select
                      disabled={!canEdit || mutation.isPending}
                      value={resolution}
                      onValueChange={(value) => setResolution(value as DefectResolution)}
                    >
                      <SelectTrigger id="defect-resolution">
                        <SelectValue placeholder="选择结论" />
                      </SelectTrigger>
                      <SelectContent>
                        {resolutionOptions.map((value) => (
                          <SelectItem key={value} value={value}>
                            {resolutionLabels[value]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                )}
                {to && (
                  <Field>
                    <FieldLabel>说明</FieldLabel>
                    <MarkdownEditor
                      value={reasonMd}
                      onChange={(next) => setReasonMd(next)}
                      height={160}
                      ariaLabel="处理说明"
                      disabled={!canEdit || mutation.isPending}
                      placeholder="补充处理原因或回归说明"
                    />
                  </Field>
                )}
                {mutation.error && (
                  <p role="alert" className="text-sm text-destructive">
                    {mutation.error instanceof ApiError
                      ? mutation.error.message
                      : '状态更新未完成。'}
                  </p>
                )}
                <Button
                  type="button"
                  disabled={!canEdit || !to || mutation.isPending}
                  onClick={() => void mutation.mutateAsync()}
                >
                  <Save data-icon="inline-start" />
                  {mutation.isPending ? '保存中…' : '保存状态'}
                </Button>
              </CardContent>
            </Card>
            <Card variant="section">
              <CardHeader>
                <CardTitle>处理结论</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                {defect.resolution ? resolutionLabels[defect.resolution] : '尚未填写'}
                {defect.resolutionReasonMd && (
                  <div className="mt-2">
                    <MarkdownPreview source={defect.resolutionReasonMd} />
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </WorkItemAttachmentMedia>
  );
}
