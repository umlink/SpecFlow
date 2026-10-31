import { useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { FileText, RefreshCw, Sparkles } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { paths } from '@/lib/paths';
import { aiAvailabilityQuery, featureAvailability } from '@/features/ai/availability';
import { ProjectError } from '@/features/projects/project-feedback';
import { timePolicyQuery } from '@/features/timesheets/queries';
import { generatedAtLabel, providerLabel, rangeLabel } from './format';
import { reportsQuery } from './queries';
import { WeeklyReportGenerateDialog } from './weekly-report-generate-dialog';

const columns = 'grid grid-cols-[minmax(0,1fr)_168px_120px_minmax(0,180px)] items-center gap-3';
function reasonText(reason: string | null): string {
  if (reason === 'AI_DISABLED')
    return '组织尚未启用 AI 能力，请在「设置 → AI」中开启并绑定模型后再生成周报。';
  if (reason === 'AI_FEATURE_DISABLED') return '组织已关闭「项目周报」能力，请联系组织管理员开启。';
  if (reason === 'AI_NOT_CONFIGURED') return '尚未配置 AI 提供商与模型，请联系组织管理员完成配置。';
  return `暂时无法生成周报${reason ? `（原因代码 ${reason}）` : ''}。`;
}
function ListSkeleton() {
  return (
    <div role="status" aria-label="正在加载周报" className="flex flex-col gap-2">
      {Array.from({ length: 4 }, (_, index) => (
        <Skeleton key={index} className="h-12 w-full rounded-lg" />
      ))}
      <span className="sr-only">正在加载周报</span>
    </div>
  );
}
export function WeeklyReportListPage() {
  const { tenantId = '', projectId = '' } = useParams();
  const [generateOpen, setGenerateOpen] = useState(false);
  const policy = useQuery(timePolicyQuery(tenantId, projectId));
  const availability = useQuery(aiAvailabilityQuery(tenantId));
  const query = useInfiniteQuery(reportsQuery(tenantId, projectId));
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
  const feature = featureAvailability(availability.data, 'weekly_report');
  const disabledReason = !feature.available
    ? reasonText(feature.reason)
    : policy.data?.projectArchived
      ? '项目已归档，不能生成新周报；历史报告仍可查看。'
      : null;
  return (
    <div className="flex min-w-0 w-full flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">周报</h1>
          <p className="text-sm text-muted-foreground">
            按日期区间手动生成；统计数字由系统按生成时刻冻结，文字由 AI
            组织并标注需人工核对，不随后续修改重写。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => void query.refetch()}
            disabled={query.isFetching && !query.isFetchingNextPage}
          >
            <RefreshCw data-icon="inline-start" />
            刷新
          </Button>
          <Button
            type="button"
            disabled={Boolean(disabledReason) || !policy.data}
            onClick={() => setGenerateOpen(true)}
          >
            <Sparkles data-icon="inline-start" />
            生成周报
          </Button>
        </div>
      </header>
      {disabledReason && (
        <Alert>
          <Sparkles />
          <AlertTitle>AI 周报当前不可用</AlertTitle>
          <AlertDescription>{disabledReason}历史报告仍可查看与复制。</AlertDescription>
        </Alert>
      )}
      {query.isPending ? (
        <ListSkeleton />
      ) : query.isError ? (
        <ProjectError
          error={query.error}
          title="周报历史加载失败"
          onRetry={() => void query.refetch()}
        />
      ) : rows.length ? (
        <div className="flex min-w-0 flex-col gap-3">
          <div className={cn(columns, 'px-3 text-xs text-muted-foreground')} aria-hidden="true">
            <span>报告区间</span>
            <span>生成时间</span>
            <span>生成人</span>
            <span>模型</span>
          </div>
          <ul className="m-0 list-none divide-y rounded-xl p-0 ring-1 ring-border">
            {rows.map((report) => (
              <li key={report.id}>
                <Link
                  to={paths.report(tenantId, projectId, report.id)}
                  className={cn(columns, 'px-3 py-3 text-sm transition-colors hover:bg-accent/60')}
                >
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="truncate font-medium">
                      {rangeLabel(report.periodStart, report.periodEnd)}
                    </span>
                    <span className="flex items-center gap-2">
                      <Badge variant="secondary" className="text-[11px]">
                        需人工核对
                      </Badge>
                      <span className="text-xs text-muted-foreground">{report.timezone}</span>
                    </span>
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {generatedAtLabel(report.generatedAt, report.timezone)}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {report.generatedBy.displayName}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {providerLabel(report.providerName, report.model)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {query.hasNextPage && (
            <div className="flex justify-center">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void query.fetchNextPage()}
                disabled={query.isFetchingNextPage}
              >
                {query.isFetchingNextPage ? '正在加载…' : '加载更多周报'}
              </Button>
            </div>
          )}
          <p className="text-xs text-muted-foreground" aria-live="polite">
            共 {query.data?.pages[0]?.total ?? rows.length} 份 · 已加载 {rows.length} 份
          </p>
        </div>
      ) : (
        <Empty className="py-10">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileText />
            </EmptyMedia>
            <EmptyTitle>还没有周报</EmptyTitle>
            <EmptyDescription>
              选择一个日期区间生成第一份周报；报告为项目成员共享的聚合结果，不含个人工时明细。
            </EmptyDescription>
          </EmptyHeader>
          {!disabledReason && policy.data && (
            <EmptyContent>
              <Button type="button" size="sm" onClick={() => setGenerateOpen(true)}>
                生成周报
              </Button>
            </EmptyContent>
          )}
        </Empty>
      )}
      {policy.data && (
        <WeeklyReportGenerateDialog
          key={`${tenantId}:${projectId}`}
          tenantId={tenantId}
          projectId={projectId}
          today={policy.data.today}
          disabledReason={disabledReason}
          open={generateOpen}
          onOpenChange={setGenerateOpen}
        />
      )}
    </div>
  );
}
