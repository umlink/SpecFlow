import { DataTable, DataTableValue } from '@/components/common/data-table';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router';
import { CalendarDays, Clock3, ListFilter, Users } from 'lucide-react';
import { z } from 'zod';
import { Badge } from '@/components/ui/badge';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';
import { ExportExcelButton } from '@/features/exports/export-excel-button';
import { projectCandidatesQuery } from '@/features/projects';
import { useSession } from '@/lib/auth/session';
import { displayHours, hourUnits, shiftDate } from './calendar';
import { TimeEntriesPanel } from './time-entries-panel';
import { TimeError, TimeLoading } from './time-feedback';
import { TimeRangeFilter } from './time-range-filter';
import { TimeTaskPicker } from './time-task-picker';
import { dateRangeSchema } from './schemas';
import type { TimePolicy, TimeSummary } from './schemas';
import { timePolicyQuery, timeSummaryQuery } from './queries';

function rangeDate(date: string): string {
  return date.slice(5).replace('-', '/');
}

function rangeLabel(range: { startDate: string; endDate: string }): string {
  const startYear = range.startDate.slice(0, 4);
  const endYear = range.endDate.slice(0, 4);
  return `${startYear}年 ${rangeDate(range.startDate)} 至 ${
    startYear !== endYear ? `${endYear}年 ` : ''
  }${rangeDate(range.endDate)}`;
}

function ratioLabel(value: string | null): string {
  return value === null ? '不适用' : `${(Number(value) * 100).toFixed(1)}%`;
}

function deviationLabel(value: string): string {
  const hours = displayHours(value);
  return Number(value) > 0 ? `+${hours}h` : `${hours}h`;
}

type CompositionPart = {
  label: string;
  value: string;
  tone: string;
  note: string;
};

function Composition({ data }: { data: TimeSummary }) {
  const parts: CompositionPart[] = [
    {
      label: '任务投入',
      value: data.interval.taskHours,
      tone: 'bg-primary',
      note: '有效任务与无估算任务',
    },
    {
      label: '非任务投入',
      value: data.interval.nonTaskHours,
      tone: 'bg-chart-4',
      note: '调研、协作等项目投入',
    },
    {
      label: '已取消任务投入',
      value: data.interval.cancelledTaskHours,
      tone: 'bg-muted-foreground/50',
      note: '保留记录，单独统计',
    },
  ];
  const total = parts.reduce((sum, part) => sum + hourUnits(part.value), 0n);
  const widthOf = (value: string) =>
    total === 0n ? 0 : Number((hourUnits(value) * 10000n) / total) / 100;

  return (
    <section aria-labelledby="composition-title" className="rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="composition-title" className="text-base font-semibold">
            投入构成
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">当前区间的实际投入如何分布。</p>
        </div>
        <span className="text-sm font-semibold tabular-nums">
          {displayHours(data.interval.totalHours)}h
        </span>
      </div>
      <div
        className="mt-5 flex h-2 overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={`投入构成：${parts.map((part) => `${part.label}${displayHours(part.value)}小时`).join('，')}`}
      >
        {parts.map((part) => (
          <div
            key={part.label}
            className={part.tone}
            style={{ width: `${widthOf(part.value)}%` }}
            aria-hidden="true"
          />
        ))}
      </div>
      <div className="mt-5 grid gap-4 sm:grid-cols-3">
        {parts.map((part) => (
          <div key={part.label} className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-medium">
              <span className={`size-2 rounded-full ${part.tone}`} aria-hidden="true" />
              <span>{part.label}</span>
            </div>
            <p className="mt-2 text-xl font-semibold tabular-nums">
              {displayHours(part.value)}
              <span className="ml-1 text-xs font-normal text-muted-foreground">h</span>
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{part.note}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function ReferenceCard({ data }: { data: TimeSummary }) {
  return (
    <section aria-labelledby="reference-title" className="rounded-xl border bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="reference-title" className="text-base font-semibold">
            投入参考
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">统一工作制下的投入比例。</p>
        </div>
        <span className="rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">
          仅供参考
        </span>
      </div>
      <div className="mt-5 flex items-end justify-between gap-4">
        <div>
          <p className="text-3xl font-semibold tracking-tight tabular-nums">
            {ratioLabel(data.reference.ratio)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            参考容量 {data.reference.capacityHours}h
          </p>
        </div>
        <div className="text-right text-xs leading-5 text-muted-foreground">
          <p>{data.reference.memberCount} 人</p>
          <p>{data.reference.workdayCount} 个工作日</p>
          <p>{data.reference.standardDailyHours}h / 日</p>
        </div>
      </div>
      <p className="mt-5 border-t pt-3 text-xs text-muted-foreground">
        不含节假日、请假或人员加入退出折算，不用于评价绩效或断言剩余容量。
      </p>
    </section>
  );
}

function CumulativeTable({ data }: { data: TimeSummary }) {
  const active = data.cumulative.active;
  return (
    <section aria-labelledby="cumulative-time-title" className="rounded-xl border bg-card">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b px-5 py-4">
        <div>
          <h2 id="cumulative-time-title" className="text-base font-semibold">
            整个任务累计
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            不受上方日期区间影响，按任务全部历史实际投入计算。
          </p>
        </div>
        <div className="rounded-lg bg-muted/60 px-3 py-2 text-right">
          <p className="text-xs text-muted-foreground">有效任务累计偏差</p>
          <p className="mt-0.5 text-lg font-semibold tabular-nums">
            {active.deviationApplicable ? deviationLabel(active.deviationHours) : '不适用'}
          </p>
        </div>
      </div>
      <div className="overflow-x-auto">
        <DataTable
          label="累计投入明细"
          columns={[
            {
              id: 'column0',
              enableHiding: false,
              header: '统计分类',
              size: 170,
              accessorFn: (row) => row.cells[0],
              cell: DataTableValue,
            },
            {
              id: 'column1',
              header: '任务数',
              size: 240,
              accessorFn: (row) => row.cells[1],
              cell: DataTableValue,
            },
            {
              id: 'column2',
              header: '总估算',
              size: 170,
              accessorFn: (row) => row.cells[2],
              cell: DataTableValue,
            },
            {
              id: 'column3',
              header: '累计实际',
              size: 170,
              accessorFn: (row) => row.cells[3],
              cell: DataTableValue,
            },
            {
              id: 'column4',
              header: '累计偏差',
              size: 170,
              accessorFn: (row) => row.cells[4],
              cell: DataTableValue,
            },
          ]}
          data={(['active', 'cancelled', 'unestimated'] as const).map((key) => {
            const row = data.cumulative[key];
            return {
              id: String(key),
              cells: [
                <>
                  {{ active: '有效任务', cancelled: '已取消任务', unestimated: '无估算任务' }[key]}
                </>,
                <>{row.taskCount}</>,
                <>{displayHours(row.estimateHours)}h</>,
                <>{displayHours(row.actualHours)}h</>,
                <>{row.deviationApplicable ? `${displayHours(row.deviationHours)}h` : '不适用'}</>,
              ],
            };
          })}
          getRowId={(row) => row.id}
          resetKey="累计投入明细"
          storageKey="krflow:table:project-time-page.tsx:0"
          growColumnId="column0"
          bordered
          stickyLastColumn
          rowHeight={44}
          className="h-80 flex-none"
        />
      </div>
    </section>
  );
}

function ProjectTimeContent({
  tenantId,
  projectId,
  policy,
}: {
  tenantId: string;
  projectId: string;
  policy: TimePolicy;
}) {
  const [params, setParams] = useSearchParams();
  const session = useSession();
  const parsed = dateRangeSchema.safeParse({
    startDate: params.get('startDate'),
    endDate: params.get('endDate'),
  });
  const range =
    parsed.success &&
    parsed.data.startDate <= parsed.data.endDate &&
    parsed.data.endDate <= policy.today
      ? parsed.data
      : { startDate: shiftDate(policy.today, -6), endDate: policy.today };
  const requested = params.get('user');
  const requestedTask = params.get('task');
  const taskId = z.uuid().safeParse(requestedTask).success
    ? (requestedTask ?? undefined)
    : undefined;
  const selected =
    requested === 'mine'
      ? 'mine'
      : policy.canManage && z.uuid().safeParse(requested).success
        ? (requested ?? 'all')
        : 'all';
  const memberFilter =
    policy.canManage && selected !== 'all' && selected !== 'mine' ? selected : undefined;
  const userId = selected === 'mine' ? session.user?.id : memberFilter;
  const summary = useQuery(
    timeSummaryQuery(tenantId, projectId, {
      ...range,
      userId,
      taskId,
      groupBy: 'none',
      offset: 0,
      limit: 20,
    }),
  );
  const [memberSearch, setMemberSearch] = useState('');
  const members = useQuery(
    projectCandidatesQuery(tenantId, projectId, memberSearch, policy.canManage),
  );
  const change = (values: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(values)) next.set(key, value);
    setParams(next);
  };
  const selectedMemberName =
    selected !== 'all' && selected !== 'mine'
      ? (members.data?.items.find((item) => item.userId === selected)?.displayName ?? '所选成员')
      : null;
  const scopeLabel =
    selected === 'all' ? '项目整体' : selected === 'mine' ? '仅本人' : selectedMemberName;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-muted-foreground">项目 / 工时分析</p>
          <h1 className="mt-1 text-[18px] leading-8 font-semibold tracking-tight">项目工时</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            先确定统计口径，再查看投入结构与任务偏差。
          </p>
        </div>
        <ExportExcelButton
          tenantId={tenantId}
          projectId={projectId}
          kind="time-entries"
          label="导出工时 Excel"
          range={range}
        />
      </header>

      <section aria-labelledby="scope-title" className="rounded-xl border bg-card shadow-sm">
        <div className="grid gap-4 border-b p-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
          <div className="flex min-w-0 items-start gap-3">
            <CalendarDays
              className="mt-0.5 size-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <div>
              <h2 id="scope-title" className="text-sm font-semibold">
                统计区间
              </h2>
              <p className="mt-1 text-base font-semibold">{rangeLabel(range)}</p>
              <p className="mt-1 text-xs text-muted-foreground">按工作日期统计，最多查看到今天。</p>
            </div>
            {range.endDate === policy.today && <Badge variant="secondary">截至今天</Badge>}
          </div>
          <TimeRangeFilter
            key={JSON.stringify(range)}
            range={range}
            today={policy.today}
            className="w-full lg:w-[360px]"
            onApply={(value) => change(value)}
          />
        </div>
        <FieldGroup className="grid gap-4 p-4 md:grid-cols-2 xl:grid-cols-3">
          <Field>
            <FieldLabel htmlFor="time-member-filter">统计成员</FieldLabel>
            <Select value={selected} onValueChange={(value) => change({ user: value ?? 'all' })}>
              <SelectTrigger id="time-member-filter" aria-label="工时成员筛选">
                <SelectValue>{scopeLabel}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">项目整体</SelectItem>
                <SelectItem value="mine">仅本人</SelectItem>
                {policy.canManage &&
                  members.data?.items.map((item) => (
                    <SelectItem key={item.userId} value={item.userId}>
                      {item.displayName}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </Field>
          {policy.canManage && (
            <Field>
              <FieldLabel htmlFor="time-member-search">查找成员</FieldLabel>
              <Input
                id="time-member-search"
                value={memberSearch}
                onChange={(event) => setMemberSearch(event.target.value)}
                placeholder="按姓名或账号查找"
              />
            </Field>
          )}
          <TimeTaskPicker
            tenantId={tenantId}
            projectId={projectId}
            value={taskId ?? 'all'}
            emptyValue="all"
            emptyLabel="全部任务及非任务投入"
            onChange={(value) => change({ task: value })}
          />
        </FieldGroup>
        <div className="flex flex-wrap items-center gap-2 border-t bg-muted/20 px-4 py-3 text-xs text-muted-foreground">
          <span>当前口径</span>
          <Badge variant="secondary">{scopeLabel}</Badge>
          <Badge variant="secondary">{taskId ? '已筛选任务' : '全部任务及非任务投入'}</Badge>
          <span className="ml-auto">项目整体统计不展开他人备注。</span>
        </div>
      </section>

      {summary.isPending ? (
        <TimeLoading />
      ) : summary.isError ? (
        <TimeError error={summary.error} retry={() => void summary.refetch()} />
      ) : (
        <>
          <section aria-label="项目工时关键指标" className="rounded-xl border bg-card">
            <div className="grid divide-y sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              <div className="p-5 sm:pr-6">
                <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                  <Clock3 className="size-4" aria-hidden="true" />
                  区间实际投入
                </div>
                <p className="mt-3 text-3xl font-semibold tracking-tight tabular-nums">
                  {displayHours(summary.data.interval.totalHours)}
                  <span className="ml-1 text-sm font-normal text-muted-foreground">小时</span>
                </p>
                <p className="mt-1 text-xs text-muted-foreground">所选日期范围内的全部实际投入</p>
              </div>
              <div className="p-5 sm:px-6">
                <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                  <ListFilter className="size-4" aria-hidden="true" />
                  有效任务累计偏差
                </div>
                <p className="mt-3 text-3xl font-semibold tracking-tight tabular-nums">
                  {summary.data.cumulative.active.deviationApplicable
                    ? deviationLabel(summary.data.cumulative.active.deviationHours)
                    : '不适用'}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  实际 {displayHours(summary.data.cumulative.active.actualHours)}h / 估算{' '}
                  {displayHours(summary.data.cumulative.active.estimateHours)}h
                </p>
              </div>
              <div className="p-5 sm:pl-6">
                <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                  <Users className="size-4" aria-hidden="true" />
                  投入参考比例
                </div>
                <p className="mt-3 text-3xl font-semibold tracking-tight tabular-nums">
                  {ratioLabel(summary.data.reference.ratio)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  参考容量 {summary.data.reference.capacityHours}h ·{' '}
                  {summary.data.reference.memberCount} 人
                </p>
              </div>
            </div>
          </section>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(320px,0.8fr)]">
            <Composition data={summary.data} />
            <ReferenceCard data={summary.data} />
          </div>
          <CumulativeTable data={summary.data} />
        </>
      )}

      <section aria-label="项目工时明细" className="min-w-0 flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">工时记录</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {policy.canManage && selected === 'all'
                ? '项目成员的逐条记录，可继续新增、编辑或删除。'
                : '仅展示本人或所选成员明细；项目整体统计不代表获准查看其他成员备注。'}
            </p>
          </div>
        </div>
        {session.user && (
          <TimeEntriesPanel
            key={`${JSON.stringify(range)}:${selected}:${taskId}`}
            tenantId={tenantId}
            projectId={projectId}
            policy={policy}
            range={range}
            taskId={taskId}
            userId={policy.canManage ? userId : session.user.id}
          />
        )}
      </section>
    </div>
  );
}

export function ProjectTimePage() {
  const { tenantId = '', projectId = '' } = useParams();
  const policy = useQuery(timePolicyQuery(tenantId, projectId));
  if (policy.isPending) return <TimeLoading />;
  if (policy.isError) return <TimeError error={policy.error} retry={() => void policy.refetch()} />;
  return (
    <ProjectTimeContent
      key={`${tenantId}:${projectId}`}
      tenantId={tenantId}
      projectId={projectId}
      policy={policy.data}
    />
  );
}
