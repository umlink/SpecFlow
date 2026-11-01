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
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { StatusBadge } from '@/components/business/status-badge';
import { ApiError } from '@/lib/api/client';
import { paths } from '@/lib/paths';
import { DocumentCommentsCard } from '@/features/work-items/comments-card';
import { defectHistoryQuery, defectDetailQuery, invalidateDefectScope } from './queries';
import { transitionDefect } from './api';
import type { DefectResolution, DefectStatus } from './schemas';

const statusLabels: Record<DefectStatus, string> = {
  reported: '待处理',
  in_progress: '处理中',
  waiting_design: '待需求设计',
  ready_for_retest: '待回归',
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
export function DefectDetailPage() {
  const { tenantId = '', projectId = '', defectId = '' } = useParams();
  const queryClient = useQueryClient();
  const detail = useQuery(defectDetailQuery(tenantId, projectId, defectId));
  const history = useQuery(defectHistoryQuery(tenantId, projectId, defectId));
  const [to, setTo] = useState<DefectStatus | ''>('');
  const [resolution, setResolution] = useState<DefectResolution | ''>('');
  const [reasonMd, setReasonMd] = useState('');
  const key = useRef<string | null>(null);
  const mutation = useMutation({
    mutationFn: () => {
      if (!detail.data || !to) throw new Error('请选择状态。');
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
          className={buttonVariants({ variant: 'outline', size: 'sm', className: 'w-fit' })}
        >
          <ArrowLeft data-icon="inline-start" />
          返回缺陷列表
        </Link>
      </div>
    );
  const defect = detail.data;
  const nextStatuses = transitions[defect.status];
  const resolutionOptions =
    defect.status === 'ready_for_retest' && to === 'closed'
      ? ['fixed' as const]
      : defect.status === 'in_progress' && to === 'waiting_design'
        ? ['design_change_required' as const]
        : (['not_a_bug', 'duplicate', 'cannot_reproduce', 'wont_fix'] as const);
  return (
    <div className="flex min-w-0 w-full flex-col gap-6">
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
              <Badge variant="outline">{defect.severity}</Badge>
              <Badge variant="outline">{defect.priority}</Badge>
            </div>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight">{defect.title}</h1>
          </div>
        </div>
        <Button type="button" variant="outline" onClick={() => void detail.refetch()}>
          刷新
        </Button>
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-5">
          <Card>
            <CardHeader>
              <CardTitle>问题内容</CardTitle>
              <CardDescription>
                报告人 {defect.reporter.displayName} · 负责人{' '}
                {defect.assignee?.displayName ?? '未分配'}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <section>
                <h2 className="text-sm font-medium">描述</h2>
                <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
                  {defect.descriptionMd || '未填写'}
                </p>
              </section>
              <div className="grid gap-4 md:grid-cols-2">
                <section>
                  <h2 className="text-sm font-medium">期望结果</h2>
                  <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
                    {defect.expectedMd || '未填写'}
                  </p>
                </section>
                <section>
                  <h2 className="text-sm font-medium">实际结果</h2>
                  <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
                    {defect.actualMd || '未填写'}
                  </p>
                </section>
              </div>
              <section>
                <h2 className="text-sm font-medium">复现步骤</h2>
                <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
                  {defect.reproStepsMd || '未填写'}
                </p>
              </section>
              <section>
                <h2 className="text-sm font-medium">环境信息</h2>
                <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
                  {defect.environmentMd || '未填写'}
                </p>
              </section>
            </CardContent>
          </Card>
          <Card>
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
              {defect.sourceObservedMd && (
                <div className="md:col-span-2">
                  <span className="text-muted-foreground">测试观察</span>
                  <p className="mt-1 whitespace-pre-wrap">{defect.sourceObservedMd}</p>
                </div>
              )}
            </CardContent>
          </Card>
          {defect.latestFix && (
            <Card>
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
                <p className="whitespace-pre-wrap text-muted-foreground">
                  {defect.latestFix.summaryMd ?? '暂无说明'}
                </p>
              </CardContent>
            </Card>
          )}
          <Card>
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
                      {item.actor.displayName} · {new Date(item.createdAt).toLocaleString('zh-CN')}
                    </span>
                  </div>
                  {item.resolution && (
                    <div className="text-muted-foreground">
                      结论：{resolutionLabels[item.resolution]}
                    </div>
                  )}
                  {item.reasonMd && (
                    <div className="whitespace-pre-wrap text-muted-foreground">{item.reasonMd}</div>
                  )}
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
          <Card>
            <CardHeader>
              <CardTitle>更新状态</CardTitle>
              <CardDescription>修复完成进入待回归，回归通过后再关闭。</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <Field>
                <FieldLabel htmlFor="defect-next-status">下一状态</FieldLabel>
                <Select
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
                  <FieldLabel htmlFor="defect-reason">说明</FieldLabel>
                  <Textarea
                    id="defect-reason"
                    value={reasonMd}
                    onChange={(event) => setReasonMd(event.target.value)}
                    rows={4}
                    placeholder="补充处理原因或回归说明"
                  />
                </Field>
              )}
              {mutation.error && (
                <p role="alert" className="text-sm text-destructive">
                  {mutation.error instanceof ApiError ? mutation.error.message : '状态更新未完成。'}
                </p>
              )}
              <Button
                type="button"
                disabled={!to || mutation.isPending}
                onClick={() => void mutation.mutateAsync()}
              >
                <Save data-icon="inline-start" />
                {mutation.isPending ? '保存中…' : '保存状态'}
              </Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>处理结论</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              {defect.resolution ? resolutionLabels[defect.resolution] : '尚未填写'}
              {defect.resolutionReasonMd && (
                <p className="mt-2 whitespace-pre-wrap">{defect.resolutionReasonMd}</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
