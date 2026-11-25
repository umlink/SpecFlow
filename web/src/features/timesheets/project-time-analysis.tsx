import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { UsersRound } from 'lucide-react';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { DataTable, DataTableValue } from '@/components/common/data-table';
import { DataTablePagination } from '@/components/common/data-table-pagination';
import { EmptyState } from '@/components/common/empty-state';
import { TruncatedText } from '@/components/common/truncated-text';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import { isReadAccessFailure } from '@/lib/api/client';
import { displayHours } from './calendar';
import { timeSummaryQuery } from './queries';
import type { TimeTaskScope } from './api';
import type { DateRange, TimeSummary } from './schemas';

type AnalysisScope = {
  tenantId: string;
  projectId: string;
  range: DateRange;
  tasks: TimeTaskScope;
};

function MemberHoursSkeleton() {
  return (
    <div role="status" aria-label="正在加载成员投入" className="min-w-0">
      <div className="grid h-[11.25rem] grid-cols-5 items-end border-b border-border pt-5">
        {['h-3/4', 'h-2/3', 'h-1/2', 'h-2/5', 'h-1/4'].map((height) => (
          <Skeleton key={height} className={`mx-auto w-8 max-w-full rounded-b-none ${height}`} />
        ))}
      </div>
      <div className="grid grid-cols-5 gap-2 pt-2 pb-3">
        {['w-12', 'w-10', 'w-14', 'w-8', 'w-16'].map((width) => (
          <Skeleton key={width} className={`mx-auto h-3 max-w-full ${width}`} />
        ))}
      </div>
    </div>
  );
}

function MemberHours({ tenantId, projectId, range, tasks }: AnalysisScope) {
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(20);
  const summary = useQuery(
    timeSummaryQuery(tenantId, projectId, { ...range, ...tasks, groupBy: 'user', offset, limit }),
  );
  const data = isReadAccessFailure(summary.error) ? undefined : summary.data;
  const members = data?.members ?? [];
  const total = data?.interval.groupCount ?? 0;
  const maximum = Math.max(
    2,
    Math.ceil(Math.max(0, ...members.map(({ hours }) => Number(hours))) / 2) * 2,
  );
  return (
    <section aria-label="成员投入" className="flex min-w-0 flex-col gap-3">
      <h2 className="text-base font-semibold tracking-tight">成员投入</h2>
      {summary.isError && (
        <FeedbackDialog
          title="成员投入加载失败"
          message="请稍后再查看成员投入。"
          eventKey={summary.error}
        />
      )}
      {summary.isPending && <MemberHoursSkeleton />}
      {!summary.isPending && !members.length && (
        <EmptyState
          icon={UsersRound}
          title={summary.isError ? '成员投入暂不可用' : '当前区间暂无成员工时'}
        />
      )}
      {members.length > 0 && (
        <div role="group" aria-label="成员投入柱状图" className="flex min-w-0 gap-3">
          <div
            aria-hidden="true"
            className="mt-5 flex h-40 shrink-0 flex-col items-end justify-between text-xs text-muted-foreground tabular-nums"
          >
            <span>{maximum}h</span>
            <span>{maximum / 2}h</span>
            <span>0h</span>
          </div>
          <ScrollArea orientation="horizontal" scrollbarVisibility="scroll" className="flex-1">
            <ul className="grid auto-cols-[minmax(5rem,1fr)] grid-flow-col pt-5 pb-3">
              {members.map((member) => (
                <li key={member.userId} className="min-w-0">
                  <div className="relative flex h-40 items-end justify-center border-b border-border">
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 top-1/2 border-t border-dashed border-border"
                    />
                    <div
                      className="relative w-8 rounded-t-sm bg-theme-emphasis/75"
                      style={{ height: `${(Number(member.hours) / maximum) * 100}%` }}
                    >
                      <span className="absolute bottom-full left-1/2 mb-1 -translate-x-1/2 text-xs font-medium whitespace-nowrap tabular-nums">
                        {displayHours(member.hours)}h
                      </span>
                    </div>
                  </div>
                  <TruncatedText
                    text={member.displayName}
                    className="mt-2 w-full px-1 text-center text-xs text-muted-foreground"
                  />
                </li>
              ))}
            </ul>
          </ScrollArea>
        </div>
      )}
      {(offset > 0 || total > limit) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-xs text-muted-foreground">
          <DataTablePagination
            label="成员工时"
            loadedCount={members.length}
            totalCount={total}
            pagination={{
              pageSize: limit,
              hasNextPage: offset + members.length < total,
              canReset: offset > 0,
              isLoading: summary.isFetching,
              onPageSizeChange: (size) => {
                setOffset(0);
                setLimit(size);
              },
              onNextPage: () => setOffset(offset + limit),
              onReset: () => setOffset(0),
            }}
          />
        </div>
      )}
    </section>
  );
}

const basisLabels = {
  project_tasks: '项目全部任务',
  explicit_task: '指定任务',
  member_historical_entries: '成员历史记录',
  filtered_tasks: '筛选范围内的任务',
} as const;

function CumulativeTable({ data }: { data?: TimeSummary }) {
  return (
    <section aria-labelledby="cumulative-time-title" className="flex min-w-0 flex-col gap-3">
      <div>
        <h2 id="cumulative-time-title" className="text-base font-semibold tracking-tight">
          任务全周期估算对照
        </h2>
        {data ? (
          <p className="mt-1 text-xs text-muted-foreground">
            {basisLabels[data.cumulative.selectionBasis]} ·
            按任务全部历史工时统计，不受日期筛选影响。
          </p>
        ) : (
          <Skeleton className="mt-1 h-3 w-64 max-w-full" />
        )}
      </div>
      <DataTable
        label="累计投入明细"
        showHeading={false}
        showFooter={false}
        isLoading={!data}
        columns={[
          {
            id: 'column0',
            enableHiding: false,
            header: '统计分类',
            size: 200,
            accessorFn: (row) => row.cells[0],
            cell: DataTableValue,
          },
          {
            id: 'column1',
            header: '任务数',
            size: 140,
            accessorFn: (row) => row.cells[1],
            cell: DataTableValue,
          },
          {
            id: 'column2',
            header: '总估算',
            size: 150,
            accessorFn: (row) => row.cells[2],
            cell: DataTableValue,
          },
          {
            id: 'column3',
            header: '累计实际',
            size: 150,
            accessorFn: (row) => row.cells[3],
            cell: DataTableValue,
          },
          {
            id: 'column4',
            header: '累计偏差',
            size: 150,
            accessorFn: (row) => row.cells[4],
            cell: DataTableValue,
          },
        ]}
        data={
          data
            ? (['active', 'cancelled', 'unestimated'] as const).map((key) => {
                const row = data.cumulative[key];
                return {
                  id: String(key),
                  cells: [
                    <>
                      {
                        { active: '有效任务', cancelled: '已取消任务', unestimated: '无估算任务' }[
                          key
                        ]
                      }
                    </>,
                    <>{row.taskCount}</>,
                    <>{displayHours(row.estimateHours)}h</>,
                    <>{displayHours(row.actualHours)}h</>,
                    <>
                      {row.deviationApplicable ? `${displayHours(row.deviationHours)}h` : '不适用'}
                    </>,
                  ],
                };
              })
            : []
        }
        getRowId={(row) => row.id}
        resetKey="累计投入明细"
        storageKey="krflow:table:project-time-page.tsx:0"
        growColumnId="column0"
        bordered={false}
        stickyLastColumn
        rowHeight={44}
        maxVisibleRows={3}
      />
    </section>
  );
}

export function ProjectTimeAnalysisSkeleton({ showMembers = false }: { showMembers?: boolean }) {
  return (
    <div className="flex flex-col gap-7">
      {showMembers && (
        <section aria-label="成员投入" className="flex min-w-0 flex-col gap-3">
          <h2 className="text-base font-semibold tracking-tight">成员投入</h2>
          <MemberHoursSkeleton />
        </section>
      )}
      <CumulativeTable />
    </div>
  );
}

export function ProjectTimeAnalysis({
  data,
  showMembers,
  ...scope
}: AnalysisScope & {
  data: TimeSummary;
  showMembers: boolean;
}) {
  return (
    <div className="flex flex-col gap-7">
      {showMembers && (
        <MemberHours key={JSON.stringify([scope.projectId, scope.range, scope.tasks])} {...scope} />
      )}
      <CumulativeTable data={data} />
    </div>
  );
}
