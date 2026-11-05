import type { ColumnDef } from '@tanstack/react-table';
import { ArrowUpRight } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { LabelBadges } from '@/features/labels';
import { StatusBadge } from '@/components/business/status-badge';
import { PriorityBadge } from '@/components/business/priority-badge';
import type { ReactNode } from 'react';
import { requirementStatusLabels } from '@/features/projects';
import type { RequirementSummary } from './schemas';

const dateFormatter = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'UTC',
});

export function requirementTableColumns(
  iterationNames: ReadonlyMap<string, string>,
  onOpen: (requirement: RequirementSummary) => void,
  editors?: {
    priority: (row: RequirementSummary) => ReactNode;
    assignee: (row: RequirementSummary) => ReactNode;
  },
): ColumnDef<RequirementSummary>[] {
  return [
    {
      id: 'code',
      accessorKey: 'code',
      header: '编码',
      size: 128,
      minSize: 112,
      enableHiding: false,
      cell: ({ row }) => (
        <span
          title={row.original.code}
          className="truncate font-mono text-[11px] text-muted-foreground"
        >
          {row.original.code}
        </span>
      ),
    },
    {
      id: 'title',
      accessorKey: 'title',
      header: '标题',
      size: 360,
      minSize: 240,
      enableHiding: false,
      cell: ({ row }) => (
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  onClick={() => onOpen(row.original)}
                  aria-label={`打开需求 ${row.original.title}`}
                  className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-sm text-left font-medium outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                />
              }
            >
              <span className="truncate">{row.original.title}</span>
              <ArrowUpRight
                className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
                aria-hidden="true"
              />
            </TooltipTrigger>
            <TooltipContent className="max-w-sm break-words">{row.original.title}</TooltipContent>
          </Tooltip>
          <LabelBadges labels={(row.original.labels ?? []).slice(0, 1)} />
        </div>
      ),
    },
    {
      id: 'status',
      accessorKey: 'status',
      header: '状态',
      size: 116,
      minSize: 104,
      cell: ({ row }) => (
        <StatusBadge
          status={row.original.status}
          label={requirementStatusLabels[row.original.status]}
          className={editors ? 'h-7 rounded-lg bg-secondary! px-2.5' : undefined}
        />
      ),
    },
    {
      id: 'priority',
      accessorKey: 'priority',
      header: '优先级',
      size: 128,
      minSize: 112,
      cell: ({ row }) =>
        editors ? (
          editors.priority(row.original)
        ) : (
          <PriorityBadge priority={row.original.priority} compact />
        ),
    },
    {
      id: 'assignee',
      header: '负责人',
      size: 128,
      minSize: 96,
      cell: ({ row }) =>
        editors ? (
          editors.assignee(row.original)
        ) : (
          <span
            title={row.original.assignee?.displayName ?? '未分配'}
            className="truncate text-muted-foreground"
          >
            {row.original.assignee?.displayName ?? '未分配'}
          </span>
        ),
    },
    {
      id: 'iteration',
      header: '所属迭代',
      size: 176,
      minSize: 112,
      cell: ({ row }) => {
        const name = row.original.iterationId
          ? (iterationNames.get(row.original.iterationId) ?? '迭代')
          : '未规划';
        return (
          <Tooltip>
            <TooltipTrigger render={<span className="truncate text-muted-foreground" />}>
              {name}
            </TooltipTrigger>
            <TooltipContent className="max-w-sm break-words">{name}</TooltipContent>
          </Tooltip>
        );
      },
    },
    {
      id: 'updatedAt',
      accessorKey: 'updatedAt',
      header: '更新时间',
      size: 136,
      minSize: 120,
      cell: ({ row }) => (
        <time
          dateTime={row.original.updatedAt}
          title={new Date(row.original.updatedAt).toISOString()}
          className="truncate text-xs text-muted-foreground tabular-nums"
        >
          {dateFormatter.format(new Date(row.original.updatedAt))}
        </time>
      ),
    },
  ];
}
