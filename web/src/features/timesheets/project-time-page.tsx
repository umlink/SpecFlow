import { FeedbackDialog } from '@/components/common/error-dialog';
import { useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router';
import { CalendarRange, RotateCcw } from 'lucide-react';
import { z } from 'zod';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ExportExcelButton } from '@/features/exports/export-excel-button';
import { projectCandidatesQuery } from '@/features/projects';
import { useSession } from '@/lib/auth/session';
import { displayHours, shiftDate } from './calendar';
import { ProjectTimeAnalysis } from './project-time-analysis';
import { TimeEntriesTable } from './time-entries-table';
import { TimeEntryDialog } from './time-entry-dialog';
import { TimeError, TimeLoading } from './time-feedback';
import { TimeMemberFilter } from './time-member-filter';
import { TimeRangePresets } from './time-range-presets';
import { TimeTaskFilter } from './time-task-filter';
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

function asOfLabel(value: string, timezone: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: timezone,
    }).format(date);
  } catch {
    return '—';
  }
}

function Metric({ label, value, caption }: { label: string; value: string; caption: string }) {
  return (
    <div className="min-w-0 p-4">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{caption}</p>
    </div>
  );
}

function SummaryStrip({
  data,
  pending,
  failed,
  feedbackKey,
  retry,
  range,
  policy,
}: {
  data?: TimeSummary;
  pending: boolean;
  failed: boolean;
  feedbackKey: unknown;
  retry: () => void;
  range: { startDate: string; endDate: string };
  policy: TimePolicy;
}) {
  const placeholder = pending ? '…' : '—';
  const cancelled = data ? displayHours(data.interval.cancelledTaskHours) !== '0' : false;
  const totalValue = data ? `${displayHours(data.interval.totalHours)} 小时` : placeholder;
  const intervalCaption = data
    ? `任务 ${displayHours(data.interval.taskHours)}h · 非任务 ${displayHours(
        data.interval.nonTaskHours,
      )}h${cancelled ? ` · 已取消 ${displayHours(data.interval.cancelledTaskHours)}h` : ''}`
    : pending
      ? '正在汇总…'
      : '汇总暂不可用，明细仍可查看';
  const deviationValue = data
    ? data.cumulative.active.deviationApplicable
      ? `${Number(data.cumulative.active.deviationHours) > 0 ? '+' : ''}${displayHours(
          data.cumulative.active.deviationHours,
        )} 小时`
      : '不适用'
    : placeholder;
  const deviationCaption = data
    ? `实际 ${displayHours(data.cumulative.active.actualHours)}h / 估算 ${displayHours(
        data.cumulative.active.estimateHours,
      )}h`
    : '整个任务历史，不受区间影响';
  const ratioValue = data
    ? data.reference.ratio === null
      ? '不适用'
      : `${(Number(data.reference.ratio) * 100).toFixed(1)}%`
    : placeholder;
  const ratioCaption = data
    ? `参考容量 ${data.reference.capacityHours}h · ${data.reference.memberCount} 人 · ${data.reference.workdayCount} 个工作日`
    : '统一工作制下的参考容量';
  return (
    <section aria-label="工时概览" className="shrink-0 overflow-hidden rounded-xl border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
          <CalendarRange className="size-4 text-muted-foreground" aria-hidden="true" />
          <span>{rangeLabel(range)}</span>
          {range.endDate === policy.today && <Badge variant="secondary">截至今天</Badge>}
        </div>
        <p className="text-xs text-muted-foreground">
          按工作日期统计 · 时区 {policy.timezone}
          {policy.canManage ? '' : ' · 明细仅显示本人记录'}
          {data && !failed ? ` · 数据截至 ${asOfLabel(data.statsAsOf, policy.timezone)}` : ''}
        </p>
      </div>
      <div className="grid divide-y sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <Metric label="区间实际投入" value={totalValue} caption={intervalCaption} />
        <Metric label="有效任务累计偏差" value={deviationValue} caption={deviationCaption} />
        <Metric label="投入参考比例" value={ratioValue} caption={ratioCaption} />
      </div>
      {failed && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-destructive/5 px-4 py-2 text-xs">
          <FeedbackDialog
            title="投入汇总加载失败"
            message="当前仍可查看和编辑明细。"
            eventKey={feedbackKey}
          />
          <Button type="button" size="sm" variant="secondary" onClick={retry}>
            重试汇总
          </Button>
        </div>
      )}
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
  const detailUserId = policy.canManage ? userId : session.user?.id;
  const tab = params.get('tab') === 'analysis' ? 'analysis' : 'detail';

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
  const members = useQuery(projectCandidatesQuery(tenantId, projectId, '', policy.canManage));
  const memberNames = new Map(
    (members.data?.items ?? []).map((member) => [member.userId, member.displayName]),
  );
  const selectedMemberName = memberFilter === undefined ? undefined : memberNames.get(memberFilter);
  const distributionEnabled =
    policy.canManage && tab === 'analysis' && selected === 'all' && summary.isSuccess;
  const memberSummary = useQuery({
    ...timeSummaryQuery(tenantId, projectId, {
      ...range,
      taskId,
      groupBy: 'user',
      offset: 0,
      limit: 100,
    }),
    enabled: distributionEnabled,
  });

  function applyRange(value: { startDate: string; endDate: string }): void {
    const next = new URLSearchParams(params);
    next.set('startDate', value.startDate);
    next.set('endDate', value.endDate);
    setParams(next);
  }
  function changeMember(value: string): void {
    const next = new URLSearchParams(params);
    if (value === 'all') next.delete('user');
    else next.set('user', value);
    setParams(next);
  }
  function changeTask(value: string): void {
    const next = new URLSearchParams(params);
    if (value === 'all') next.delete('task');
    else next.set('task', value);
    setParams(next);
  }
  function reset(): void {
    const next = new URLSearchParams(params);
    for (const key of ['startDate', 'endDate', 'user', 'task']) next.delete(key);
    setParams(next);
  }
  function changeTab(value: string): void {
    const next = new URLSearchParams(params);
    if (value === 'detail') next.delete('tab');
    else next.set('tab', value);
    setParams(next);
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4">
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-muted-foreground">项目 / 工时</p>
          <h1 className="mt-1 text-[18px] leading-8 font-semibold tracking-tight">项目工时</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            记录实际投入，核对估算偏差，按成员查看投入分布。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ExportExcelButton
            tenantId={tenantId}
            projectId={projectId}
            kind="time-entries"
            label="导出工时 Excel"
            range={range}
          />
          <TimeEntryDialog
            tenantId={tenantId}
            projectId={projectId}
            policy={policy}
            recordUserId={policy.canManage ? (userId ?? undefined) : undefined}
            date={range.endDate > policy.today ? policy.today : range.endDate}
          />
        </div>
      </header>

      <section
        aria-label="工时筛选"
        className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-card px-3 py-2.5"
      >
        <TimeRangePresets range={range} today={policy.today} onApply={applyRange} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <TimeMemberFilter
            tenantId={tenantId}
            projectId={projectId}
            canManage={policy.canManage}
            value={selected}
            selectedLabel={selectedMemberName}
            onChange={changeMember}
          />
          <TimeTaskFilter
            tenantId={tenantId}
            projectId={projectId}
            value={taskId ?? 'all'}
            onChange={changeTask}
          />
          <Button type="button" size="sm" variant="ghost" onClick={reset}>
            <RotateCcw data-icon="inline-start" />
            重置
          </Button>
        </div>
      </section>

      <SummaryStrip
        data={summary.data}
        pending={summary.isPending}
        failed={summary.isError}
        feedbackKey={summary.error}
        retry={() => void summary.refetch()}
        range={range}
        policy={policy}
      />

      <Tabs value={tab} onValueChange={changeTab} className="min-h-0 flex-1">
        <TabsList variant="line" className="h-9 w-full shrink-0 justify-start gap-6 border-b px-1">
          <TabsTrigger value="detail" className="flex-none px-0 after:-bottom-px!">
            工时明细
          </TabsTrigger>
          <TabsTrigger value="analysis" className="flex-none px-0 after:-bottom-px!">
            投入分析
          </TabsTrigger>
        </TabsList>
        <TabsContent value="detail" className="flex min-h-0 flex-1 flex-col gap-3">
          {policy.projectArchived && (
            <Alert>
              <AlertTitle>项目已归档</AlertTitle>
              <AlertDescription>已有记录可查看，恢复项目后才可维护。</AlertDescription>
            </Alert>
          )}
          <TimeEntriesTable
            key={`${JSON.stringify(range)}:${selected}:${taskId ?? 'all'}`}
            tenantId={tenantId}
            projectId={projectId}
            policy={policy}
            range={range}
            taskId={taskId}
            userId={detailUserId}
            fitContent
            showEmptyCreate
          />
        </TabsContent>
        <TabsContent value="analysis" className="min-h-0 flex-1">
          <ScrollArea className="h-full" contentClassName="flex flex-col gap-4 pr-1">
            {summary.isPending ? (
              <TimeLoading />
            ) : summary.isError ? (
              <Button variant="secondary" onClick={() => void summary.refetch()}>
                重新加载汇总
              </Button>
            ) : (
              <ProjectTimeAnalysis
                data={summary.data}
                members={memberSummary.data?.members ?? []}
                memberCount={memberSummary.data?.interval.groupCount ?? 0}
                memberNames={memberNames}
                memberState={
                  memberSummary.isPending ? 'loading' : memberSummary.isError ? 'error' : 'ready'
                }
                onRetryMembers={() => void memberSummary.refetch()}
                membersFeedbackKey={memberSummary.error}
                canManage={policy.canManage}
                showMembers={distributionEnabled}
              />
            )}
          </ScrollArea>
        </TabsContent>
      </Tabs>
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
