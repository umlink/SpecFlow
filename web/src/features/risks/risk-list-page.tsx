import { TruncatedText } from '@/components/common/truncated-text';
import { DataTable } from '@/components/common/data-table';
import { taskLinkInPlace } from '@/lib/task-navigation';
import { useLocation } from 'react-router';
import { AiAvailabilityNotice } from '@/features/ai/availability-notice';
import { useMemo } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';
import { Skeleton } from '@/components/ui/skeleton';
import { paths } from '@/lib/paths';
import { ProjectEmpty, ProjectError } from '@/features/projects/project-feedback';
import {
  dateLabel,
  formatHours,
  formatPercent,
  riskTypeLabels,
  updateLabel,
} from '@/features/projects/format';
import { projectRisksQuery } from './queries';
import { RiskBadge } from './risk-badge';
import { RiskAdviceButton } from './risk-advice-button';
import { riskTypeSchema } from './schemas';
import type { RiskItem, RiskThresholds, RiskType } from './schemas';
import { IterationSearchSelect } from '@/features/iterations';
import { ProjectMemberSearchSelect } from '@/features/projects';

const riskOrder = riskTypeSchema.options;
function parseType(value: string | null): RiskType | undefined {
  return riskTypeSchema.safeParse(value ?? undefined).data;
}
function ListSkeleton() {
  return (
    <div role="status" aria-label="正在计算风险" className="flex flex-col gap-2">
      {Array.from({ length: 5 }, (_, index) => (
        <Skeleton key={index} className="h-11 w-full rounded-lg" />
      ))}
      <span className="sr-only">正在计算风险</span>
    </div>
  );
}
/** Tenant date of the snapshot, so "days overdue" follows the organisation time zone. */
function tenantDate(dataAsOf: string, timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(dataAsOf));
}
function overdueDays(dueDate: string, dataAsOf: string, timezone: string): number {
  const start = Date.parse(`${dueDate}T00:00:00Z`);
  const end = Date.parse(`${tenantDate(dataAsOf, timezone)}T00:00:00Z`);
  return Math.max(0, Math.round((end - start) / 86_400_000));
}
function metricText(item: RiskItem, dataAsOf: string, timezone: string): string {
  switch (item.type) {
    case 'blocked':
      return item.blockedReason ?? '未记录阻塞原因';
    case 'overload':
      return `未完成任务 ${item.taskCount ?? 0} 项 · 预估 ${formatHours(item.estimateHours ?? '0')}h${
        item.unestimatedTaskCount ? ` · 未估 ${item.unestimatedTaskCount} 项` : ''
      }`;
    case 'overtime':
      return `预估 ${formatHours(item.estimateHours ?? '0')}h · 实际 ${formatHours(
        item.actualHours ?? '0',
      )}h · 偏差 ${formatHours(item.deviationHours ?? '0')}h`;
    case 'requirement_without_tasks':
      return '已确认需求未派生任何有效任务';
    case 'project_due':
      return '项目临近截止且完成率低于阈值';
    case 'overdue': {
      if (!item.dueDate) return '未设置截止日期';
      const days = overdueDays(item.dueDate, dataAsOf, timezone);
      return days > 0 ? `已逾期 ${days} 天` : '今日仍未完成';
    }
    default:
      return '';
  }
}
function subjectPath(tenantId: string, projectId: string, item: RiskItem): string | undefined {
  if (item.subject.type === 'task') return paths.task(tenantId, projectId, item.subject.id);
  if (item.subject.type === 'requirement')
    return paths.requirement(tenantId, projectId, item.subject.id);
  if (item.subject.type === 'project') return paths.project(tenantId, projectId);
  return undefined;
}
function RiskSubject({
  tenantId,
  projectId,
  item,
  dataAsOf,
  timezone,
}: {
  tenantId: string;
  projectId: string;
  item: RiskItem;
  dataAsOf: string;
  timezone: string;
}) {
  const location = useLocation();
  const target = subjectPath(tenantId, projectId, item);
  const to = target
    ? taskLinkInPlace(target, location.pathname + location.search + location.hash)
    : undefined;
  const metric = metricText(item, dataAsOf, timezone);
  return (
    <div className="flex min-w-0 flex-col">
      {to ? (
        <Link
          to={to}
          className="truncate font-medium underline-offset-4 hover:underline"
          title={item.subject.title}
        >
          {item.subject.title}
        </Link>
      ) : (
        <span className="truncate font-medium">{item.subject.title}</span>
      )}
      <TruncatedText text={metric} className="text-xs text-muted-foreground" />
    </div>
  );
}
function ThresholdSummary({ thresholds }: { thresholds: RiskThresholds }) {
  const items = [
    {
      label: '成员过载',
      value: `未完成 > ${thresholds.overloadTaskCount} 项或预估 > ${formatHours(thresholds.overloadHours)}h`,
    },
    {
      label: '临近截止',
      value: `剩余 ≤ ${thresholds.dueSoonDays} 天且完成率 < ${formatPercent(thresholds.completionThreshold)}`,
    },
    { label: '工时超支', value: `实际 > 预估 × ${formatHours(thresholds.overtimeMultiplier)}` },
  ];
  return (
    <dl className="grid gap-3 rounded-xl p-4 text-xs ring-1 ring-border sm:grid-cols-3">
      {items.map((item) => (
        <div key={item.label} className="flex flex-col gap-1">
          <dt className="font-medium text-muted-foreground">{item.label}</dt>
          <dd className="text-foreground">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
export function RiskListPage() {
  const { tenantId = '', projectId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const type = parseType(params.get('type'));
  const iteration = params.get('iteration') || undefined;
  const assignee = params.get('assignee') || undefined;
  const filters = useMemo(
    () => ({
      ...(type ? { type } : {}),
      ...(iteration ? { iteration } : {}),
      ...(assignee ? { assignee } : {}),
    }),
    [type, iteration, assignee],
  );
  const query = useInfiniteQuery(projectRisksQuery(tenantId, projectId, filters));
  const first = query.data?.pages[0];
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
  const grouped = riskOrder
    .map((riskType) => ({
      type: riskType,
      total: first?.counts[riskType] ?? 0,
      items: rows.filter((item) => item.type === riskType),
    }))
    .filter((group) => group.items.length > 0);
  return (
    <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col gap-4">
      <AiAvailabilityNotice tenantId={tenantId} feature="risk_advice" />
      <h1 className="h-8 shrink-0 text-[18px] leading-8 font-semibold">项目风险</h1>
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          规则风险由服务端按组织阈值实时计算，排除已取消任务与归档项目，不依赖 AI
          开关；修改源数据后刷新即重算。
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <IterationSearchSelect
            tenantId={tenantId}
            projectId={projectId}
            value={iteration ?? ''}
            onChange={(value) =>
              setParams((previous) => {
                const next = new URLSearchParams(previous);
                if (value) next.set('iteration', value);
                else next.delete('iteration');
                return next;
              })
            }
          />
          <ProjectMemberSearchSelect
            tenantId={tenantId}
            projectId={projectId}
            value={assignee ?? ''}
            onChange={(value) =>
              setParams((previous) => {
                const next = new URLSearchParams(previous);
                if (value) next.set('assignee', value);
                else next.delete('assignee');
                return next;
              })
            }
          />
          {(iteration || assignee) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                setParams((previous) => {
                  const next = new URLSearchParams(previous);
                  next.delete('iteration');
                  next.delete('assignee');
                  return next;
                })
              }
            >
              重置范围
            </Button>
          )}
          <Select
            value={type ?? 'all'}
            onValueChange={(value) =>
              setParams((previous) => {
                const next = new URLSearchParams(previous);
                if (!value || value === 'all') next.delete('type');
                else next.set('type', value);
                return next;
              })
            }
          >
            <SelectTrigger className="w-44" aria-label="按风险类型筛选">
              <SelectValue>
                {type ? riskTypeLabels[type] : `全部风险${first ? `（${first.total}）` : ''}`}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部风险</SelectItem>
              {riskOrder.map((riskType) => (
                <SelectItem key={riskType} value={riskType}>
                  {riskTypeLabels[riskType]}
                  {first ? `（${first.counts[riskType]}）` : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void query.refetch()}
            disabled={query.isFetching && !query.isFetchingNextPage}
          >
            <RefreshCw data-icon="inline-start" />
            刷新风险
          </Button>
        </div>
      </header>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-3">
        {first && (
          <p className="text-xs text-muted-foreground" aria-live="polite">
            数据截至 {updateLabel(first.dataAsOf, first.timezone)} · 时区 {first.timezone} · 共{' '}
            {first.total} 项
          </p>
        )}
      </div>
      {first && <ThresholdSummary thresholds={first.thresholds} />}
      {query.isPending ? (
        <ListSkeleton />
      ) : query.isError ? (
        <ProjectError
          error={query.error}
          title="风险数据加载失败"
          onRetry={() => void query.refetch()}
        />
      ) : grouped.length ? (
        <div className="flex min-w-0 flex-col gap-6">
          {grouped.map((group) => (
            <section key={group.type} className="flex min-w-0 flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  aria-label={`${riskTypeLabels[group.type]} ${group.total} 项`}
                  className="flex items-center gap-2 text-sm font-medium"
                >
                  <RiskBadge type={group.type} />
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {group.total} 项
                  </span>
                </h2>
                {group.total > group.items.length && (
                  <span className="text-xs text-muted-foreground">
                    已加载 {group.items.length} 项，向下加载更多
                  </span>
                )}
              </div>
              <DataTable
                label={riskTypeLabels[group.type] ?? group.type}
                showHeading={false}
                showFooter={false}
                maxVisibleRows={8}
                rowHeight={56}
                data={group.items}
                getRowId={(item) => item.type + ':' + item.subject.id}
                resetKey={group.type}
                growColumnId="subject"
                columns={[
                  {
                    id: 'subject',
                    header: '对象与依据',
                    size: 420,
                    cell: ({ row }) => (
                      <RiskSubject
                        tenantId={tenantId}
                        projectId={projectId}
                        item={row.original}
                        dataAsOf={first?.dataAsOf ?? ''}
                        timezone={first?.timezone ?? 'Asia/Shanghai'}
                      />
                    ),
                  },
                  {
                    id: 'assignee',
                    header: '负责人',
                    size: 140,
                    cell: ({ row }) => row.original.assignee?.displayName ?? '未分配',
                  },
                  {
                    id: 'dueDate',
                    header: '截止日期',
                    size: 130,
                    cell: ({ row }) =>
                      row.original.dueDate ? dateLabel(row.original.dueDate) : '—',
                  },
                  {
                    id: 'advice',
                    header: '建议',
                    size: 120,
                    cell: ({ row }) => (
                      <RiskAdviceButton
                        tenantId={tenantId}
                        projectId={projectId}
                        riskType={row.original.type}
                        subjectId={row.original.subject.id}
                        dataAsOf={first?.dataAsOf ?? ''}
                      />
                    ),
                  },
                ]}
              />
            </section>
          ))}
          {query.hasNextPage && (
            <div className="flex justify-center">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void query.fetchNextPage()}
                disabled={query.isFetchingNextPage}
              >
                {query.isFetchingNextPage ? '正在加载…' : '加载更多风险'}
              </Button>
            </div>
          )}
          <p className="text-xs text-muted-foreground" aria-live="polite">
            共 {first?.total ?? rows.length} 项 · 已加载 {rows.length} 项
          </p>
        </div>
      ) : (
        <ProjectEmpty
          title={type ? `没有${riskTypeLabels[type]}` : '没有命中规则风险'}
          description={
            type
              ? '该类别当前未命中规则；可在上方切换回全部风险查看其他类别。'
              : '按当前组织阈值，逾期、阻塞、成员过载、需求无任务、项目临近截止与工时超支均未命中。'
          }
        />
      )}
      <p className="flex items-start gap-2 rounded-xl bg-muted/40 p-4 text-xs text-muted-foreground">
        <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span>
          风险只做提示，不改变任务、需求或排期；请到对应对象手工处理。AI
          处置建议需组织管理员在设置中启用模型后才可用，规则风险不受其影响。
        </span>
      </p>
    </div>
  );
}
