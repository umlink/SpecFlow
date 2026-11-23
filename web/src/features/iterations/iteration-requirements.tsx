import { useInfiniteQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router';
import { DataTable } from '@/components/common/data-table';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { Button, buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { requirementListQuery, requirementOverviewColumns } from '@/features/requirements';
import { ApiError } from '@/lib/api/client';
import { withDetailReturn } from '@/lib/detail-navigation';
import { paths } from '@/lib/paths';
import {
  IterationSection,
  IterationSectionContent,
  IterationSectionHeader,
  IterationSectionTitle,
} from './iteration-section';

const previewLimit = 5;

export function IterationRequirements({
  tenantId,
  projectId,
  iterationId,
}: {
  tenantId: string;
  projectId: string;
  iterationId: string;
}) {
  const navigate = useNavigate();
  const query = useInfiniteQuery(requirementListQuery(tenantId, projectId, { iterationId }));
  const denied =
    query.error instanceof ApiError && [401, 403, 404].includes(query.error.status ?? 0);
  const page = denied ? undefined : query.data?.pages[0];
  const items = page?.items.slice(0, previewLimit) ?? [];
  const hasMore = (page?.total ?? 0) > items.length;
  const failed = query.isError && (denied || !query.isFetchNextPageError);
  const source = paths.iteration(tenantId, projectId, iterationId);
  const allRequirements = `${paths.requirements(tenantId, projectId)}?${new URLSearchParams({ iteration: iterationId })}`;
  const columns = useMemo(
    () =>
      requirementOverviewColumns((requirement) => {
        void navigate(
          withDetailReturn(paths.requirement(tenantId, projectId, requirement.id), source),
        );
      }),
    [navigate, projectId, source, tenantId],
  );

  return (
    <IterationSection className="gap-2">
      <IterationSectionHeader className="flex-row flex-wrap items-center justify-between">
        <IterationSectionTitle>关联需求</IterationSectionTitle>
        {hasMore && (
          <Link to={allRequirements} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
            查看全部
            <ArrowRight data-icon="inline-end" aria-hidden="true" />
          </Link>
        )}
      </IterationSectionHeader>
      <IterationSectionContent>
        {failed && (
          <div className="mb-2">
            <FeedbackDialog
              title="关联需求加载失败"
              message={denied ? '当前无法访问该项目的需求。' : '暂时无法加载关联需求，请重试。'}
              eventKey={query.errorUpdatedAt}
            />
            <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
              重新加载关联需求
            </Button>
          </div>
        )}
        {query.isPending && (
          <div role="status" aria-label="正在加载关联需求" className="space-y-2">
            <Skeleton aria-hidden="true" className="h-4 w-full" />
            <Skeleton aria-hidden="true" className="h-4 w-4/5" />
          </div>
        )}
        {page && items.length === 0 && (
          <p className="text-sm text-muted-foreground">暂无关联需求。</p>
        )}
        {items.length > 0 && (
          <DataTable
            label="关联需求"
            showHeading={false}
            showFooter={false}
            bordered={false}
            columns={columns}
            data={items}
            getRowId={(requirement) => requirement.id}
            resetKey={source}
            growColumnId="title"
            totalCount={items.length}
            maxVisibleRows={previewLimit}
          />
        )}
      </IterationSectionContent>
    </IterationSection>
  );
}
