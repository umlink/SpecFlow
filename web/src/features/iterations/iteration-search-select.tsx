import { useCallback, useState } from 'react';
import {
  RemoteSearchSelect,
  type SearchSelectOption,
  type SearchSelectRequest,
} from '@/components/common/remote-search-select';
import { listIterations } from './api';

const pinnedOptions = [
  { value: '', label: '全部迭代' },
  { value: 'unplanned', label: '未排入迭代' },
];

export function IterationSearchSelect({
  tenantId,
  projectId,
  value,
  selectedLabel,
  onChange,
  mode = 'filter',
  includeUnplanned = true,
  disabled = false,
}: {
  tenantId: string;
  projectId: string;
  value: string;
  selectedLabel?: string;
  mode?: 'filter' | 'assign';
  includeUnplanned?: boolean;
  disabled?: boolean;
  onChange: (value: string | null) => void;
}) {
  const options = (mode === 'assign' ? [{ value: '', label: '未排入迭代' }] : pinnedOptions).filter(
    (option) => includeUnplanned || option.value !== 'unplanned',
  );
  const [selected, setSelected] = useState<SearchSelectOption | null>(null);
  const loadOptions = useCallback(
    async ({ search, offset, limit, signal }: SearchSelectRequest) => {
      const page = await listIterations(tenantId, projectId, { q: search }, offset, limit, signal);
      return {
        items: page.items.map((item) => ({
          value: item.id,
          label: item.name,
          disabled: mode === 'assign' && item.status === 'completed',
        })),
        total: page.total,
      };
    },
    [tenantId, projectId, mode],
  );
  const option = !value
    ? null
    : (options.find((item) => item.value === value) ?? {
        value,
        label: selected?.value === value ? selected.label : (selectedLabel ?? '所选迭代'),
      });
  return (
    <RemoteSearchSelect
      label={mode === 'assign' ? '所属迭代' : '按迭代筛选'}
      placeholder={mode === 'assign' ? '未排入迭代' : '全部迭代'}
      searchPlaceholder="搜索迭代名称或编号"
      queryKey={['tenant', tenantId, 'project', projectId, 'iterations', 'search-options', mode]}
      loadOptions={loadOptions}
      value={option}
      pinnedOptions={options}
      disabled={disabled}
      className="w-40"
      onChange={(next) => {
        setSelected(next);
        onChange(next?.value || null);
      }}
    />
  );
}
