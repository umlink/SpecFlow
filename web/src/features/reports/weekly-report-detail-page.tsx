import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, Check, Copy, Trash2 } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { useProjectAccess } from '@/features/projects/use-project-access';
import { paths } from '@/lib/paths';
import { ProjectError } from '@/features/projects/project-feedback';
import { formatHours, riskTypeLabels } from '@/features/projects/format';
import { deleteWeeklyReport } from './api';
import { generatedAtLabel, providerLabel, rangeLabel } from './format';
import { invalidateReports, reportQuery } from './queries';
import type { ReportDetail } from './schemas';

function StatCard({
  title,
  rows,
}: {
  title: string;
  rows: { label: string; value: string; hint?: string }[];
}) {
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-secondary p-4">
      <h2 className="text-sm font-medium">{title}</h2>
      <dl className="grid gap-1.5 text-xs">
        {rows.map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="font-bold text-foreground tabular-nums">
              {row.value}
              {row.hint && <span className="ml-1 text-muted-foreground">{row.hint}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
function StatsSection({ report }: { report: ReportDetail }) {
  const { stats } = report;
  const progressRows = (facts: ReportDetail['stats']['progress']['tasks']) => [
    { label: '区间完成', value: `${facts.completedCount}` },
    { label: '区间重开', value: `${facts.reopenedCount}` },
    { label: '仍进行中', value: `${facts.inProgressCount}` },
    { label: '仍阻塞', value: `${facts.blockedCount}` },
    {
      label: '历史不足',
      value: `${facts.insufficientHistoryCount}`,
      hint: '无法判定区间内动作',
    },
  ];
  const riskCounts = Object.entries(stats.risks.counts).filter(([, value]) => value > 0);
  return (
    <section aria-label="系统统计" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-medium">系统统计（生成时刻冻结）</h2>
        <span className="text-xs text-muted-foreground">
          统计截至 {generatedAtLabel(stats.statsAsOf, stats.timezone)} · 时区 {stats.timezone}
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard title="任务进展" rows={progressRows(stats.progress.tasks)} />
        <StatCard title="需求进展" rows={progressRows(stats.progress.requirements)} />
        <StatCard
          title="区间投入工时"
          rows={[
            { label: '合计', value: `${formatHours(stats.time.interval.totalHours)}h` },
            { label: '任务工时', value: `${formatHours(stats.time.interval.taskHours)}h` },
            {
              label: '非任务工时',
              value: `${formatHours(stats.time.interval.nonTaskHours)}h`,
              hint: '无任务也计入',
            },
            {
              label: '已取消任务',
              value: `${formatHours(stats.time.interval.cancelledTaskHours)}h`,
            },
          ]}
        />
        <StatCard
          title="任务累计偏差"
          rows={[
            {
              label: '有效任务',
              value: `${stats.time.cumulative.active.taskCount} 个`,
            },
            {
              label: '预估 / 实际',
              value: `${formatHours(stats.time.cumulative.active.estimateHours)}h / ${formatHours(
                stats.time.cumulative.active.actualHours,
              )}h`,
            },
            {
              label: '偏差',
              value: stats.time.cumulative.active.deviationApplicable
                ? `${formatHours(stats.time.cumulative.active.deviationHours)}h`
                : '不适用',
            },
          ]}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-xl p-4 text-xs ring-1 ring-border">
        <span className="font-medium">当前规则风险 {stats.risks.total} 项</span>
        {riskCounts.length ? (
          riskCounts.map(([type, value]) => (
            <Badge key={type} variant="secondary">
              {riskTypeLabels[type] ?? type} {value}
            </Badge>
          ))
        ) : (
          <span className="text-muted-foreground">生成时未命中规则风险</span>
        )}
        <span className="text-muted-foreground">
          过载不含成员明细（
          {stats.risks.overloadDetails === 'omitted_member_dimension' ? '已省略' : ''}）
          {!stats.timeAggregationSent && '；本次未外发工时聚合'}
        </span>
      </div>
    </section>
  );
}
export function WeeklyReportDetailPage() {
  const { tenantId = '', projectId = '', reportId = '' } = useParams();
  const access = useProjectAccess(tenantId, projectId);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const query = useQuery(reportQuery(tenantId, projectId, reportId));
  const canDelete =
    access.canWrite &&
    Boolean(access.userId) &&
    (access.canManage ||
      access.leaderId === access.userId ||
      query.data?.generatedBy.id === access.userId);
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const remove = useMutation({
    mutationFn: () => {
      if (!canDelete) throw new Error('当前无权删除该周报，或项目已只读。');
      return deleteWeeklyReport(tenantId, projectId, reportId, crypto.randomUUID());
    },
    onSuccess: async () => {
      await invalidateReports(queryClient, tenantId, projectId);
      setConfirmOpen(false);
      void navigate(paths.project(tenantId, projectId) + '/reports');
    },
  });
  const back = (
    <Link
      to={paths.project(tenantId, projectId) + '/reports'}
      className="flex w-fit items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="size-3.5" />
      返回周报列表
    </Link>
  );
  if (query.isPending)
    return (
      <div className="flex flex-col gap-4">
        {back}
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  if (query.isError)
    return (
      <div className="flex flex-col gap-4">
        {back}
        <ProjectError
          error={query.error}
          title="无法加载这份周报"
          onRetry={() => void query.refetch()}
        />
      </div>
    );
  const report = query.data;
  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(report.contentMd);
      setCopied('done');
    } catch {
      setCopied('failed');
    }
  }
  return (
    <div className="flex min-w-0 w-full flex-col gap-4">
      {back}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <h1 className="text-[18px] leading-8 font-semibold tracking-tight">
            {rangeLabel(report.periodStart, report.periodEnd)}
          </h1>
          <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="secondary">需人工核对</Badge>
            <span>
              {report.generatedBy.displayName} 于{' '}
              {generatedAtLabel(report.generatedAt, report.timezone)} 生成
            </span>
            <span>·</span>
            <span>{providerLabel(report.providerName, report.model)}</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="secondary" onClick={() => void copy()}>
            {copied === 'done' ? (
              <Check data-icon="inline-start" />
            ) : (
              <Copy data-icon="inline-start" />
            )}
            {copied === 'done' ? '已复制 Markdown' : '复制 Markdown'}
          </Button>
          {canDelete && (
            <Button
              type="button"
              variant="secondary"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => setConfirmOpen(true)}
            >
              <Trash2 data-icon="inline-start" />
              删除
            </Button>
          )}
        </div>
      </header>
      {copied === 'failed' && (
        <Alert>
          <AlertTitle>复制未完成</AlertTitle>
          <AlertDescription>浏览器拒绝了剪贴板访问，请手动选择正文复制。</AlertDescription>
        </Alert>
      )}
      <StatsSection report={report} />
      <section aria-label="报告正文" className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium">报告正文</h2>
          <span className="text-xs text-muted-foreground">
            AI 生成，需人工核对；数字以上方系统统计为准。
          </span>
        </div>
        <div className="rounded-xl p-4 ring-1 ring-border">
          <MarkdownPreview source={report.contentMd} />
        </div>
      </section>
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>删除这份周报？</DialogTitle>
            <DialogDescription>
              删除后历史列表不再展示，且同一请求标识不会重新生成该报告；统计口径记录随报告一并移除。
            </DialogDescription>
          </DialogHeader>
          {remove.isError && (
            <Alert variant="destructive">
              <AlertTitle>删除未完成</AlertTitle>
              <AlertDescription>请稍后重试，或检查当前访问资格。</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setConfirmOpen(false)}
              disabled={remove.isPending}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => remove.mutate()}
              disabled={!canDelete || remove.isPending}
            >
              {remove.isPending ? '正在删除…' : '确认删除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {canDelete === false && (
        <p className="text-xs text-muted-foreground">
          项目只读或暂无删除权限；仅生成者、项目负责人或组织管理者可在项目可写时删除。
        </p>
      )}
    </div>
  );
}
