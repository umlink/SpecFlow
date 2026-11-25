import { useId, useState } from 'react';
import {
  RemoteSearchSelect,
  type SearchSelectOption,
  type SearchSelectRequest,
} from '@/components/common/remote-search-select';
import { Field, FieldLabel } from '@/components/ui/field';
import { listTasks } from '@/features/tasks';

const nonTaskOption: SearchSelectOption = { value: 'none', label: '非任务工时' };

export function TimeTaskPicker({
  tenantId,
  projectId,
  value,
  onChange,
  disabled,
}: {
  tenantId: string;
  projectId: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const [selected, setSelected] = useState<SearchSelectOption | null>(null);

  async function loadOptions({ search, cursor, limit, signal }: SearchSelectRequest) {
    const page = await listTasks(tenantId, projectId, { q: search }, cursor ?? null, limit, signal);
    return {
      items: page.items.map((task) => ({
        value: task.id,
        label: `${task.code} · ${task.title}`,
      })),
      total: page.total,
      nextCursor: page.pageInfo.nextCursor,
    };
  }

  const taskOption = selected?.value === value ? selected : { value, label: '所选任务' };
  const option = value === nonTaskOption.value ? nonTaskOption : taskOption;

  return (
    <Field>
      <FieldLabel htmlFor={id}>关联任务</FieldLabel>
      <RemoteSearchSelect
        id={id}
        label="关联任务"
        searchPlaceholder="搜索任务编号或名称"
        queryKey={['tenant', tenantId, 'project', projectId, 'time-task-options']}
        loadOptions={loadOptions}
        disabled={disabled}
        className="w-full max-w-full"
        value={option}
        pinnedOptions={[nonTaskOption]}
        onChange={(next) => {
          setSelected(next);
          onChange(next?.value ?? nonTaskOption.value);
        }}
      />
    </Field>
  );
}
