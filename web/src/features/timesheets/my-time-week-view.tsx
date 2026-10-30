import { ArrowUpRight, BriefcaseBusiness, ChevronRight, ListTodo } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { displayHours, hourUnits } from './calendar';
import type { MyTime } from './schemas';

export type TimeWorkRow = MyTime['rows'][number];
const weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
export const shortTimeDate = (date: string) => date.slice(5).replace('-', '/');

export function DailyTimeOverview({
  dates,
  today,
  totals,
  unavailable = false,
}: {
  dates: string[];
  today: string;
  totals?: MyTime['dailyTotals'];
  unavailable?: boolean;
}) {
  const values = dates.map((date) => hourUnits(totals?.[date] ?? '0.00'));
  const peak = values.reduce((max, value) => (value > max ? value : max), 1n);
  return (
    <section aria-label="每日投入" className="space-y-4 border-t pt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium">每日投入</h2>
        <span className="text-xs text-muted-foreground">跨项目汇总 · 小时</span>
      </div>
      <div className="grid grid-cols-7 gap-2 sm:gap-4">
        {dates.map((date, index) => {
          const value = values[index] ?? 0n;
          const future = date > today,
            current = date === today;
          const height = Number((value * 100n) / peak);
          return (
            <div
              key={date}
              aria-label={`${date} ${totals ? `${displayHours(totals[date] ?? '0.00')}小时` : unavailable ? '暂不可用' : '加载中'}`}
              className={cn(
                'min-w-0 rounded-lg border border-transparent px-1.5 py-3 sm:px-4',
                current && 'border-border bg-muted/30',
              )}
            >
              <div className="flex flex-col items-center gap-0.5 text-xs sm:flex-row sm:justify-between">
                <span className={cn('font-semibold', future && 'text-muted-foreground')}>
                  {weekdays[index]}
                </span>
                <span className="text-muted-foreground">
                  {current ? '今天' : shortTimeDate(date)}
                </span>
              </div>
              <div className="mt-3 text-center text-lg font-semibold tabular-nums sm:text-left sm:text-2xl">
                {totals ? (
                  value > 0n ? (
                    displayHours(totals[date] ?? '0.00')
                  ) : (
                    <span className="text-muted-foreground/50">0</span>
                  )
                ) : unavailable ? (
                  '—'
                ) : (
                  '…'
                )}
              </div>
              <div className="mt-3 flex h-14 items-end" aria-hidden="true">
                <div
                  className={cn(
                    'w-full rounded-t-sm',
                    value === 0n
                      ? 'bg-border/70'
                      : value >= 800n
                        ? 'bg-emerald-500'
                        : 'bg-amber-400',
                  )}
                  style={{ height: value > 0n ? `${Math.max(height, 5)}%` : '2px' }}
                />
              </div>
              <div className="mt-2 truncate text-center text-xs text-muted-foreground sm:text-left">
                {!totals
                  ? unavailable
                    ? '暂不可用'
                    : '加载中'
                  : future
                    ? '未到日期'
                    : value > 0n
                      ? '已记录'
                      : '未记录'}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function TimeWorkList({
  rows,
  dates,
  today,
  onDay,
  onWeek,
}: {
  rows: TimeWorkRow[];
  dates: string[];
  today: string;
  onDay: (row: TimeWorkRow, date: string) => void;
  onWeek: (row: TimeWorkRow) => void;
}) {
  const projects = new Map<string, { name: string; archived: boolean; rows: TimeWorkRow[] }>();
  for (const row of rows) {
    const existing = projects.get(row.projectId);
    if (existing) existing.rows.push(row);
    else
      projects.set(row.projectId, {
        name: row.projectName,
        archived: row.projectArchived,
        rows: [row],
      });
  }
  return (
    <div className="divide-y">
      {[...projects].map(([id, project]) => (
        <section key={id} aria-label={`${project.name}的工时`}>
          <div className="flex min-w-0 items-center gap-2 border-b bg-muted/25 px-5 py-3">
            <BriefcaseBusiness className="size-4 shrink-0 text-muted-foreground" />
            <h3 className="min-w-0 break-words text-sm font-medium">{project.name}</h3>
            {project.archived && (
              <span className="shrink-0 rounded border px-1.5 py-0.5 text-xs text-muted-foreground">
                已归档 · 只读
              </span>
            )}
          </div>
          <div className="divide-y">
            {project.rows.map((row) => (
              <article
                key={row.taskId ?? 'non-task'}
                className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4 sm:flex-nowrap"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border text-muted-foreground">
                    {row.taskId ? (
                      <ListTodo className="size-4" />
                    ) : (
                      <BriefcaseBusiness className="size-4" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="break-words text-sm font-medium">
                      {row.taskTitle ?? '非任务工时'}
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {row.taskCode ?? '会议、沟通、调研等项目投入'}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {dates
                        .filter((date) => hourUnits(row.hoursByDate[date] ?? '0.00') > 0n)
                        .map((date) => (
                          <button
                            key={date}
                            type="button"
                            disabled={date > today}
                            onClick={() => onDay(row, date)}
                            aria-label={`${row.taskTitle ?? '非任务工时'} ${date} ${row.hoursByDate[date] ?? '0.00'}小时`}
                            className="inline-flex items-center gap-2 rounded-md border px-2 py-1 text-xs transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
                          >
                            <span className="text-muted-foreground">
                              {shortTimeDate(date)} {weekdays[dates.indexOf(date)]}
                            </span>
                            <span className="font-medium tabular-nums">
                              {displayHours(row.hoursByDate[date] ?? '0.00')}h
                            </span>
                            <ChevronRight className="size-3 text-muted-foreground" />
                          </button>
                        ))}
                    </div>
                  </div>
                </div>
                <div className="ml-11 flex shrink-0 items-center gap-4 sm:ml-0">
                  <div className="min-w-16 text-right">
                    <div className="text-xl font-semibold tabular-nums">
                      {displayHours(row.totalHours)}
                      <span className="ml-1 text-xs font-normal text-muted-foreground">小时</span>
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">本周累计</div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onWeek(row)}
                    aria-label={`查看${row.taskTitle ?? '非任务工时'}本周明细`}
                  >
                    明细
                    <ArrowUpRight className="size-3.5" />
                  </Button>
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function TimeWeekTable({
  data,
  dates,
  today,
  onDay,
}: {
  data: MyTime;
  dates: string[];
  today: string;
  onDay: (row: TimeWorkRow, date: string) => void;
}) {
  return (
    <Table className="min-w-[760px]">
      <TableHeader>
        <TableRow>
          <TableHead className="w-64 pl-5">工作 / 项目</TableHead>
          {dates.map((date, index) => (
            <TableHead key={date} className={cn('text-center', date === today && 'bg-muted/50')}>
              <span className="block">{weekdays[index]}</span>
              <span className="text-xs font-normal text-muted-foreground">
                {shortTimeDate(date)}
              </span>
            </TableHead>
          ))}
          <TableHead className="pr-5 text-right">合计</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.rows.map((row) => (
          <TableRow key={`${row.projectId}:${row.taskId}`}>
            <TableCell className="max-w-64 whitespace-normal pl-5">
              <div className="break-words font-medium">{row.taskTitle ?? '非任务工时'}</div>
              <div className="mt-1 text-xs text-muted-foreground">
                {row.projectName}
                {row.taskCode && ` · ${row.taskCode}`}
                {row.projectArchived && ' · 已归档'}
              </div>
            </TableCell>
            {dates.map((date) => (
              <TableCell
                key={date}
                className={cn('px-1 text-center', date === today && 'bg-muted/30')}
              >
                <Button
                  variant="ghost"
                  size="sm"
                  className={cn(
                    'w-full tabular-nums',
                    hourUnits(row.hoursByDate[date] ?? '0.00') === 0n &&
                      'font-normal text-muted-foreground/50',
                  )}
                  disabled={date > today}
                  aria-label={`${row.taskTitle ?? '非任务工时'} ${date} ${row.hoursByDate[date] ?? '0.00'}小时`}
                  onClick={() => onDay(row, date)}
                >
                  {displayHours(row.hoursByDate[date] ?? '0.00')}
                </Button>
              </TableCell>
            ))}
            <TableCell className="pr-5 text-right font-medium tabular-nums">
              {displayHours(row.totalHours)}h
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell className="pl-5">跨项目合计</TableCell>
          {dates.map((date) => (
            <TableCell key={date} className="text-center tabular-nums">
              {displayHours(data.dailyTotals[date] ?? '0.00')}
            </TableCell>
          ))}
          <TableCell className="pr-5 text-right tabular-nums">
            {displayHours(data.totalHours)}h
          </TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  );
}
