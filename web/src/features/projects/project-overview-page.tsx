import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router';
import { OverviewDashboard, OverviewLoading } from './project-overview-dashboard';
import { ProjectError } from './project-feedback';
import { projectDashboardQuery } from './queries';

const LOAD_PAGE_SIZE = 15;
export function ProjectOverviewPage() {
  const { tenantId = '', projectId = '' } = useParams();
  return (
    <ProjectOverviewQuery
      key={`${tenantId}:${projectId}`}
      tenantId={tenantId}
      projectId={projectId}
    />
  );
}

function ProjectOverviewQuery({ tenantId, projectId }: { tenantId: string; projectId: string }) {
  const [params, setParams] = useSearchParams();
  const requestedOffset = Number(params.get('loadOffset'));
  const offset =
    Number.isSafeInteger(requestedOffset) && requestedOffset > 0
      ? Math.floor(requestedOffset / LOAD_PAGE_SIZE) * LOAD_PAGE_SIZE
      : 0;
  // 同项目翻页保留现有布局；外层按组织/项目重建观察者，禁止跨作用域沿用占位数据。
  const query = useQuery({
    ...projectDashboardQuery(tenantId, projectId, offset, LOAD_PAGE_SIZE),
    placeholderData: keepPreviousData,
  });
  if (query.isPending) return <OverviewLoading />;
  if (query.isError)
    return <ProjectError error={query.error} onRetry={() => void query.refetch()} />;
  return (
    <OverviewDashboard
      tenantId={tenantId}
      data={query.data}
      fetching={query.isFetching}
      paginating={query.isPlaceholderData}
      pageSize={LOAD_PAGE_SIZE}
      onRefresh={() => void query.refetch()}
      onPageChange={(nextOffset) =>
        setParams(
          (previous) => {
            const next = new URLSearchParams(previous);
            if (nextOffset > 0) next.set('loadOffset', String(nextOffset));
            else next.delete('loadOffset');
            return next;
          },
          { preventScrollReset: true },
        )
      }
    />
  );
}
