import { DataTable, DataTableValue } from '@/components/common/data-table';
import { taskLinkInPlace } from '@/lib/task-navigation';
import { useLocation } from 'react-router';
import type { ComponentProps, ReactNode } from 'react';
import { Link } from 'react-router';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  ListChecks,
  RefreshCw,
  ScrollText,
  Timer,
  Users,
} from 'lucide-react';
import { StatusBadge } from '@/components/business/status-badge';
import { MetricSummary } from '@/components/business/metric-summary';
import { Button, buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { paths } from '@/lib/paths';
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
import { DashboardEmpty } from './project-feedback';
import type { ProjectDashboard, RiskItem } from './schemas';
import './project-overview.css';
import { overviewScopeParams, scopedOverviewLink } from './overview-filters';
import { OverviewTimeTrend } from './overview-time-trend';

const countFormat = new Intl.NumberFormat('zh-CN');
const statuses = ['todo', 'in_progress', 'blocked', 'done', 'cancelled'] as const;
const riskTypes = [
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

type ScopedDashboardProps = { data: ProjectDashboard; tenantId: string };

function OverviewLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
      {children}
      <ArrowUpRight data-icon="inline-end" aria-hidden="true" />
    </Link>
  );
}

function Panel({
  id,
  title,
  description,
  extra,
  children,
}: {
  id: string;
  title: string;
  description: string;
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="po-panel" aria-labelledby={`${id}-heading`} id={id}>
      <header className="po-panel-heading">
        <div>
          <h2 className="po-panel-title" id={`${id}-heading`}>
            {title}
          </h2>
          <p className="po-panel-description">{description}</p>
        </div>
        {extra}
      </header>
      {children}
    </section>
  );
}

export function OverviewLoading() {
  return (
    <div className="project-overview" role="status" aria-label="正在加载项目概览">
      <div className="po-weekly-summary border-b" aria-hidden="true">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="flex flex-col gap-3">
            <Skeleton className="h-4 w-20 max-w-full" />
            <Skeleton className="h-8 w-16 max-w-full" />
            <Skeleton className="h-3 w-32 max-w-full" />
          </div>
        ))}
      </div>
      {[0, 1, 2, 3, 4, 5].map((index) => (
        <div key={index} className="po-panel" aria-hidden="true">
          <div className="po-panel-heading">
            <div className="flex flex-col gap-2">
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-3 w-48 max-w-full" />
            </div>
          </div>
          <div className="space-y-3">
            {[0, 1, 2].map((row) => (
              <Skeleton key={row} className="h-8 rounded-md" />
            ))}
          </div>
        </div>
      ))}
      <span className="sr-only">正在加载项目概览</span>
    </div>
  );
}

function StatusDistribution({ data, tenantId }: ScopedDashboardProps) {
  const tasksPath = paths.tasks(tenantId, data.projectId);
  const scope = overviewScopeParams(data.scope);
  const entries = statuses.map((status) => ({
    status,
    label: taskStatusLabels[status] ?? status,
    count: data.statusDistribution[status] ?? 0,
  }));
  const total = entries.reduce((sum, entry) => sum + entry.count, 0);
  const maximum = Math.max(1, ...entries.map((entry) => entry.count));
  return (
    <Panel
      id="status-distribution"
      title="任务状态分布"
      description="所选迭代、负责人下的当前状态，不按创建日期截断"
      extra={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="po-meta">共 {countFormat.format(total)} 个任务</span>
          <OverviewLink to={scopedOverviewLink(tasksPath, scope)}>全部任务</OverviewLink>
        </div>
      }
    >
      {total ? (
        <div
          className="po-status-chart"
          role="group"
          aria-label={entries
            .map((entry) => `${entry.label} ${countFormat.format(entry.count)} 项`)
            .join('，')}
        >
          <div className="po-status-rows">
            {entries.map((entry) => (
              <Link
                to={scopedOverviewLink(tasksPath, scope, { status: entry.status })}
                className="po-status-row po-drill-link"
                key={entry.status}
                data-status={entry.status}
                aria-label={`查看${entry.label}任务（${countFormat.format(entry.count)}项）`}
              >
                <span className="po-status-name">
                  <i />
                  {entry.label}
                </span>
                <div className="po-status-track" aria-hidden="true">
                  <div
                    className="po-status-fill"
                    style={{ width: `${(entry.count / maximum) * 100}%` }}
                  />
                </div>
                <span className="po-status-count">
                  <strong>{countFormat.format(entry.count)}</strong>
                  <span>项</span>
                </span>
              </Link>
            ))}
          </div>
        </div>
      ) : (
        <DashboardEmpty description="当前筛选范围没有任务，可调整迭代或负责人查看。" />
      )}
      <p className="po-note">含已取消任务；取消任务不计入完成率分母。</p>
    </Panel>
  );
}

function Workload({
  data,
  tenantId,
  pageSize,
  onPageChange,
  paginating,
}: {
  pageSize: number;
  onPageChange: (offset: number) => void;
  paginating: boolean;
} & ScopedDashboardProps) {
  const { items, total, offset } = data.load;
  const maximum = Math.max(1, ...items.map((item) => item.taskCount));
  const lastOffset = Math.max(0, (Math.ceil(total / pageSize) - 1) * pageSize);
  const currentPage = Math.floor(offset / pageSize) + 1;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <Panel
      id="workload"
      title="成员负载"
      description="所选范围内的当前未完成任务，含未分配任务"
      extra={<span className="po-meta">{countFormat.format(total)} 人</span>}
    >
      {items.length ? (
        <div className="po-table-scroll po-member-table-wrap" aria-busy={paginating}>
          <DataTable
            label="成员负载表格"
            columns={[
              {
                id: 'column0',
                enableHiding: false,
                header: '成员',
                size: 170,
                accessorFn: (row) => row.cells[0],
                cell: DataTableValue,
              },
              {
                id: 'column1',
                header: '未完成任务',
                size: 240,
                accessorFn: (row) => row.cells[1],
                cell: DataTableValue,
              },
              {
                id: 'column2',
                header: '未估算',
                size: 170,
                accessorFn: (row) => row.cells[2],
                cell: DataTableValue,
              },
              {
                id: 'column3',
                header: '估时',
                size: 170,
                accessorFn: (row) => row.cells[3],
                cell: DataTableValue,
              },
            ]}
            data={items.map((item) => {
              const name = item.displayName ?? '未分配';
              return {
                id: String(item.userId ?? 'unassigned'),
                cells: [
                  <>
                    <Link
                      to={scopedOverviewLink(
                        paths.tasks(tenantId, data.projectId),
                        overviewScopeParams(data.scope),
                        { assignee: item.userId ?? 'unassigned' },
                      )}
                      className="po-member-name po-drill-link"
                      aria-label={`查看${name}的全部任务`}
                    >
                      <span className="po-avatar" aria-hidden="true">
                        {Array.from(name)[0]}
                      </span>
                      <span className="flex min-w-0 flex-col gap-1">
                        <span>{name}</span>
                        <span className="text-xs font-normal text-muted-foreground">全部任务</span>
                      </span>
                    </Link>
                  </>,
                  <>
                    <span className="po-member-count">
                      <span className="po-member-track" aria-hidden="true">
                        <i style={{ width: `${(item.taskCount / maximum) * 100}%` }} />
                      </span>
                      <strong>{countFormat.format(item.taskCount)}</strong>
                    </span>
                  </>,
                  <>{countFormat.format(item.unestimatedTaskCount)}</>,
                  <>
                    {formatHours(item.estimateHours)}
                    <span className="po-unit">h</span>
                  </>,
                ],
              };
            })}
            getRowId={(row) => row.id}
            resetKey="成员负载"
            storageKey="krflow:table:project-overview-dashboard.tsx:0"
            growColumnId="column1"
            bordered
            stickyLastColumn
            rowHeight={56}
            showHeading={false}
            showFooter={false}
            maxVisibleRows={6}
            className="flex-none"
          />
        </div>
      ) : (
        <DashboardEmpty
          description={
            total > 0
              ? '这一页已没有成员负载，请返回上一页查看。'
              : '当前没有未完成任务，成员负载为空。'
          }
        />
      )}
      <footer className="po-pagination">
        <span aria-live="polite">
          {paginating
            ? '正在加载成员…'
            : items.length
              ? `显示 ${countFormat.format(offset + 1)}–${countFormat.format(offset + items.length)} / ${countFormat.format(total)} 人`
              : `共 ${countFormat.format(total)} 人`}
        </span>
        <div>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="上一页成员"
            disabled={paginating || offset === 0}
            onClick={() => onPageChange(Math.max(0, Math.min(offset - pageSize, lastOffset)))}
          >
            <ChevronLeft />
          </Button>
          <span>
            {items.length ? currentPage : '—'} / {totalPages}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="下一页成员"
            disabled={paginating || offset + pageSize >= total}
            onClick={() => onPageChange(offset + pageSize)}
          >
            <ChevronRight />
          </Button>
        </div>
      </footer>
    </Panel>
  );
}

function RiskLine({ item, to }: { item: RiskItem; to: string }) {
  return (
    <li className="po-risk-line">
      <div className="po-risk-kind">
        <StatusBadge
          status={item.type === 'overdue' ? 'overdue' : 'blocked'}
          label={riskTypeLabels[item.type] ?? item.type}
        />
        <span>{riskSubjectLabels[item.subject.type] ?? item.subject.type}</span>
      </div>
      <h3>
        <ObjectDetailLink to={to} className="po-drill-link">
          {item.subject.title}
        </ObjectDetailLink>
      </h3>
      <p className="po-risk-owner">
        {item.assignee && <span>负责人 {item.assignee.displayName}</span>}
        {item.dueDate && <span>截止 {dateLabel(item.dueDate)}</span>}
      </p>
      {item.blockedReason && <p className="po-blocked-reason">原因 {item.blockedReason}</p>}
    </li>
  );
}
function RiskSummary({ data, tenantId }: ScopedDashboardProps) {
  const risksPath = paths.risks(tenantId, data.projectId);
  const scope = overviewScopeParams(data.scope);
  return (
    <Panel
      id="risks"
      title="规则风险"
      description="所选范围内实时计算；项目临期风险仅在全项目范围展示"
      extra={
        <OverviewLink to={scopedOverviewLink(risksPath, scope)}>
          全部风险（{countFormat.format(data.risks.total)}）
        </OverviewLink>
      }
    >
      <dl className="po-risk-counts">
        {riskTypes.map((type) => (
          <div key={type} data-active={(data.risks.counts[type] ?? 0) > 0}>
            <dt>
              <Link to={scopedOverviewLink(risksPath, scope, { type })} className="po-drill-link">
                {riskTypeLabels[type]}
              </Link>
            </dt>
            <dd>{countFormat.format(data.risks.counts[type] ?? 0)}</dd>
          </div>
        ))}
      </dl>
      {data.risks.preview.length ? (
        <ul className="po-risk-list">
          {data.risks.preview.map((item) => (
            <RiskLine
              key={`${item.type}:${item.subject.id}`}
              item={item}
              to={
                item.subject.type === 'task'
                  ? paths.task(tenantId, data.projectId, item.subject.id)
                  : item.subject.type === 'requirement'
                    ? paths.requirement(tenantId, data.projectId, item.subject.id)
                    : scopedOverviewLink(risksPath, scope, { type: item.type })
              }
            />
          ))}
        </ul>
      ) : (
        <DashboardEmpty description="当前没有规则命中的风险。" />
      )}
      {data.risks.preview.length > 0 && (
        <p className="po-note">显示前 {data.risks.preview.length} 条。</p>
      )}
    </Panel>
  );
}

function TimeInvestment({ data, tenantId }: ScopedDashboardProps) {
  const timePath = paths.projectTime(tenantId, data.projectId);
  const snapshotDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: data.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(data.dataAsOf));
  const endDate =
    data.time.dateRange.endDate > snapshotDate ? snapshotDate : data.time.dateRange.endDate;
  const range = new URLSearchParams({ startDate: data.time.dateRange.startDate, endDate });
  const scoped = overviewScopeParams(data.scope).size > 0;
  return (
    <div className="po-time-column">
      <Panel
        id="weekly-time"
        title="区间工时"
        description={rangeLabel(data.time.dateRange.startDate, data.time.dateRange.endDate)}
        extra={!scoped && <OverviewLink to={`${timePath}?${range}`}>查看工时明细</OverviewLink>}
      >
        <dl className="po-weekly-summary">
          {[
            { label: '总工时', value: data.time.totalHours },
            { label: '任务工时', value: data.time.taskHours },
            { label: '非任务工时', value: data.time.nonTaskHours },
            { label: '已取消任务', value: data.time.cancelledTaskHours },
          ].map((item) => (
            <div key={item.label}>
              <dt>{item.label}</dt>
              <dd>
                {formatHours(item.value)}
                <small>h</small>
              </dd>
            </div>
          ))}
        </dl>
        {Number(data.time.totalHours) > 0 ? (
          <OverviewTimeTrend data={data} />
        ) : (
          <DashboardEmpty description="所选时间范围没有工时记录。" />
        )}
        <p className="po-note">
          总工时 = 任务工时 + 非任务工时 + 已取消任务工时。选择迭代后不含非任务工时。
        </p>
      </Panel>
      <details className="po-cumulative-details">
        <summary>查看所选任务累计投入与偏差</summary>
        <Panel
          id="cumulative-time"
          title="整个任务累计"
          description="所选迭代、负责人下任务的整个生命周期投入，不受时间范围限制"
          extra={
            !scoped && (
              <OverviewLink to={`${timePath}?${range}#cumulative-time-title`}>
                查看工时汇总
              </OverviewLink>
            )
          }
        >
          <div className="po-table-scroll po-cumulative-wrap">
            <DataTable
              label="累计投入表格"
              columns={[
                {
                  id: 'column0',
                  enableHiding: false,
                  header: '任务集',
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
                  header: '估时',
                  size: 170,
                  accessorFn: (row) => row.cells[2],
                  cell: DataTableValue,
                },
                {
                  id: 'column3',
                  header: '实际',
                  size: 170,
                  accessorFn: (row) => row.cells[3],
                  cell: DataTableValue,
                },
                {
                  id: 'column4',
                  header: '偏差',
                  size: 170,
                  accessorFn: (row) => row.cells[4],
                  cell: DataTableValue,
                },
              ]}
              data={cumulativeRows.map((row) => {
                const value = data.time.cumulative[row.key];
                return {
                  id: String(row.key),
                  cells: [
                    <>{row.label}</>,
                    <>{countFormat.format(value.taskCount)}</>,
                    <>
                      {formatHours(value.estimateHours)}
                      <span className="po-unit">h</span>
                    </>,
                    <>
                      {formatHours(value.actualHours)}
                      <span className="po-unit">h</span>
                    </>,
                    <>
                      {value.deviationApplicable ? (
                        <>
                          {formatHours(value.deviationHours)}
                          <span className="po-unit">h</span>
                        </>
                      ) : (
                        '不适用'
                      )}
                    </>,
                  ],
                };
              })}
              getRowId={(row) => row.id}
              resetKey="累计投入"
              storageKey="krflow:table:project-overview-dashboard.tsx:1"
              growColumnId="column1"
              bordered
              stickyLastColumn
              rowHeight={44}
              showHeading={false}
              showFooter={false}
              maxVisibleRows={3}
              className="flex-none"
            />
          </div>
        </Panel>
      </details>
    </div>
  );
}

function RecentUpdates({ data, tenantId }: ScopedDashboardProps) {
  return (
    <Panel
      id="recent-updates"
      title="最近更新"
      description="所选时间范围内最后更新的任务与需求，按当前迭代与负责人筛选，最多 10 条"
      extra={
        <div className="flex flex-wrap justify-end gap-1">
          <OverviewLink to={paths.tasks(tenantId, data.projectId)}>全部任务</OverviewLink>
          <OverviewLink to={paths.requirements(tenantId, data.projectId)}>全部需求</OverviewLink>
        </div>
      }
    >
      {data.recent.length ? (
        <div className="po-table-scroll po-recent-wrap">
          <DataTable
            label="最近更新表格"
            columns={[
              {
                id: 'column0',
                enableHiding: false,
                header: '类型',
                size: 170,
                accessorFn: (row) => row.cells[0],
                cell: DataTableValue,
              },
              {
                id: 'column1',
                header: '名称',
                size: 240,
                accessorFn: (row) => row.cells[1],
                cell: DataTableValue,
              },
              {
                id: 'column2',
                header: '当前状态',
                size: 170,
                accessorFn: (row) => row.cells[2],
                cell: DataTableValue,
              },
              {
                id: 'column3',
                header: '更新时间',
                size: 170,
                accessorFn: (row) => row.cells[3],
                cell: DataTableValue,
              },
            ]}
            data={data.recent.map((item) => ({
              id: String(`${item.type}:${item.id}`),
              cells: [
                <>
                  <span className="po-update-type">
                    {item.type === 'task' ? (
                      <ListChecks size={14} aria-hidden="true" />
                    ) : (
                      <ScrollText size={14} aria-hidden="true" />
                    )}
                    {item.type === 'task' ? '任务' : '需求'}
                  </span>
                </>,
                <>
                  <ObjectDetailLink
                    to={
                      item.type === 'task'
                        ? paths.task(tenantId, data.projectId, item.id)
                        : paths.requirement(tenantId, data.projectId, item.id)
                    }
                    className="po-drill-link"
                  >
                    {item.title}
                  </ObjectDetailLink>
                </>,
                <>
                  <StatusBadge
                    status={item.status}
                    label={
                      (item.type === 'task' ? taskStatusLabels : requirementStatusLabels)[
                        item.status
                      ]
                    }
                  />
                </>,
                <>
                  <time dateTime={item.updatedAt}>
                    {updateLabel(item.updatedAt, data.timezone)}
                  </time>
                </>,
              ],
            }))}
            getRowId={(row) => row.id}
            resetKey="最近更新"
            storageKey="krflow:table:project-overview-dashboard.tsx:2"
            growColumnId="column1"
            bordered
            stickyLastColumn
            rowHeight={44}
            showHeading={false}
            showFooter={false}
            maxVisibleRows={6}
            className="flex-none"
          />
        </div>
      ) : (
        <DashboardEmpty description="当前筛选范围内没有更新，可调整时间、迭代或负责人。" />
      )}
    </Panel>
  );
}

export function OverviewDashboard({
  tenantId,
  data,
  fetching,
  paginating,
  pageSize,
  onRefresh,
  onPageChange,
}: {
  tenantId: string;
  data: ProjectDashboard;
  fetching: boolean;
  paginating: boolean;
  pageSize: number;
  onRefresh: () => void;
  onPageChange: (offset: number) => void;
}) {
  const stats = [
    {
      label: '任务完成率',
      value: formatPercent(data.completion.rate).replace('%', ''),
      unit: '%',
      caption: `已完成 ${countFormat.format(data.completion.done)} / 有效 ${countFormat.format(data.completion.effective)}`,
      icon: ListChecks,
      target: 'status-distribution',
    },
    {
      label: '区间实际工时',
      value: formatHours(data.time.totalHours),
      unit: 'h',
      caption: `任务 ${formatHours(data.time.taskHours)}h · 非任务 ${formatHours(data.time.nonTaskHours)}h`,
      icon: Timer,
      target: 'weekly-time',
    },
    {
      label: '当前待办负载',
      value: countFormat.format(
        ['todo', 'in_progress', 'blocked'].reduce(
          (sum, status) => sum + (data.statusDistribution[status] ?? 0),
          0,
        ),
      ),
      unit: '项',
      caption: '待办、进行中与阻塞任务合计',
      icon: Users,
      target: 'workload',
    },
    {
      label: '规则风险',
      value: countFormat.format(data.risks.total),
      unit: '项',
      caption: '按规则自动统计',
      icon: CircleAlert,
      target: 'risks',
    },
  ];
  return (
    <div className="project-overview">
      <div className="po-toolbar">
        <p>
          <span aria-hidden="true" />
          {data.scope.iteration?.name ?? (data.scope.unplanned ? '未排入迭代' : '全部迭代')} ·{' '}
          {data.scope.assignee?.displayName ?? (data.scope.unassigned ? '未分配' : '全部负责人')} ·
          数据截至 {updateLabel(data.dataAsOf, data.timezone)} · {data.timezone}
        </p>
        <Button type="button" variant="ghost" size="sm" disabled={fetching} onClick={onRefresh}>
          <RefreshCw data-icon="inline-start" />
          刷新概览
        </Button>
      </div>
      <MetricSummary
        label="项目统计"
        items={stats.map((stat) => ({
          label: stat.label,
          value: stat.value,
          unit: stat.unit,
          caption: stat.caption,
          icon: stat.icon,
          tone: stat.target === 'risks' && data.risks.total > 0 ? 'danger' : 'todo',
          onSelect: () =>
            document.getElementById(stat.target)?.scrollIntoView({
              block: 'start',
              behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
                ? 'instant'
                : 'smooth',
            }),
        }))}
      />
      <div className="po-overview-grid">
        <StatusDistribution data={data} tenantId={tenantId} />
        <TimeInvestment data={data} tenantId={tenantId} />
      </div>
      <div className="po-overview-grid po-overview-grid-load">
        <Workload
          data={data}
          tenantId={tenantId}
          pageSize={pageSize}
          onPageChange={onPageChange}
          paginating={paginating}
        />
        <RiskSummary data={data} tenantId={tenantId} />
      </div>
      <RecentUpdates data={data} tenantId={tenantId} />
    </div>
  );
}

function ObjectDetailLink({ to, ...props }: ComponentProps<typeof Link>) {
  const location = useLocation();
  return (
    <Link
      {...props}
      to={
        typeof to === 'string'
          ? taskLinkInPlace(to, location.pathname + location.search + location.hash)
          : to
      }
    />
  );
}
