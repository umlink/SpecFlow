import { TruncatedText } from '@/components/common/truncated-text';
import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { ListTodo, ScrollText } from 'lucide-react';
import { DataTable } from '@/components/common/data-table';
import { StatusBadge } from '@/components/business/status-badge';
import { Button } from '@/components/ui/button';
import { WorkbenchEmpty } from './workbench-feedback';
import { updateLabel, WorkbenchSectionHeading } from './workbench-items';
import type { DetailTarget, WorkbenchRecent as WorkbenchRecentData } from './schemas';

type Recent = WorkbenchRecentData['recent'][number];
export function WorkbenchRecent({
  data,
  tenantId,
  onOpen,
}: {
  data: WorkbenchRecentData;
  tenantId: string;
  onOpen: (target: DetailTarget) => void;
}) {
  const columns = useMemo<ColumnDef<Recent>[]>(
    () => [
      { id: 'code', header: '编码', accessorKey: 'code', size: 150, enableHiding: false },
      {
        id: 'title',
        header: '标题',
        size: 300,
        minSize: 180,
        enableHiding: false,
        cell: ({ row }) => (
          <TruncatedText
            text={row.original.title}
            render={
              <Button
                variant="link"
                className="min-w-0 max-w-full justify-start px-0 text-foreground"
                onClick={() =>
                  onOpen({
                    type: row.original.type,
                    id: row.original.id,
                    project: row.original.project,
                  })
                }
              />
            }
          >
            <span data-overflow-text className="min-w-0 truncate">
              {row.original.title}
            </span>
          </TruncatedText>
        ),
      },
      {
        id: 'type',
        header: '类型',
        size: 90,
        cell: ({ row }) => (
          <span className="inline-flex items-center gap-1.5">
            {row.original.type === 'task' ? (
              <ListTodo aria-hidden="true" className="size-3.5" />
            ) : (
              <ScrollText aria-hidden="true" className="size-3.5" />
            )}
            {row.original.type === 'task' ? '任务' : '需求'}
          </span>
        ),
      },
      {
        id: 'project',
        header: '项目',
        size: 180,
        cell: ({ row }) => <TruncatedText text={row.original.project.name} />,
      },
      {
        id: 'status',
        header: '状态',
        size: 110,
        cell: ({ row }) => (
          <StatusBadge
            status={row.original.status}
            label={
              row.original.type === 'requirement' && row.original.status === 'in_progress'
                ? '实现中'
                : undefined
            }
          />
        ),
      },
      {
        id: 'updatedAt',
        header: '最近更新',
        size: 160,
        cell: ({ row }) => (
          <time dateTime={row.original.updatedAt}>
            {updateLabel(row.original.updatedAt, data.timezone)}
          </time>
        ),
      },
    ],
    [onOpen, data.timezone],
  );
  return (
    <section aria-label="最近动态" className="min-w-0 space-y-4">
      <WorkbenchSectionHeading title="最近动态" count={`${data.recent.length} 项更新`} />
      <DataTable
        label="最近动态列表"
        showHeading={false}
        columns={columns}
        data={data.recent}
        getRowId={(item) => `${item.type}:${item.id}`}
        resetKey={tenantId}
        storageKey="krflow:workbench-recent:columns"
        growColumnId="title"
        bordered
        fitContent
        footer={<span>显示最近更新的 {data.recent.length} 项任务与需求</span>}
        emptyState={
          <WorkbenchEmpty title="还没有最近动态" description="可访问项目的更新会显示在这里。" />
        }
      />
    </section>
  );
}
