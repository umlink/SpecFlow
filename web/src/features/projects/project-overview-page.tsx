import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { CircleAlert, ListChecks, RefreshCw, Timer, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { StatusBadge } from '@/components/business/status-badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import {
  dateLabel,
  formatHours,
  formatPercent,
  rangeLabel,
  requirementStatusLabels,
  riskSubjectLabels,
  riskTypeLabels,
  taskStatusLabels,
  updateLabel,
} from './format';
import { DashboardEmpty, ProjectError } from './project-feedback';
import { projectDashboardQuery } from './queries';
import type { ProjectDashboard, RiskItem } from './schemas';

const statusOrder = ['todo', 'in_progress', 'blocked', 'done', 'cancelled'] as const;
const statusBar: Record<string, string> = {
  todo: 'bg-status-todo',
  in_progress: 'bg-status-progress',
  blocked: 'bg-status-blocked',
  done: 'bg-status-done',
  cancelled: 'bg-status-cancelled',
};
const riskOrder = [
  'overdue',
  'blocked',
  'overload',
  'requirement_without_tasks',
  'project_due',
  'overtime',
] as const;
const cumulativeRows = [
  { key: 'active', label: '有效任务' },
  { key: 'cancelled', label: '已取消任务' },
  { key: 'unestimated', label: '未估算任务' },
] as const;
function OverviewLoading() {
  return (
    <div role="status" aria-label="正在加载项目概览" className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-32 rounded-xl" />
        ))}
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Skeleton className="h-64 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
      <span className="sr-only">正在加载项目概览</span>
    </div>
  );
}
function StatCard({
  label,
  value,
  caption,
  icon: Icon,
  tone = 'todo',
  target,
}: {
  label: string;
  value: string;
  caption: string;
  icon: typeof ListChecks;
  tone?: 'todo' | 'progress' | 'done' | 'danger';
  target: string;
}) {
  // 统计卡只作摘要，细分口径留在对应明细卡；点击滚动定位过去。
  function scrollToDetail() {
    document.getElementById(target)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  return (
    <button type="button" onClick={scrollToDetail} className="h-full text-left">
      <Card
        size="sm"
        className="h-full scroll-mt-6 transition-colors hover:bg-accent/40"
      >
        <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardDescription>{label}</CardDescription>
          <span
            className="rounded-md p-1.5"
            style={{ backgroundColor: `var(--status-${tone}-bg)` }}
          >
            <Icon
              className="size-4"
              aria-hidden="true"
              style={{ color: `var(--status-${tone})` }}
            />
          </span>
        </div>
      </CardHeader>
      <CardContent>
        <strong
          className="text-3xl font-semibold tabular-nums"
          style={tone === 'danger' ? { color: 'var(--status-danger)' } : undefined}
        >
          {value}
        </strong>
      </CardContent>
      <CardFooter>
        <p className="text-xs text-muted-foreground">{caption}</p>
      </CardFooter>
      </Card>
    </button>
  );
}
function StatusDistribution({ data }: { data: ProjectDashboard }) {
  const entries = statusOrder.map((status) => ({
    status,
    label: taskStatusLabels[status],
    value: data.statusDistribution[status] ?? 0,
  }));
  const total = entries.reduce((sum, entry) => sum + entry.value, 0);
  return (
    <Card id="status-distribution" className="scroll-mt-6">
      <CardHeader>
        <CardTitle>任务状态分布</CardTitle>
        <CardDescription>按任务当前状态统计；取消任务不计入完成率分母。</CardDescription>
      </CardHeader>
      <CardContent>
        {total ? (
          <div className="flex flex-col gap-5">
            <div
              role="img"
              aria-label={entries.map((entry) => `${entry.label} ${entry.value} 项`).join('，')}
              className="flex h-3 w-full overflow-hidden rounded-full bg-muted"
            >
              {entries
                .filter((entry) => entry.value > 0)
                .map((entry) => (
                  <div
                    key={entry.status}
                    className={cn('h-full', statusBar[entry.status])}
                    style={{ width: `${(entry.value / total) * 100}%` }}
                  />
                ))}
            </div>
            <dl className="grid gap-2 sm:grid-cols-2">
              {entries.map((entry) => (
                <div key={entry.status} className="flex items-center justify-between gap-3 text-sm">
                  <dt className="flex items-center gap-2">
                    <span
                      className={cn('size-2.5 rounded-full', statusBar[entry.status])}
                      aria-hidden="true"
                    />
                    {entry.label}
                  </dt>
                  <dd className="tabular-nums text-muted-foreground">{entry.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        ) : (
          <DashboardEmpty description="项目还没有任务，创建后这里会显示状态分布。" />
        )}
      </CardContent>
      <CardFooter>
        <p className="text-xs text-muted-foreground">共 {total} 个任务（含已取消）</p>
      </CardFooter>
    </Card>
  );
}
function Workload({ data, onShowAll }: { data: ProjectDashboard; onShowAll: () => void }) {
  const max = Math.max(1, ...data.load.items.map((item) => item.taskCount));
  return (
    <Card id="workload" className="scroll-mt-6">
      <CardHeader>
        <CardTitle>成员负载</CardTitle>
        <CardDescription>仅统计当前项目未完成任务；成员负载不跨项目合并。</CardDescription>
      </CardHeader>
      <CardContent>
        {data.load.items.length ? (
          <ul className="flex list-none flex-col gap-4 p-0">
            {data.load.items.map((item) => (
              <li key={item.userId ?? 'unassigned'} className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="flex items-center gap-2 truncate">
                    <Users className="size-3.5 text-muted-foreground" aria-hidden="true" />
                    {item.displayName ?? '未分配'}
                  </span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {item.taskCount} 项
                    {item.unestimatedTaskCount > 0 && ` · 未估算 ${item.unestimatedTaskCount}`}
                    {` · 估时 ${formatHours(item.estimateHours)}h`}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${(item.taskCount / max) * 100}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <DashboardEmpty description="当前没有未完成任务，成员负载为空。" />
        )}
      </CardContent>
      <CardFooter className="justify-between gap-3">
        <span className="text-xs text-muted-foreground">
          显示 {data.load.items.length} / {data.load.total} 人
        </span>
        {data.load.total > data.load.items.length && (
          <Button type="button" variant="link" size="sm" onClick={onShowAll}>
            显示全部
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}
function WeeklyTime({ data }: { data: ProjectDashboard }) {
  const hours = [
    { label: '总工时', value: data.time.totalHours },
    { label: '任务工时', value: data.time.taskHours },
    { label: '非任务工时', value: data.time.nonTaskHours },
    { label: '已取消任务', value: data.time.cancelledTaskHours },
  ];
  return (
    <Card id="weekly-time" className="scroll-mt-6">
      <CardHeader>
        <CardTitle>本周工时</CardTitle>
        <CardDescription>
          {rangeLabel(data.time.dateRange.startDate, data.time.dateRange.endDate)} ·
          非独占统计，不同任务段不可相加。
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {hours.map((entry) => (
            <div key={entry.label} className="flex flex-col gap-1">
              <dt className="text-xs text-muted-foreground">{entry.label}</dt>
              <dd className="text-lg font-semibold tabular-nums">{formatHours(entry.value)}h</dd>
            </div>
          ))}
        </dl>
        <Separator />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="pb-2 text-left text-xs text-muted-foreground">
              整个任务累计（不受本周区间限制）
            </caption>
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th scope="col" className="py-1 text-left font-medium">
                  任务集
                </th>
                <th scope="col" className="py-1 text-right font-medium">
                  任务数
                </th>
                <th scope="col" className="py-1 text-right font-medium">
                  估时
                </th>
                <th scope="col" className="py-1 text-right font-medium">
                  实际
                </th>
                <th scope="col" className="py-1 text-right font-medium">
                  偏差
                </th>
              </tr>
            </thead>
            <tbody>
              {cumulativeRows.map((row) => {
                const value = data.time.cumulative[row.key];
                return (
                  <tr key={row.key} className="border-t">
                    <th scope="row" className="py-2 text-left font-normal">
                      {row.label}
                    </th>
                    <td className="py-2 text-right tabular-nums">{value.taskCount}</td>
                    <td className="py-2 text-right tabular-nums">
                      {formatHours(value.estimateHours)}h
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {formatHours(value.actualHours)}h
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {value.deviationApplicable
                        ? `${formatHours(value.deviationHours)}h`
                        : '不适用'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
function RiskLine({ item }: { item: RiskItem }) {
  return (
    <li className="flex flex-col gap-1 py-2">
      <span className="flex flex-wrap items-center gap-2 text-sm">
        <StatusBadge
          status={item.type === 'overdue' ? 'overdue' : 'blocked'}
          label={riskTypeLabels[item.type] ?? item.type}
        />
        <span className="min-w-0 flex-1 truncate">{item.subject.title}</span>
        <span className="text-xs text-muted-foreground">
          {riskSubjectLabels[item.subject.type] ?? item.subject.type}
        </span>
      </span>
      <span className="flex flex-wrap gap-3 text-xs text-muted-foreground">
        {item.assignee && <span>负责人 {item.assignee.displayName}</span>}
        {item.dueDate && <span>截止 {dateLabel(item.dueDate)}</span>}
        {item.blockedReason && <span className="truncate">原因 {item.blockedReason}</span>}
      </span>
    </li>
  );
}
function RiskSummary({ data }: { data: ProjectDashboard }) {
  return (
    <Card id="risks" className="scroll-mt-6">
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardTitle>规则风险</CardTitle>
          <Badge variant={data.risks.total ? 'destructive' : 'secondary'}>{data.risks.total}</Badge>
        </div>
        <CardDescription>规则风险独立于 AI，不随 AI 开关关闭。</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {riskOrder.map((type) => (
            <div
              key={type}
              className="flex items-center justify-between gap-2 rounded-lg bg-muted/60 px-2.5 py-2 text-xs"
            >
              <dt className="text-muted-foreground">{riskTypeLabels[type]}</dt>
              <dd className="tabular-nums font-medium">{data.risks.counts[type] ?? 0}</dd>
            </div>
          ))}
        </dl>
        {data.risks.preview.length ? (
          <ul className="list-none divide-y divide-border p-0">
            {data.risks.preview.map((item) => (
              <RiskLine key={`${item.type}:${item.subject.id}`} item={item} />
            ))}
          </ul>
        ) : (
          <DashboardEmpty description="当前没有规则命中的风险。" />
        )}
      </CardContent>
      <CardFooter>
        <p className="text-xs text-muted-foreground">显示前 {data.risks.preview.length} 条。</p>
      </CardFooter>
    </Card>
  );
}
function RecentUpdates({ data }: { data: ProjectDashboard }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>最近更新</CardTitle>
        <CardDescription>当前项目最近变化的任务与需求。</CardDescription>
      </CardHeader>
      <CardContent className="px-0">
        {data.recent.length ? (
          <ul className="list-none divide-y divide-border p-0">
            {data.recent.map((item) => (
              <li key={`${item.type}:${item.id}`}>
                <div className="flex items-center gap-3 px-5 py-3">
                  <Badge variant="outline">{item.type === 'task' ? '任务' : '需求'}</Badge>
                  <span className="min-w-0 flex-1 truncate">{item.title}</span>
                  <span className="hidden shrink-0 sm:inline">
                    <StatusBadge
                      status={item.status}
                      label={
                        (item.type === 'task' ? taskStatusLabels : requirementStatusLabels)[
                          item.status
                        ]
                      }
                    />
                  </span>
                  <time
                    dateTime={item.updatedAt}
                    className="shrink-0 text-xs text-muted-foreground"
                  >
                    {updateLabel(item.updatedAt, data.timezone)}
                  </time>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <DashboardEmpty description="项目暂时没有可展示的更新。" />
        )}
      </CardContent>
    </Card>
  );
}
export function ProjectOverviewPage() {
  const { tenantId = '', projectId = '' } = useParams();
  const [showAllLoad, setShowAllLoad] = useState(false);
  const loadLimit = showAllLoad ? 100 : 20;
  const query = useQuery(projectDashboardQuery(tenantId, projectId, 0, loadLimit));
  if (query.isPending) return <OverviewLoading />;
  if (query.isError)
    return <ProjectError error={query.error} onRetry={() => void query.refetch()} />;
  const data = query.data;
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          数据截至 {updateLabel(data.dataAsOf, data.timezone)} · 时区 {data.timezone}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw data-icon="inline-start" />
          刷新概览
        </Button>
      </div>
      <section aria-label="项目统计" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label="任务完成率"
          value={formatPercent(data.completion.rate)}
          caption={`已完成 ${data.completion.done} / 有效 ${data.completion.effective}`}
          icon={ListChecks}
          tone={data.completion.done > 0 ? 'done' : 'todo'}
          target="status-distribution"
        />
        <StatCard
          label="本周实际工时"
          value={`${formatHours(data.time.totalHours)}h`}
          caption={
            formatHours(data.time.totalHours) === '0'
              ? '本周暂无工时记录'
              : `任务 ${formatHours(data.time.taskHours)}h · 非任务 ${formatHours(data.time.nonTaskHours)}h`
          }
          icon={Timer}
          target="weekly-time"
        />
        <StatCard
          label="成员待办负载"
          value={`${data.load.total}`}
          caption="有未完成任务的成员数"
          icon={Users}
          target="workload"
        />
        <StatCard
          label="规则风险"
          value={`${data.risks.total}`}
          caption="按规则自动统计"
          icon={CircleAlert}
          tone={data.risks.total > 0 ? 'danger' : 'todo'}
          target="risks"
        />
      </section>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <StatusDistribution data={data} />
        <Workload data={data} onShowAll={() => setShowAllLoad(true)} />
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <WeeklyTime data={data} />
        <RiskSummary data={data} />
      </div>
      <RecentUpdates data={data} />
    </div>
  );
}
