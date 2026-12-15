import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { TruncatedText } from '@/components/common/truncated-text';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { DataTable } from '@/components/common/data-table';
import { StatusBadge } from '@/components/business/status-badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ScrollArea } from '@/components/ui/scroll-area';
import { paths } from '@/lib/paths';
import { taskLinkInPlace } from '@/lib/task-navigation';
import {
  dateLabel as formatDate,
  formatHours,
  formatPercent,
  updateLabel,
  projectStatusLabels,
} from './format';
import { overviewScopeParams, scopedOverviewLink } from './overview-filters';
import { DashboardEmpty } from './project-feedback';
import type { ProjectOverview, ProjectOverviewSummary } from './schemas';
import './project-overview.css';

type PageKey = 'loadOffset' | 'iterationOffset' | 'blockedOffset' | 'overdueOffset';
type Paging = { onPageChange: (key: PageKey, offset: number) => void; paginating: boolean };
type Scope = { data: ProjectOverview; tenantId: string };
type Page = { items: unknown[]; total: number; offset: number; limit: number };
const count = new Intl.NumberFormat('zh-CN');
const dateLabel = (value: string | null) => (value ? formatDate(value) : '未设置');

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
    <section className="po-panel" aria-labelledby={id + '-heading'} id={id}>
      <header className="po-panel-heading">
        <div>
          <h2 id={id + '-heading'}>{title}</h2>
          <p>{description}</p>
        </div>
        {extra}
      </header>
      {children}
    </section>
  );
}

function Pagination({
  page,
  name,
  pageKey,
  onPageChange,
  paginating,
}: {
  page: Page;
  name: string;
  pageKey: PageKey;
} & Paging) {
  const { total, offset, limit, items } = page;
  const last = Math.max(0, (Math.ceil(total / limit) - 1) * limit);
  return (
    <footer className="po-pagination">
      <span aria-live="polite">
        {paginating
          ? '正在加载…'
          : items.length
            ? offset + 1 + '–' + (offset + items.length) + ' / ' + count.format(total)
            : '共 ' + count.format(total) + ' 项'}
      </span>
      <div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={'上一页' + name}
          disabled={paginating || offset === 0}
          onClick={() => onPageChange(pageKey, Math.max(0, Math.min(last, offset - limit)))}
        >
          <ChevronLeft />
        </Button>
        <span>
          {items.length ? Math.floor(offset / limit) + 1 : '—'} /{' '}
          {Math.max(1, Math.ceil(total / limit))}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={'下一页' + name}
          disabled={paginating || offset + limit >= total}
          onClick={() => onPageChange(pageKey, offset + limit)}
        >
          <ChevronRight />
        </Button>
      </div>
    </footer>
  );
}

export function OverviewWorkload({
  data,
  tenantId,
  ...paging
}: { data: Pick<ProjectOverview, 'projectId' | 'scope' | 'load'>; tenantId: string } & Paging) {
  const { items } = data.load;
  const maximum = Math.max(
    4,
    Math.ceil(Math.max(0, ...items.map((item) => item.taskCount)) / 2) * 2,
  );
  return (
    <Panel
      id="workload"
      title="成员负载"
      description="当前未完成任务 · 包含零负载成员及未分配任务"
      extra={<span className="po-meta">{count.format(data.load.total)} 个分组</span>}
    >
      <div className="po-chart-body">
        {items.length ? (
          <div className="po-member-chart" role="group" aria-label="成员负载柱状图">
            <div className="po-member-axis" aria-hidden="true">
              <span>{maximum}</span>
              <span>{maximum / 2}</span>
              <span>0</span>
            </div>
            <ScrollArea
              orientation="horizontal"
              scrollbarVisibility="scroll"
              className="po-member-bars-scroll"
            >
              <div
                className="po-member-bars"
                style={{ gridTemplateColumns: 'repeat(' + items.length + ', minmax(64px, 1fr))' }}
              >
                {items.map((item) => (
                  <Link
                    key={item.userId ?? 'unassigned'}
                    className="po-member-column"
                    to={scopedOverviewLink(
                      paths.tasks(tenantId, data.projectId),
                      overviewScopeParams(data.scope),
                      { assignee: item.userId ?? 'unassigned' },
                    )}
                    aria-label={'查看' + item.displayName + '的全部任务'}
                    title={
                      item.displayName +
                      (item.userId && !item.activeMember ? '（历史成员）' : '') +
                      '：未完成 ' +
                      item.taskCount +
                      '，进行中 ' +
                      item.inProgress +
                      '，阻塞 ' +
                      item.blocked +
                      '，逾期 ' +
                      item.overdue
                    }
                  >
                    <span className="po-member-plot">
                      <span
                        className="po-member-bar"
                        style={{ height: (item.taskCount / maximum) * 100 + '%' }}
                      >
                        <strong>{count.format(item.taskCount)}</strong>
                      </span>
                    </span>
                    <span className="po-member-label">{item.displayName}</span>
                  </Link>
                ))}
              </div>
            </ScrollArea>
          </div>
        ) : (
          <DashboardEmpty
            description={
              data.load.total ? '这一页已没有成员，请返回上一页查看。' : '当前范围内没有成员负载。'
            }
          />
        )}
      </div>
      <Pagination page={data.load} name="成员" pageKey="loadOffset" {...paging} />
    </Panel>
  );
}

export function OverviewIterationDelays({
  data,
  tenantId,
  ...paging
}: {
  data: Pick<ProjectOverview, 'projectId' | 'scope' | 'iterations' | 'dateRange'>;
  tenantId: string;
} & Paging) {
  return (
    <Panel
      id="iteration-delays"
      title="任务延期率 · 按迭代"
      description="（延期未完成 + 延期完成）/ 已过截止日任务"
      extra={
        <span className="po-meta">
          {data.dateRange
            ? dateLabel(data.dateRange.startDate) + ' – ' + dateLabel(data.dateRange.endDate)
            : '全部时间'}
        </span>
      }
    >
      <div className="po-chart-body">
        {data.iterations.items.length ? (
          <div className="po-member-chart" role="group" aria-label="任务延期率柱状图">
            <div className="po-member-axis po-percent-axis" aria-hidden="true">
              <span>100%</span>
              <span>50%</span>
              <span>0%</span>
            </div>
            <ScrollArea
              orientation="horizontal"
              scrollbarVisibility="scroll"
              className="po-member-bars-scroll"
            >
              <div
                className="po-member-bars"
                style={{
                  gridTemplateColumns: `repeat(${data.iterations.items.length}, minmax(96px, 1fr))`,
                }}
              >
                {data.iterations.items.map((item) => (
                  <Tooltip key={item.id ?? 'unplanned'}>
                    <TooltipTrigger
                      render={
                        <Link
                          className="po-member-column"
                          to={
                            item.id
                              ? paths.iteration(tenantId, data.projectId, item.id)
                              : scopedOverviewLink(
                                  paths.tasks(tenantId, data.projectId),
                                  overviewScopeParams(data.scope),
                                  { iteration: 'unplanned' },
                                )
                          }
                          aria-label={`${item.name}：${item.delayRate === null ? '延期率暂无法计算' : '延期率 ' + formatPercent(item.delayRate)}`}
                        />
                      }
                    >
                      <span className="po-member-plot">
                        <span
                          className="po-member-bar"
                          data-unavailable={item.delayRate === null}
                          style={{ height: Number(item.delayRate ?? 0) * 100 + '%' }}
                        >
                          <strong>
                            {item.delayRate === null ? '—' : formatPercent(item.delayRate)}
                          </strong>
                        </span>
                      </span>
                      <span className="po-member-label">{item.name}</span>
                    </TooltipTrigger>
                    <TooltipContent>
                      <div className="flex flex-col gap-1">
                        <strong>{item.name}</strong>
                        <div>
                          {item.unknown
                            ? item.unknown + ' 项缺少完成日期，暂无法计算'
                            : item.due
                              ? '延期 ' + item.late + ' / 到期 ' + item.due + ' 项'
                              : '暂无已过截止日的任务'}
                          <span className="block">
                            共 {item.taskCount} 项 · 完成 {item.done} 项
                          </span>
                        </div>
                      </div>
                    </TooltipContent>
                  </Tooltip>
                ))}
              </div>
            </ScrollArea>
          </div>
        ) : (
          <DashboardEmpty
            description={
              data.iterations.total
                ? '这一页已没有迭代，请返回上一页查看。'
                : '当前范围内没有迭代。'
            }
          />
        )}
      </div>
      <Pagination page={data.iterations} name="迭代" pageKey="iterationOffset" {...paging} />
    </Panel>
  );
}

export function OverviewTaskAlerts({
  data,
  tenantId,
  kind,
  ...paging
}: {
  data: Pick<ProjectOverview, 'projectId' | 'scope'> & { tasks: ProjectOverview['blocked'] };
  tenantId: string;
} & Paging & { kind: 'blocked' | 'overdue' }) {
  const location = useLocation();
  const page = data.tasks;
  const title = kind === 'blocked' ? '阻塞任务列表' : '逾期任务列表';
  return (
    <Panel
      id={kind + '-tasks'}
      title={title}
      description={
        kind === 'blocked' ? '当前阻塞任务，优先查看原因并推动解除' : '已过截止日期且尚未完成的任务'
      }
      extra={
        <span className="po-alert-count" data-active={page.total > 0}>
          {count.format(page.total)} 项
        </span>
      }
    >
      <DataTable
        label={title + '表格'}
        showHeading={false}
        showFooter={false}
        bordered={false}
        data={page.items}
        getRowId={(row) => row.id}
        resetKey={data.projectId + ':' + page.offset + ':' + JSON.stringify(data.scope)}
        growColumnId="task"
        rowHeight={56}
        maxVisibleRows={5}
        stickyFirstColumn={false}
        columns={[
          {
            id: 'task',
            header: '任务',
            size: 280,
            minSize: 160,
            enableHiding: false,
            cell: ({ row }) => (
              <div className="po-task-cell">
                <TruncatedText
                  text={row.original.code + ' · ' + row.original.title}
                  render={
                    <Link
                      className="po-drill-link"

                      to={taskLinkInPlace(
                        paths.task(tenantId, data.projectId, row.original.id),
                        location.pathname + location.search + location.hash,
                      )}
                    />
                  }
                >
                  <span>{row.original.code}</span> {row.original.title}
                </TruncatedText>
                <TruncatedText
                  text={
                    kind === 'blocked'
                      ? (row.original.blockedReason ?? '未填写阻塞原因')
                      : (row.original.iteration?.name ?? '未排入迭代')
                  }
                  className="po-task-context"
                />
              </div>
            ),
          },
          {
            id: 'assignee',
            header: '负责人',
            size: 100,
            minSize: 80,
            cell: ({ row }) => (
              <TruncatedText text={row.original.assignee?.displayName ?? '未分配'} />
            ),
          },
          {
            id: 'dueDate',
            header: '截止日期',
            size: 100,
            minSize: 90,
            cell: ({ row }) => (
              <span className={kind === 'overdue' ? 'text-destructive' : 'text-muted-foreground'}>
                {dateLabel(row.original.dueDate)}
              </span>
            ),
          },
        ]}
        emptyState={
          <DashboardEmpty
            description={
              page.total
                ? '这一页已没有任务，请返回上一页查看。'
                : '当前没有' + (kind === 'blocked' ? '阻塞' : '逾期') + '任务。'
            }
          />
        }
      />
      <Pagination
        page={page}
        name={kind === 'blocked' ? '阻塞任务' : '逾期任务'}
        pageKey={kind === 'blocked' ? 'blockedOffset' : 'overdueOffset'}
        {...paging}
      />
    </Panel>
  );
}

export function OverviewSummary({
  data,
  fetching,
  refreshing = fetching,
  onRefresh,
  filters,
  children,
}: {
  data: ProjectOverviewSummary;
  tenantId?: string;
  fetching: boolean;
  refreshing?: boolean;
  onRefresh: () => void;
  filters?: ReactNode;
  children: ReactNode;
}) {
  const project = data.project;
  return (
    <div className="project-overview" aria-busy={fetching}>
      <section className="po-project" aria-label="项目基础信息">
        <dl className="po-project-facts">
          <div>
            <dt className="sr-only">项目编码</dt>
            <dd className="po-key">{project.key}</dd>
          </div>
          <div>
            <dt className="sr-only">项目状态</dt>
            <dd>
              <StatusBadge
                status={project.status}
                label={projectStatusLabels[project.status] ?? project.status}
              />
            </dd>
          </div>
          <div>
            <dt>项目负责人</dt>
            <dd>{project.leader.displayName}</dd>
          </div>
          <div>
            <dt>计划周期</dt>
            <dd>
              {dateLabel(project.startDate)} – {dateLabel(project.endDate)}
            </dd>
          </div>
        </dl>
        <p className="po-project-description">{project.description || '暂无项目描述'}</p>
      </section>
      {filters}
      <div className="po-toolbar">
        <p>
          {data.scope.iteration?.name ?? (data.scope.unplanned ? '未排入迭代' : '全部迭代')} ·{' '}
          {data.scope.assignee?.displayName ?? (data.scope.unassigned ? '未分配' : '全部负责人')}
          <span>
            数据截至 {updateLabel(data.dataAsOf, data.timezone)} · {data.timezone}
          </span>
        </p>
        <Button
          variant="ghost"
          size="sm"
          disabled={fetching}
          busy={refreshing}
          busyLabel="刷新中…"
          onClick={onRefresh}
        >
          <RefreshCw />
          刷新概览
        </Button>
      </div>
      <section className="po-key-metrics" aria-label="项目统计">
        {[
          {
            label: '需求总量',
            value: count.format(data.totals.requirements),
            unit: '项',
            note: '所选迭代与负责人',
          },
          {
            label: '迭代数',
            value: count.format(data.totals.iterations),
            unit: '个',
            note: '所选迭代范围',
          },
          {
            label: '任务数',
            value: count.format(data.totals.tasks),
            unit: '项',
            note: '含子任务，排除取消项',
          },
          {
            label: '参与成员',
            value: count.format(data.totals.members),
            unit: '人',
            note: '项目当前有效成员',
          },
          {
            label: '累计投入工时',
            value: formatHours(data.totals.cumulativeHours),
            unit: 'h',
            note: '累计有效投入，排除取消任务',
          },
        ].map((metric) => (
          <div className="po-metric" key={metric.label}>
            <h2>{metric.label}</h2>
            <p>
              <strong>{metric.value}</strong>
              <span>{metric.unit}</span>
            </p>
            <small>{metric.note}</small>
          </div>
        ))}
      </section>
      {children}
    </div>
  );
}

export function OverviewDashboard({
  data,
  tenantId,
  fetching,
  onRefresh,
  filters,
  ...paging
}: Scope & Paging & { fetching: boolean; onRefresh: () => void; filters?: ReactNode }) {
  return (
    <OverviewSummary data={data} fetching={fetching} onRefresh={onRefresh} filters={filters}>
      <div className="po-chart-grid">
        <OverviewWorkload data={data} tenantId={tenantId} {...paging} />
        <OverviewIterationDelays data={data} tenantId={tenantId} {...paging} />
      </div>
      <p className="po-note">
        延期按任务当前所属迭代统计，截止当天不算逾期；完成日期缺失时不估算。时间筛选仅限定延期统计的截止日期。
      </p>
      <div className="po-list-grid">
        <OverviewTaskAlerts
          data={{ ...data, tasks: data.blocked }}
          tenantId={tenantId}
          kind="blocked"
          {...paging}
        />
        <OverviewTaskAlerts
          data={{ ...data, tasks: data.overdue }}
          tenantId={tenantId}
          kind="overdue"
          {...paging}
        />
      </div>
    </OverviewSummary>
  );
}

export function OverviewLoading() {
  return (
    <div className="project-overview" role="status" aria-label="正在加载项目概览">
      <Skeleton className="h-24 w-full" />
      <div className="po-key-metrics">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-28 w-full" />
        ))}
      </div>
      <div className="po-chart-grid">
        {[0, 1].map((i) => (
          <Skeleton key={i} className="h-80 w-full" />
        ))}
      </div>
      <span className="sr-only">正在加载项目概览</span>
    </div>
  );
}
