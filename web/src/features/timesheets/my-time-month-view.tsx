import { useState } from 'react';
import { useInfiniteQuery, useQueries, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Plus, TriangleAlert } from 'lucide-react';
import { TimePeriodPicker } from './time-period-picker';
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable } from '@/components/common/data-table';
import { TruncatedText } from '@/components/common/truncated-text';
import { Skeleton } from '@/components/ui/skeleton';
import { isReadAccessFailure } from '@/lib/api/client';
import { cn } from '@/lib/utils';
import {
  displayHours,
  fullDayHourUnits,
  hourUnits,
  monthDates,
  monthStart,
  shiftDate,
} from './calendar';
import { myDayEntriesQuery, myTimeSummaryQuery } from './queries';
import type { DateRange, MyDayEntry } from './schemas';
import { TimeError } from './time-feedback';

const dayColumns: ColumnDef<MyDayEntry>[] = [
  {
    accessorKey: 'projectName',
    header: '项目',
    size: 160,
    cell: ({ row }) => <TruncatedText text={row.original.projectName} />,
  },
  {
    accessorKey: 'taskTitle',
    header: '任务',
    size: 200,
    cell: ({ row }) => <TruncatedText text={row.original.taskTitle ?? '非任务工时'} />,
  },
  {
    accessorKey: 'hours',
    header: '实际投入',
    size: 100,
    cell: ({ row }) => (
      <span className="font-semibold tabular-nums">{displayHours(row.original.hours)}h</span>
    ),
  },
  {
    accessorKey: 'note',
    header: '工作内容',
    size: 300,
    cell: ({ row }) =>
      row.original.note ? (
        <TruncatedText text={row.original.note} />
      ) : (
        <span className="text-muted-foreground">—</span>
      ),
  },
];

function DayEntries({ tenantId, date }: { tenantId: string; date: string }) {
  const client = useQueryClient();
  const options = myDayEntriesQuery(tenantId, date);
  const query = useInfiniteQuery(options);
  if (isReadAccessFailure(query.error))
    return (
      <TimeError
        error={query.error}
        retry={() => void client.resetQueries({ queryKey: options.queryKey, exact: true })}
      />
    );
  if (query.isError && !query.isFetchNextPageError)
    return <TimeError error={query.error} retry={() => void query.refetch()} />;
  const entries = query.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      <DataTable
        label="当日工时记录"
        columns={dayColumns}
        data={entries}
        isLoading={query.isPending}
        getRowId={(entry) => entry.id}
        resetKey={tenantId + ':' + date}
        growColumnId="note"
        showHeading={false}
        showFooter={false}
        maxVisibleRows={8}
        rowHeight={44}
        emptyState="当天暂无工时记录"
      />
      {query.isFetchNextPageError ? (
        <TimeError error={query.error} retry={() => void query.fetchNextPage()} />
      ) : (
        query.hasNextPage && (
          <Button
            variant="secondary"
            size="sm"
            className="justify-self-end"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            加载更多
          </Button>
        )
      )}
    </>
  );
}

function DayCell({
  date,
  today,
  weekend,
  outsideMonth,
  hours,
  onAdd,
  onPrepareAdd,
  onDetails,
}: {
  date: string;
  today: string;
  weekend: boolean;
  outsideMonth: boolean;
  hours?: string;
  onAdd: (date: string) => void;
  onPrepareAdd: () => void;
  onDetails: (date: string) => void;
}) {
  const current = date === today,
    future = date > today;
  const units = hours === undefined ? undefined : hourUnits(hours);
  let cellBackground = cn(
    outsideMonth && 'bg-muted/20',
    'hover:bg-muted/40 focus-within:bg-muted/40',
  );
  let value;
  if (!future && units !== undefined && hours !== undefined) {
    if (units > 0n) {
      const fullDay = units >= fullDayHourUnits;
      cellBackground = fullDay
        ? 'bg-emerald-500/5 hover:bg-emerald-500/10 focus-within:bg-emerald-500/10'
        : 'bg-amber-400/5 hover:bg-amber-400/10 focus-within:bg-amber-400/10';
      value = (
        <button
          type="button"
          aria-label={date + ' ' + displayHours(hours) + ' 小时明细'}
          className={cn(
            'inline-flex min-h-6 items-baseline gap-1 rounded-md text-base leading-none font-semibold tracking-tight tabular-nums underline decoration-current/35 underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-ring sm:text-2xl',
            fullDay ? 'text-emerald-500' : 'text-amber-400',
          )}
          onClick={() => onDetails(date)}
        >
          {displayHours(hours)}
          <span className="text-xs font-medium tracking-normal">h</span>
        </button>
      );
    } else if (!weekend) {
      const label = current ? '今天尚未记录工时' : date + ' 未记录工时';
      value = (
        <Tooltip>
          <TooltipTrigger
            aria-label={label}
            className={cn(
              'inline-flex min-h-6 min-w-6 items-center gap-1 rounded-md focus-visible:outline-2 focus-visible:outline-ring',
              current ? 'text-destructive' : 'text-amber-600 dark:text-amber-400',
            )}
          >
            <TriangleAlert aria-hidden="true" className="size-4" />
            {current && (
              <span aria-hidden="true" className="hidden sm:inline text-xs">
                未记录
              </span>
            )}
          </TooltipTrigger>
          <TooltipContent role="tooltip">{label}</TooltipContent>
        </Tooltip>
      );
    }
  }
  return (
    <td
      aria-label={outsideMonth ? date : undefined}
      aria-current={current ? 'date' : undefined}
      className={cn(
        'group relative align-top p-0 transition-colors',
        cellBackground,
        current && 'ring-2 ring-inset ring-black dark:ring-foreground',
      )}
    >
      <div className="flex h-24 flex-col justify-between px-1.5 py-2 sm:h-[clamp(6rem,11vh,8rem)] sm:p-4">
        <div className="flex flex-wrap items-baseline gap-x-2 text-xs sm:text-sm tabular-nums">
          <time
            dateTime={date}
            className={
              future || outsideMonth ? 'font-normal text-muted-foreground' : 'font-semibold'
            }
          >
            {Number(date.slice(-2))}
          </time>
          {current && <span className="text-xs font-medium text-muted-foreground">今天</span>}
        </div>
        <div className="min-h-6">{value}</div>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={'添加 ' + date + ' 工时'}
        title={future ? '不能记录未来工时' : '添加工时'}
        disabled={future}
        onPointerEnter={future ? undefined : onPrepareAdd}
        onFocus={onPrepareAdd}
        onClick={() => onAdd(date)}
        className={cn(
          'absolute right-0 top-6 sm:right-2 sm:top-2',
          future
            ? 'disabled:opacity-0 group-hover:disabled:opacity-50'
            : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100',
        )}
      >
        <Plus />
      </Button>
    </td>
  );
}

export function MyMonth({
  tenantId,
  today,
  start,
  onMonth,
  onAdd,
  onPrepareAdd,
}: {
  tenantId: string;
  today: string;
  start: string;
  onMonth: (date: string) => void;
  onAdd: (date: string) => void;
  onPrepareAdd: () => void;
}) {
  const client = useQueryClient();
  const [accessError, setAccessError] = useState<Error | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const { range, dates } = monthDates(start);
  const ranges: DateRange[] = [range];
  const first = dates[0],
    last = dates.at(-1);
  if (first && first < start) ranges.push({ startDate: first, endDate: shiftDate(start, -1) });
  const next = shiftDate(range.endDate, 1);
  if (last && last >= next && next <= today)
    ranges.push({ startDate: next, endDate: last < today ? last : today });
  const periods = ranges.map((period) => myTimeSummaryQuery(tenantId, period));
  const summaries = useQueries({ queries: accessError ? [] : periods });
  const failed = summaries.filter((result) => result.isError);
  const denied = failed.find(({ error }) => isReadAccessFailure(error));
  if (denied && !accessError) {
    setAccessError(denied.error);
    setDetail(null);
  }
  async function reloadAfterAccessError() {
    await Promise.all(
      periods.map(({ queryKey }) => client.resetQueries({ queryKey, exact: true })),
    );
    setAccessError(null);
  }
  function summaryFor(date: string) {
    return summaries[
      ranges.findIndex((period) => date >= period.startDate && date <= period.endDate)
    ];
  }
  const month = summaries[0];
  const summary = month?.isSuccess ? month.data : undefined;
  const current = start === monthStart(today);
  const recorded = summary
    ? Object.values(summary.dailyTotals).filter((value) => hourUnits(value) > 0n).length
    : undefined;
  return (
    <section aria-label="月度投入" className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <TimePeriodPicker mode="month" start={start} today={today} onSelect={onMonth}>
            {`${start.slice(0, 4)} 年 ${Number(start.slice(5, 7))} 月`}
          </TimePeriodPicker>
          <p className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
            月总工时 {summary ? displayHours(summary.totalHours) : '—'} 小时
            <span aria-hidden="true" className="mx-2">
              ·
            </span>
            已记录 {recorded ?? '—'} 天
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="上个月"
            disabled={start === '0001-01-01'}
            onClick={() => onMonth(monthStart(start, -1))}
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={current}
            onClick={() => onMonth(monthStart(today))}
          >
            回到本月
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="下个月"
            disabled={current}
            onClick={() => onMonth(monthStart(start, 1))}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>
      {accessError && <TimeError error={accessError} retry={() => void reloadAfterAccessError()} />}
      {!accessError && failed[0] && (
        <TimeError
          error={failed[0].error}
          retry={() => {
            for (const result of failed) void result.refetch();
          }}
        />
      )}
      <div
        hidden={Boolean(accessError)}
        className="overflow-hidden rounded-xl border bg-background"
      >
        <table
          aria-label="月工时日历"
          aria-busy={summaries.some((result) => result.isPending)}
          className="w-full table-fixed border-separate border-spacing-0"
        >
          <colgroup>
            {Array.from({ length: 7 }, (_, i) => (
              <col key={i} className={i >= 5 ? 'bg-muted/40' : undefined} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {['周一', '周二', '周三', '周四', '周五', '周六', '周日'].map((label) => (
                <th
                  key={label}
                  scope="col"
                  className="h-10 border-b bg-muted/40 px-1.5 text-left text-xs font-bold sm:px-4 sm:text-[13px]"
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="[&_td:not(:last-child)]:border-r [&_tr:not(:last-child)>td]:border-b [&_td]:border-border/65">
            {dates
              .filter((_, i) => i % 7 === 0)
              .map((monday, i) => (
                <tr key={monday}>
                  {dates.slice(i * 7, i * 7 + 7).map((date, weekdayIndex) => {
                    const result = summaryFor(date);
                    if (result?.isPending)
                      return (
                        <td
                          key={date}
                          className="h-24 px-1.5 py-2 align-top sm:h-[clamp(6rem,11vh,8rem)] sm:p-4"
                        >
                          <Skeleton className="h-4 w-6" />
                        </td>
                      );
                    return (
                      <DayCell
                        key={date}
                        date={date}
                        today={today}
                        weekend={weekdayIndex >= 5}
                        outsideMonth={date < start || date > range.endDate}
                        hours={result?.isSuccess ? result.data.dailyTotals[date] : undefined}
                        onDetails={setDetail}
                        onAdd={onAdd}
                        onPrepareAdd={onPrepareAdd}
                      />
                    );
                  })}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <Dialog
        open={detail !== null && summaryFor(detail)?.isSuccess === true}
        onOpenChange={(open) => {
          if (!open) setDetail(null);
        }}
      >
        <DialogContent className="max-h-[85vh] sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>{detail} 工时明细</DialogTitle>
          </DialogHeader>
          {detail && <DayEntries key={detail} date={detail} tenantId={tenantId} />}
        </DialogContent>
      </Dialog>
    </section>
  );
}
