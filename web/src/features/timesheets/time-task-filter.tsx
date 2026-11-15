import { useCallback, useState } from 'react';
import {
  RemoteSearchSelect,
  type SearchSelectOption,
  type SearchSelectRequest,
} from '@/components/common/remote-search-select';
import { listTasks } from '@/features/tasks';
import { cn } from '@/lib/utils';

const allTasks: SearchSelectOption = { value: 'all', label: '全部任务及非任务投入' };

/** 单个可搜索控件替代「编码输入 + 下拉」两段式任务筛选。 */
export function TimeTaskFilter({
  tenantId,
  projectId,
  value,
  selectedLabel,
  onChange,
  className,
}: {
  tenantId: string;
  projectId: string;
  value: string;
  selectedLabel?: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const [label, setLabel] = useState(selectedLabel);
  const loadOptions = useCallback(
    async ({ search, cursor, limit, signal }: SearchSelectRequest) => {
      const page = await listTasks(
        tenantId,
        projectId,
        search ? { code: search } : {},
        cursor ?? null,
        limit,
        signal,
      );
      return {
        items: page.items.map((task) => ({
          value: task.id,
          label: `${task.code} · ${task.title}`,
        })),
        total: page.total,
        nextCursor: page.pageInfo.nextCursor,
      };
    },
    [tenantId, projectId],
  );
  const option =
    value === 'all' ? allTasks : { value, label: label ?? selectedLabel ?? '所选任务' };
  return (
    <RemoteSearchSelect
      label="关联任务筛选"
      placeholder="全部任务"
      searchPlaceholder="搜索任务编码或标题"
      queryKey={['tenant', tenantId, 'project', projectId, 'time-task-filter']}
      loadOptions={loadOptions}
      value={option}
      pinnedOptions={[allTasks]}
      onChange={(next) => {
        setLabel(next?.label);
        onChange(next?.value ?? 'all');
      }}
      className={cn('w-64', className)}
    />
  );
}
