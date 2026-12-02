import { WorkbenchPageButtons } from './workbench-page-buttons';
import { TruncatedText } from '@/components/common/truncated-text';
import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable } from '@/components/common/data-table';
import { StatusBadge } from '@/components/business/status-badge';
import { Button } from '@/components/ui/button';
import { WorkbenchEmpty } from './workbench-feedback';
import { updateLabel } from './workbench-items';
import type { DetailTarget, WorkbenchRequirements as WorkbenchRequirementsData } from './schemas';

type Requirement = WorkbenchRequirementsData['items'][number];
export function WorkbenchRequirements({
  offset,
  onPage,
  total,
  data,
  tenantId,
  timezone,
  onOpen,
}: {
  total: number;
  offset: number;
  onPage: (offset: number) => void;
  data?: WorkbenchRequirementsData;
  tenantId: string;
  timezone: string;
  onOpen: (target: DetailTarget) => void;
}) {
  const columns = useMemo<ColumnDef<Requirement>[]>(
    () => [
      { id: 'code', header: '编码', accessorKey: 'code', size: 150, enableHiding: false },
      {
        id: 'title',
        header: '需求',
        size: 320,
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
                    type: 'requirement',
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
            label={row.original.status === 'in_progress' ? '实现中' : undefined}
          />
        ),
      },
      {
        id: 'updatedAt',
        header: '最近更新',
        size: 160,
        cell: ({ row }) => (
          <time dateTime={row.original.updatedAt}>
            {updateLabel(row.original.updatedAt, timezone)}
          </time>
        ),
      },
    ],
    [onOpen, timezone],
  );
  return (
    <section aria-label="我的需求" className="min-w-0">
      <DataTable
        label="我的需求列表"
        showHeading={false}
        columns={columns}
        data={data?.items ?? []}
        isLoading={!data}
        getRowId={(item) => item.id}
        resetKey={tenantId}
        storageKey="krflow:workbench-requirements:columns"
        growColumnId="title"
        bordered
        fitContent
        footer={
          data && (
            <div className="flex items-center gap-3">
              <span>共 {total} 项</span>
              <WorkbenchPageButtons offset={offset} total={total} onPage={onPage} />
            </div>
          )
        }
        emptyState={
          <WorkbenchEmpty title="暂无负责的需求" description="分配给你的有效需求会显示在这里。" />
        }
      />
    </section>
  );
}
