import { TruncatedText } from '@/components/common/truncated-text';
import { useMemo, type ReactNode } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable } from '@/components/common/data-table';
import type { DataTablePaginationOptions } from '@/components/common/data-table-pagination';
import { StatusBadge, StatusIcon } from '@/components/business/status-badge';
import { PriorityBadge } from '@/components/business/priority-badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { DetailTarget, MyTask } from './schemas';
export function calendarLabel(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(value + 'T12:00:00Z'));
}
export function updateLabel(value: string, timezone: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: timezone,
  }).format(new Date(value));
}
export function WorkbenchSectionHeading({ title, count }: { title: string; count?: string }) {
  return (
    <div className="flex items-baseline gap-2">
      <h2 className="text-base font-semibold">{title}</h2>
      {count !== undefined && <span className="text-sm text-muted-foreground">{count}</span>}
    </div>
  );
}
export function TaskItems({
  items,
  today,
  label,
  resetKey,
  footer,
  pagination,
  totalCount,
  emptyState,
  onOpen,
}: {
  items: MyTask[];
  today: string;
  label: string;
  resetKey: string;
  footer?: ReactNode;
  pagination?: DataTablePaginationOptions;
  totalCount?: number;
  emptyState?: ReactNode;
  onOpen: (target: DetailTarget) => void;
}) {
  const columns = useMemo<ColumnDef<MyTask>[]>(
    () => [
      { id: 'code', header: '编码', accessorKey: 'code', size: 150, enableHiding: false },
      {
        id: 'title',
        header: '任务',
        size: 320,
        minSize: 180,
        enableHiding: false,
        cell: ({ row }) => (
          <TruncatedText
            text={row.original.title}
            render={
              <Button
                type="button"
                variant="link"
                className="min-w-0 max-w-full justify-start px-0 text-left text-foreground"
                onClick={() =>
                  onOpen({ type: 'task', id: row.original.id, project: row.original.project })
                }
              />
            }
          >
            <StatusIcon status={row.original.status} className="shrink-0" />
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
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      {
        id: 'priority',
        header: '优先级',
        size: 100,
        cell: ({ row }) => <PriorityBadge priority={row.original.priority} />,
      },
      {
        id: 'dueDate',
        header: '截止日期',
        size: 120,
        cell: ({ row }) => (
          <span
            className={cn(
              'text-xs tabular-nums text-muted-foreground',
              row.original.dueDate && row.original.dueDate < today && 'text-destructive',
            )}
          >
            {row.original.dueDate ? calendarLabel(row.original.dueDate) : '无截止日期'}
          </span>
        ),
      },
    ],
    [today, onOpen],
  );
  return (
    <DataTable
      label={label}
      showHeading={false}
      columns={columns}
      data={items}
      getRowId={(task) => task.id}
      resetKey={resetKey}
      storageKey="krflow:workbench-tasks:columns"
      growColumnId="title"
      bordered
      footer={footer}
      pagination={pagination}
      totalCount={totalCount}
      emptyState={emptyState}
      fitContent
    />
  );
}
