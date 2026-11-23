import type { ColumnDef } from '@tanstack/react-table';
import { ArrowUpRight, GitBranch } from 'lucide-react';
import { LabelBadges } from '@/features/labels';
import { CopyCodeButton } from '@/components/business/copy-code-button';
import { TruncatedText } from '@/components/common/truncated-text';
import { TaskInlineField } from './task-inline-edit-controls';
import type { TaskInlineEdit } from './use-task-inline-edit';
import type { TaskListItem } from './schemas';

export function taskTableColumns(
  iterationNames: ReadonlyMap<string, string>,
  edit: TaskInlineEdit,
  onOpen: (task: TaskListItem) => void,
): ColumnDef<TaskListItem>[] {
  return [
    {
      id: 'code',
      accessorKey: 'code',
      header: '编码',
      size: 128,
      minSize: 112,
      enableHiding: false,
      cell: ({ row }) => (
        <span className="flex min-w-0 flex-1 items-center gap-1">
          <span
            title={row.original.code}
            className="min-w-0 flex-1 truncate font-mono text-[11px] font-semibold text-muted-foreground"
          >
            {row.original.code}
          </span>
          <CopyCodeButton code={row.original.code} />
        </span>
      ),
    },
    {
      id: 'title',
      accessorKey: 'title',
      header: '任务',
      size: 360,
      minSize: 260,
      enableHiding: false,
      cell: ({ row }) => (
        <button
          type="button"
          onClick={() => onOpen(row.original)}
          aria-label={`打开任务 ${row.original.title}`}
          title={row.original.title}
          className="flex h-full min-w-0 flex-1 items-center gap-3 rounded-sm text-left outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <span className="min-w-0 flex-1 truncate font-medium">{row.original.title}</span>
            <span className="flex min-w-0 max-w-[45%] items-center gap-2 overflow-hidden text-[11px] text-muted-foreground [&>div]:flex-nowrap">
              {row.original.parentTaskId && (
                <span className="inline-flex shrink-0 items-center gap-1">
                  <GitBranch className="size-3" aria-hidden="true" />
                  子任务
                </span>
              )}
              <LabelBadges labels={(row.original.labels ?? []).slice(0, 2)} />
            </span>
          </span>
          <ArrowUpRight
            className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
            aria-hidden="true"
          />
        </button>
      ),
    },
    {
      id: 'status',
      accessorKey: 'status',
      header: '状态',
      size: 128,
      minSize: 112,
      cell: ({ row }) => <TaskInlineField task={row.original} field="status" edit={edit} />,
    },
    {
      id: 'priority',
      accessorKey: 'priority',
      header: '优先级',
      size: 120,
      minSize: 112,
      cell: ({ row }) => <TaskInlineField task={row.original} field="priority" edit={edit} />,
    },
    {
      id: 'assignee',
      header: '负责人',
      size: 128,
      minSize: 96,
      cell: ({ row }) => (
        <span
          title={row.original.assignee?.displayName ?? '未分配'}
          className="truncate text-xs text-muted-foreground"
        >
          {row.original.assignee?.displayName ?? '未分配'}
        </span>
      ),
    },
    {
      id: 'requirement',
      header: '关联需求',
      size: 176,
      minSize: 112,
      cell: ({ row: { original: task } }) =>
        task.requirement ? (
          <TruncatedText
            text={`${task.requirement.code} · ${task.requirement.title}`}
            className="text-xs text-muted-foreground"
          />
        ) : (
          <span className="truncate text-xs text-muted-foreground">
            {task.requirementId ? '需求名称暂不可用' : '未关联需求'}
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
          : '未排入迭代';
        return (
          <span title={name} className="truncate text-xs text-muted-foreground">
            {name}
          </span>
        );
      },
    },
    {
      id: 'dueDate',
      accessorKey: 'dueDate',
      header: '截止日期',
      size: 136,
      minSize: 120,
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {row.original.dueDate ?? '—'}
        </span>
      ),
    },
  ];
}
