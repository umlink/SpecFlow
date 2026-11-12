import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router';
import {
  OverviewSummary,
  OverviewWorkload,
  OverviewIterationDelays,
  OverviewTaskAlerts,
  OverviewLoading,
} from './project-overview-dashboard';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { ProjectError } from './project-feedback';
import {
  projectOverviewQuery,
  projectOverviewWorkloadQuery,
  projectOverviewDelaysQuery,
  projectOverviewTasksQuery,
} from './queries';
import { readOverviewFilters, readOverviewScope } from './overview-filters';
import { ProjectOverviewFilters } from './project-overview-filters';

const PAGE_SIZE = 10;
const pageKeys = ['loadOffset', 'iterationOffset', 'blockedOffset', 'overdueOffset'] as const;
type PageKey = (typeof pageKeys)[number];
export function ProjectOverviewPage() {
  const { tenantId = '', projectId = '' } = useParams();
  return (
    <ProjectOverviewQuery
      key={tenantId + ':' + projectId}
      tenantId={tenantId}
      projectId={projectId}
    />
  );
}
function ModuleResult<T>({
  name,
  query,
  children,
}: {
  name: string;
  query: {
    data: T | undefined;
    isPending: boolean;
    isError: boolean;
    error: unknown;
    refetch: () => unknown;
  };
  children: (data: T) => ReactNode;
}) {
  if (query.isPending)
    return (
      <section className="po-panel" aria-label={name + '加载中'}>
        <h2 className="text-sm font-semibold">{name}</h2>
        <Skeleton className="mt-5 h-60 w-full" />
      </section>
    );
  if (query.isError)
    return (
      <section className="po-panel" aria-label={name + '加载失败'}>
        <h2 className="mb-4 text-sm font-semibold">{name}</h2>
        <ProjectError error={query.error} onRetry={() => void query.refetch()} />
      </section>
    );
  return query.data === undefined ? null : children(query.data);
}
function ProjectOverviewQuery({ tenantId, projectId }: { tenantId: string; projectId: string }) {
  const [params, setParams] = useSearchParams();
  const filters = readOverviewFilters(params),
    scope = readOverviewScope(params);
  const page = (key: PageKey) => {
    const value = Number(params.get(key));
    return {
      offset:
        Number.isSafeInteger(value) && value > 0 ? Math.floor(value / PAGE_SIZE) * PAGE_SIZE : 0,
      limit: PAGE_SIZE,
    };
  };
  const summary = useQuery(projectOverviewQuery(tenantId, projectId, scope));
  // Each module owns a cache key and request; dates affect delays only, offsets affect their own module only.
  const workload = useQuery(
    projectOverviewWorkloadQuery(tenantId, projectId, scope, page('loadOffset')),
  );
  const delays = useQuery(
    projectOverviewDelaysQuery(tenantId, projectId, filters, page('iterationOffset')),
  );
  const blocked = useQuery(
    projectOverviewTasksQuery(tenantId, projectId, 'blocked', scope, page('blockedOffset')),
  );
  const overdue = useQuery(
    projectOverviewTasksQuery(tenantId, projectId, 'overdue', scope, page('overdueOffset')),
  );
  const queries = [summary, workload, delays, blocked, overdue];
  const denied = queries
    .map((query) => query.error)
    .find((error) => error instanceof ApiError && (error.status === 403 || error.status === 404));
  const refresh = () => {
    for (const query of queries) void query.refetch();
  };
  const onPageChange = (key: PageKey, offset: number) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (offset) next.set(key, String(offset));
        else next.delete(key);
        return next;
      },
      { preventScrollReset: true },
    );
  const controls = (
    <ProjectOverviewFilters
      tenantId={tenantId}
      projectId={projectId}
      filters={filters}
      data={denied || summary.isError ? undefined : summary.data}
      onChange={(changes) =>
        setParams(
          (previous) => {
            const next = new URLSearchParams(previous);
            for (const [key, value] of Object.entries(changes)) {
              if (value) next.set(key, value);
              else next.delete(key);
            }
            const scopeChanged = 'iteration' in changes || 'assignee' in changes;
            for (const key of scopeChanged ? pageKeys : ['iterationOffset']) next.delete(key);
            return next;
          },
          { preventScrollReset: true },
        )
      }
      onReset={() =>
        setParams(
          (previous) => {
            const next = new URLSearchParams(previous);
            for (const key of [
              'period',
              'startDate',
              'endDate',
              'iteration',
              'assignee',
              ...pageKeys,
            ])
              next.delete(key);
            return next;
          },
          { preventScrollReset: true },
        )
      }
    />
  );
  if (denied) return <ProjectError error={denied} onRetry={refresh} />;
  if (summary.isPending)
    return (
      <div className="flex min-w-0 flex-col gap-5">
        {controls}
        <OverviewLoading />
      </div>
    );
  if (summary.isError)
    return (
      <div className="flex min-w-0 flex-col gap-5">
        {controls}
        <ProjectError error={summary.error} onRetry={() => void summary.refetch()} />
      </div>
    );
  const data = summary.data;
  return (
    <OverviewSummary
      data={data}
      fetching={queries.some((query) => query.isFetching)}
      onRefresh={refresh}
      filters={controls}
    >
      <div className="po-chart-grid">
        <ModuleResult name="成员负载" query={workload}>
          {(load) => (
            <OverviewWorkload
              tenantId={tenantId}
              data={{ ...data, load }}
              onPageChange={onPageChange}
              paginating={workload.isPlaceholderData}
            />
          )}
        </ModuleResult>
        <ModuleResult name="任务延期率 · 按迭代" query={delays}>
          {(iterations) => (
            <OverviewIterationDelays
              tenantId={tenantId}
              data={{ ...data, iterations, dateRange: iterations.dateRange }}
              onPageChange={onPageChange}
              paginating={delays.isPlaceholderData}
            />
          )}
        </ModuleResult>
      </div>
      <p className="po-note">
        延期按任务当前所属迭代统计，截止当天不算逾期；完成日期缺失时不估算。时间筛选仅限定延期统计的截止日期。
      </p>
      <div className="po-list-grid">
        <ModuleResult name="阻塞任务列表" query={blocked}>
          {(tasks) => (
            <OverviewTaskAlerts
              tenantId={tenantId}
              data={{ ...data, tasks }}
              kind="blocked"
              onPageChange={onPageChange}
              paginating={blocked.isPlaceholderData}
            />
          )}
        </ModuleResult>
        <ModuleResult name="逾期任务列表" query={overdue}>
          {(tasks) => (
            <OverviewTaskAlerts
              tenantId={tenantId}
              data={{ ...data, tasks }}
              kind="overdue"
              onPageChange={onPageChange}
              paginating={overdue.isPlaceholderData}
            />
          )}
        </ModuleResult>
      </div>
    </OverviewSummary>
  );
}
