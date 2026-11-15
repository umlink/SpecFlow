import { TruncatedText } from '@/components/common/truncated-text';
import { DataTable } from '@/components/common/data-table';
import { AiAvailabilityNotice, aiUnavailableMessage } from '@/features/ai/availability-notice';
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
import { paths } from '@/lib/paths';
import { aiAvailabilityQuery, featureAvailability } from '@/features/ai/availability';
import { ProjectError } from '@/features/projects/project-feedback';
import { timePolicyQuery } from '@/features/timesheets/queries';
import { generatedAtLabel, providerLabel, rangeLabel } from './format';
import { reportsQuery } from './queries';
import { WeeklyReportGenerateDialog } from './weekly-report-generate-dialog';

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
    ? aiUnavailableMessage(feature.reason)
    : policy.data?.projectArchived
      ? '项目已归档，不能生成新周报；历史报告仍可查看。'
      : null;
  return (
    <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col gap-4">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <h1 className="flex h-8 items-center gap-2 text-[18px] leading-8 font-semibold">
          周报历史{' '}
          <Badge variant="secondary" className="font-bold text-foreground">
            {query.data?.pages[0]?.total ?? 0}
          </Badge>
        </h1>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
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
      <AiAvailabilityNotice tenantId={tenantId} feature="weekly_report" />
      {policy.data?.projectArchived && (
        <Alert>
          <AlertTitle>项目已归档</AlertTitle>
          <AlertDescription>不能生成新周报，历史报告仍可查看。</AlertDescription>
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
        <DataTable
          label="周报历史"
          showHeading={false}
          fitContent
          columns={[
            {
              id: 'c0',
              header: '报告区间',
              size: 300,
              cell: ({ row }) => {
                const report = row.original;
                return (
                  <Link
                    to={paths.report(tenantId, projectId, report.id)}
                    className="flex min-w-0 flex-1 items-center text-foreground hover:underline"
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
                  </Link>
                );
              },
            },
            {
              id: 'c1',
              header: '生成时间',
              size: 180,
              cell: ({ row }) => {
                const report = row.original;
                return (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {generatedAtLabel(report.generatedAt, report.timezone)}
                  </span>
                );
              },
            },
            {
              id: 'c2',
              header: '生成人',
              size: 140,
              cell: ({ row }) => {
                const report = row.original;
                return (
                  <TruncatedText
                    text={report.generatedBy.displayName}
                    className="text-xs text-muted-foreground"
                  />
                );
              },
            },
            {
              id: 'c3',
              header: '模型',
              size: 240,
              cell: ({ row }) => {
                const report = row.original;
                return (
                  <TruncatedText
                    text={providerLabel(report.providerName, report.model)}
                    className="text-xs text-muted-foreground"
                  />
                );
              },
            },
          ]}
          data={rows}
          getRowId={(row) => row.id}
          resetKey={projectId}
          bordered
          growColumnId="c0"
          rowHeight={56}
          hasMore={query.hasNextPage}
          isLoadingMore={query.isFetchingNextPage}
          loadMoreError={query.isFetchNextPageError}
          onLoadMore={() => void query.fetchNextPage()}
          totalCount={query.data?.pages[0]?.total}
        />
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
