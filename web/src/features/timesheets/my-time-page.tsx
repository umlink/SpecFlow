import { FeedbackDialog } from '@/components/common/error-dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router';
import { z } from 'zod';
import { TimePeriodPicker } from './time-period-picker';
import { MyMonth } from './my-time-month-view';
import {
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Plus,
  List,
  Table2,
} from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { projectsQuery } from '@/features/projects';
import { useSession } from '@/lib/auth/session';
import { displayHours, hourUnits, shiftDate, weekStart } from './calendar';
import { myTimeRowsQuery, myTimeSummaryQuery, timePolicyQuery } from './queries';
import { TimeEntriesPanel } from './time-entries-panel';
import { TimeEntryDialog } from './time-entry-dialog';
import { TimeError, TimeLoading } from './time-feedback';
import type { DateRange, TimePolicy } from './schemas';
import { DailyTimeOverview, TimeWeekTable, TimeWorkList, shortTimeDate } from './my-time-week-view';
import type { TimeWorkRow } from './my-time-week-view';

function ProjectRecorder({
  tenantId,
  date,
  onClose,
}: {
  tenantId: string;
  date: string;
  onClose: () => void;
}) {
  const [open, setOpen] = useState(true);
  const [offset, setOffset] = useState(0);
  const [projectId, setProjectId] = useState<string | null>(null);
  const projects = useQuery({ ...projectsQuery(tenantId, 'active', offset, 20), enabled: open });
  const policy = useQuery({
    ...timePolicyQuery(tenantId, projectId ?? undefined),
    enabled: projectId !== null,
  });
  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>这笔工时记在哪个项目？</DialogTitle>
            <DialogDescription>选择项目后，可以关联任务，也可以记录非任务投入。</DialogDescription>
          </DialogHeader>
          {projects.isPending ? (
            <TimeLoading />
          ) : projects.isError ? (
            <TimeError error={projects.error} retry={() => void projects.refetch()} />
          ) : (
            <>
              <ScrollArea className="max-h-80 rounded-lg border" contentClassName="divide-y p-1">
                {projects.data.items.length ? (
                  projects.data.items.map((project) => (
                    <button
                      type="button"
                      key={project.id}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                      onClick={() => {
                        setProjectId(project.id);
                        setOpen(false);
                      }}
                    >
                      <span className="min-w-0 break-words font-medium">{project.name}</span>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                    </button>
                  ))
                ) : (
                  <p className="p-6 text-sm text-muted-foreground">
                    暂无可录入的项目，请先加入一个进行中的项目。
                  </p>
                )}
              </ScrollArea>
              {projects.data.total > 20 && (
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>共 {projects.data.total} 个项目</span>
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={offset === 0}
                      onClick={() => setOffset(Math.max(0, offset - 20))}
                    >
                      上一页项目
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={offset + 20 >= projects.data.total}
                      onClick={() => setOffset(offset + 20)}
                    >
                      下一页项目
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
      {projectId && (policy.isPending || policy.isError) && (
        <Dialog
          open
          onOpenChange={(next) => {
            if (!next) onClose();
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>记录工时</DialogTitle>
              <DialogDescription>正在读取项目的录入规则。</DialogDescription>
            </DialogHeader>
            {policy.isError ? (
              <TimeError error={policy.error} retry={() => void policy.refetch()} />
            ) : (
              <TimeLoading />
            )}
          </DialogContent>
        </Dialog>
      )}
      {projectId && policy.data && !policy.isError && (
        <TimeEntryDialog
          key={projectId}
          tenantId={tenantId}
          projectId={projectId}
          policy={policy.data}
          defaultOpen
          hideTrigger
          date={date}
          onClose={onClose}
        />
      )}
    </>
  );
}

type TimeDetailTarget = {
  projectId: string;
  taskId: string | null;
  title: string;
  projectName: string;
  range: DateRange;
};
function WorkDetails({ tenantId, target }: { tenantId: string; target: TimeDetailTarget }) {
  const policy = useQuery(timePolicyQuery(tenantId, target.projectId));
  const session = useSession();
  if (policy.isPending || !session.user) return <TimeLoading />;
  if (policy.isError) return <TimeError error={policy.error} retry={() => void policy.refetch()} />;
  return (
    <TimeEntriesPanel
      tenantId={tenantId}
      projectId={target.projectId}
      policy={policy.data}
      range={target.range}
      taskId={target.taskId}
      userId={session.user.id}
    />
  );
}
function WorkRecordsLoading() {
  return (
    <div
      role="status"
      aria-label="正在加载工作记录"
      className="divide-y overflow-hidden rounded-xl border"
    >
      <div aria-hidden="true" className="bg-muted/25 px-5 py-3">
        <Skeleton className="h-4 w-28" />
      </div>
      {Array.from({ length: 3 }, (_, index) => (
        <div
          key={index}
          aria-hidden="true"
          className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4 sm:flex-nowrap"
        >
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-44 max-w-full" />
            <Skeleton className="h-3 w-28 max-w-full" />
          </div>
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-7 w-16" />
        </div>
      ))}
    </div>
  );
}

function MyTimeLoading() {
  return (
    <div className="flex flex-col gap-7" aria-busy="true">
      <header className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <h1 className="text-[18px] leading-8 font-semibold tracking-tight">我的工时</h1>
          <p className="text-sm text-muted-foreground">查看每天的投入，管理任务与非任务工时。</p>
        </div>
        <Skeleton className="h-8 w-24 shrink-0" aria-hidden="true" />
      </header>
      <section className="space-y-6 border-b pb-6" aria-hidden="true">
        <div className="flex flex-wrap justify-between gap-3">
          <Skeleton className="h-7 w-44" />
          <Skeleton className="h-7 w-36" />
        </div>
        <div className="grid grid-cols-3 divide-x">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="space-y-2 px-3 first:pl-0 sm:px-6">
              <Skeleton className="h-4 w-20 max-w-full" />
              <Skeleton className="h-9 w-14 max-w-full" />
              <Skeleton className="h-4 w-28 max-w-full" />
            </div>
          ))}
        </div>
        <div className="space-y-4 border-t pt-6">
          <Skeleton className="h-5 w-20" />
          <div className="grid grid-cols-7 gap-2 sm:gap-4">
            {Array.from({ length: 7 }, (_, index) => (
              <div key={index} className="min-w-0 space-y-3 rounded-lg px-1.5 py-3 sm:px-4">
                <Skeleton className="h-4 w-10 max-w-full" />
                <Skeleton className="h-7 w-8 max-w-full" />
                <Skeleton className="h-14 w-full" />
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className="space-y-4">
        <div aria-hidden="true" className="flex items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold">工作记录</h2>
            <Skeleton className="h-4 w-44 max-w-full" />
          </div>
          <Skeleton className="h-8 w-28" />
        </div>
        <WorkRecordsLoading />
      </section>
    </div>
  );
}

function WeekMetric({
  label,
  value,
  pending,
  caption,
}: {
  label: string;
  value: string;
  pending: boolean;
  caption: string;
}) {
  return (
    <div className="px-3 first:pl-0 last:pr-0 sm:px-6">
      <p className="text-[13px] font-semibold text-foreground">{label}</p>
      <div className="mt-2 text-3xl font-semibold tracking-tight tabular-nums">
        {pending ? (
          <Skeleton className="h-9 w-14 max-w-full" />
        ) : (
          <>
            {value}
            <span className="ml-1.5 text-xs font-normal tracking-normal text-muted-foreground">
              小时
            </span>
          </>
        )}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{caption}</p>
    </div>
  );
}

function MyWeek({ tenantId, policy }: { tenantId: string; policy: TimePolicy }) {
  const [params, setParams] = useSearchParams();
  const parsed = z.iso.date().safeParse(params.get('week'));
  const start =
    parsed.success && parsed.data <= policy.today
      ? weekStart(parsed.data)
      : weekStart(policy.today);
  const rawOffset = Number(params.get('offset'));
  const offset = Number.isSafeInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;
  const range = { startDate: start, endDate: shiftDate(start, 6) };
  const rows = useQuery(myTimeRowsQuery(tenantId, range, offset));
  const summary = useQuery(myTimeSummaryQuery(tenantId, range));
  const previous = useQuery(
    myTimeSummaryQuery(tenantId, {
      startDate: shiftDate(start, -7),
      endDate: shiftDate(start, -1),
    }),
  );
  const [detail, setDetail] = useState<TimeDetailTarget | null>(null);
  const [view, setView] = useState<'records' | 'grid'>('records');
  function week(value: string): void {
    setDetail(null);
    setParams({ week: value });
  }
  const dates = Array.from({ length: 7 }, (_, index) => shiftDate(start, index));
  const total = summary.data?.totalHours;
  const average = total === undefined ? null : Number(hourUnits(total)) / 100 / 7;
  const delta =
    total !== undefined && previous.data
      ? Number(hourUnits(total) - hourUnits(previous.data.totalHours)) / 100
      : null;

  const currentWeek = start === weekStart(policy.today);
  function openDetails(row: TimeWorkRow, date?: string): void {
    setDetail({
      projectId: row.projectId,
      taskId: row.taskId,
      title: row.taskTitle ?? '非任务工时',
      projectName: row.projectName,
      range: date ? { startDate: date, endDate: date } : range,
    });
  }
  return (
    <div className="flex flex-col gap-7">
      {previous.isError && (
        <>
          <FeedbackDialog
            title="上一周数据暂不可用"
            message="请重新加载上一周投入数据。"
            eventKey={previous.error}
          />
          <Button variant="secondary" onClick={() => void previous.refetch()}>
            重新加载上一周数据
          </Button>
        </>
      )}
      <section aria-label="本周投入概览" className="space-y-6 border-b pb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <TimePeriodPicker mode="week" start={start} today={policy.today} onSelect={week}>
              {`${start.slice(0, 4)}年 ${shortTimeDate(start)} 至 ${start.slice(0, 4) === range.endDate.slice(0, 4) ? '' : range.endDate.slice(0, 4) + '年 '}${shortTimeDate(range.endDate)}`}
            </TimePeriodPicker>
            {currentWeek && (
              <span className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                本周
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="上一周"
              onClick={() => week(shiftDate(start, -7))}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={currentWeek}
              onClick={() => week(weekStart(policy.today))}
            >
              回到本周
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="下一周"
              disabled={shiftDate(start, 7) > policy.today}
              onClick={() => week(shiftDate(start, 7))}
            >
              <ChevronRight />
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-3 divide-x">
          <WeekMetric
            label="周总工时"
            value={total === undefined ? '—' : displayHours(total)}
            pending={summary.isPending}
            caption="跨项目的实际投入"
          />
          <WeekMetric
            label="日均投入"
            value={average === null ? '—' : average.toFixed(2)}
            pending={summary.isPending}
            caption="周总工时 ÷ 7 个自然日"
          />
          <WeekMetric
            label="较前一周"
            value={
              delta === null
                ? '—'
                : `${delta > 0 ? '+' : ''}${Number.isInteger(delta) ? delta : delta.toFixed(2)}`
            }
            pending={summary.isPending || previous.isPending}
            caption="投入变化，仅供记录参考"
          />
        </div>
        <DailyTimeOverview
          dates={dates}
          today={policy.today}
          totals={summary.data?.dailyTotals}
          unavailable={summary.isError}
        />
      </section>
      <section className="min-w-0 space-y-4" aria-label="本周工作记录">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-baseline gap-2">
              <h2 className="text-sm font-semibold">工作记录</h2>
              {rows.data && (
                <span className="text-xs text-muted-foreground">{rows.data.totalRows} 项工作</span>
              )}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              点日期查看当日记录，点明细查看这项工作的整周投入。
            </p>
          </div>
          <div role="group" aria-label="工时展示方式" className="flex rounded-lg border p-0.5">
            <Button
              size="sm"
              variant={view === 'records' ? 'secondary' : 'ghost'}
              aria-pressed={view === 'records'}
              className="aria-pressed:bg-theme-emphasis/10 aria-pressed:text-theme-emphasis"
              onClick={() => setView('records')}
            >
              <List className="size-3.5" />
              记录
            </Button>
            <Button
              size="sm"
              variant={view === 'grid' ? 'secondary' : 'ghost'}
              aria-pressed={view === 'grid'}
              className="aria-pressed:bg-theme-emphasis/10 aria-pressed:text-theme-emphasis"
              onClick={() => setView('grid')}
            >
              <Table2 className="size-3.5" />
              周表
            </Button>
          </div>
        </div>
        {rows.isPending ? (
          view === 'grid' ? (
            <TimeWeekTable isLoading dates={dates} today={policy.today} onDay={openDetails} />
          ) : (
            <WorkRecordsLoading />
          )
        ) : rows.isError ? (
          <TimeError error={rows.error} retry={() => void rows.refetch()} />
        ) : (
          <>
            {rows.data.rows.length ? (
              <div
                className={
                  view === 'records'
                    ? 'min-w-0 overflow-hidden rounded-xl border'
                    : 'min-w-0 overflow-hidden'
                }
              >
                {view === 'records' ? (
                  <TimeWorkList
                    rows={rows.data.rows}
                    dates={dates}
                    today={policy.today}
                    onDay={openDetails}
                    onWeek={(row) => openDetails(row)}
                  />
                ) : summary.isPending ? (
                  <TimeWeekTable isLoading dates={dates} today={policy.today} onDay={openDetails} />
                ) : summary.isError ? (
                  <TimeError error={summary.error} retry={() => void summary.refetch()} />
                ) : (
                  <TimeWeekTable
                    data={{
                      dateRange: rows.data.dateRange,
                      timezone: policy.timezone,
                      rows: rows.data.rows,
                      totalRows: rows.data.totalRows,
                      offset: rows.data.offset,
                      limit: rows.data.limit,
                      dailyTotals: summary.data.dailyTotals,
                      totalHours: summary.data.totalHours,
                    }}
                    dates={dates}
                    today={policy.today}
                    onDay={openDetails}
                  />
                )}
              </div>
            ) : (
              <Empty className="min-h-52 rounded-xl border">
                <EmptyHeader>
                  <EmptyTitle>这一周还没有工时记录</EmptyTitle>
                  <EmptyDescription>
                    点击右上角“记录工时”，选择项目，记下任务、会议或调研等实际投入。
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
            <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
              <span>
                {rows.data.rows.length
                  ? `第 ${offset + 1}–${offset + rows.data.rows.length} 项，共 ${rows.data.totalRows} 项工作`
                  : '暂无工作记录'}
              </span>
              {rows.data.totalRows > 20 && (
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={offset === 0}
                    onClick={() =>
                      setParams({ week: start, offset: String(Math.max(0, offset - 20)) })
                    }
                  >
                    上一页
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={offset + 20 >= rows.data.totalRows}
                    onClick={() => setParams({ week: start, offset: String(offset + 20) })}
                  >
                    下一页
                  </Button>
                </div>
              )}
            </div>
          </>
        )}
      </section>
      <Dialog
        open={detail !== null}
        onOpenChange={(open) => {
          if (!open) setDetail(null);
        }}
      >
        <DialogContent className="max-h-[85vh] sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>{detail?.title}</DialogTitle>
            <DialogDescription>
              {detail?.projectName} ·{' '}
              {detail &&
                (detail.range.startDate === detail.range.endDate
                  ? detail.range.startDate
                  : `${detail.range.startDate} 至 ${detail.range.endDate}`)}
              ；逐条维护，合计自动更新。
            </DialogDescription>
          </DialogHeader>
          {detail && (
            <WorkDetails key={JSON.stringify(detail)} tenantId={tenantId} target={detail} />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
function PersonalTime({ tenantId, policy }: { tenantId: string; policy: TimePolicy }) {
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  function prepareRecorder() {
    void queryClient.prefetchQuery(projectsQuery(tenantId, 'active', 0, 20));
  }
  const [recordDate, setRecordDate] = useState<string | null>(null);
  const isMonth = params.has('month');
  const raw = params.get('month') + '-01';
  const current = policy.today.slice(0, 7);
  const month =
    z.iso.date().safeParse(raw).success && raw <= policy.today && raw >= '0001-01-01'
      ? raw.slice(0, 7)
      : current;
  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <h1 className="text-[18px] leading-8 font-semibold tracking-tight">我的工时</h1>
          <p className="text-sm text-muted-foreground">查看每天的投入，管理任务与非任务工时。</p>
        </div>
        <Button
          onPointerEnter={prepareRecorder}
          onFocus={prepareRecorder}
          onClick={() => setRecordDate(policy.today)}
        >
          <Plus data-icon="inline-start" />
          记录工时
        </Button>
      </header>
      <Tabs
        value={isMonth ? 'month' : 'week'}
        className="gap-5"
        onValueChange={(value) => {
          if (value === 'week') {
            setParams({ week: month === current ? policy.today : month + '-01' });
            return;
          }
          const week = params.get('week');
          setParams({
            month:
              week && z.iso.date().safeParse(week).success && week <= policy.today
                ? week.slice(0, 7)
                : current,
          });
        }}
      >
        <TabsList aria-label="工时视图">
          <TabsTrigger value="week" className="px-3">
            <CalendarRange aria-hidden="true" />
            周视图
          </TabsTrigger>
          <TabsTrigger value="month" className="px-3">
            <CalendarDays aria-hidden="true" />
            月视图
          </TabsTrigger>
        </TabsList>
        <TabsContent value="week">
          <MyWeek tenantId={tenantId} policy={policy} />
        </TabsContent>
        <TabsContent value="month">
          <MyMonth
            key={month}
            tenantId={tenantId}
            today={policy.today}
            start={month + '-01'}
            onMonth={(value) => setParams({ month: value.slice(0, 7) })}
            onAdd={setRecordDate}
            onPrepareAdd={prepareRecorder}
          />
        </TabsContent>
      </Tabs>
      {recordDate && (
        <ProjectRecorder
          tenantId={tenantId}
          date={recordDate}
          onClose={() => setRecordDate(null)}
        />
      )}
    </div>
  );
}
export function MyTimePage() {
  const { tenantId = '' } = useParams();
  const policy = useQuery(timePolicyQuery(tenantId));
  if (policy.isPending) return <MyTimeLoading />;
  if (policy.isError) return <TimeError error={policy.error} retry={() => void policy.refetch()} />;
  return <PersonalTime key={tenantId} tenantId={tenantId} policy={policy.data} />;
}
