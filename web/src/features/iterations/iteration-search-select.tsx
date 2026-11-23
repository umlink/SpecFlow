import { useCallback, useState } from 'react';
import {
  RemoteSearchSelect,
  type SearchSelectOption,
  type SearchSelectRequest,
} from '@/components/common/remote-search-select';
import { cn } from '@/lib/utils';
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
  className,
  popupClassName,
}: {
  tenantId: string;
  projectId: string;
  value: string;
  selectedLabel?: string;
  mode?: 'filter' | 'assign';
  includeUnplanned?: boolean;
  disabled?: boolean;
  className?: string;
  popupClassName?: string;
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
          disabled: mode === 'assign' && item.status === 'published',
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
      className={cn('w-40', className)}
      popupClassName={popupClassName}
      onChange={(next) => {
        setSelected(next);
        onChange(next?.value || null);
      }}
    />
  );
}
