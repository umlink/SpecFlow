import { useCallback, useState } from 'react';
import {
  RemoteSearchSelect,
  type SearchSelectOption,
  type SearchSelectRequest,
} from '@/components/common/remote-search-select';
import { listRequirements } from './api';

const assignOptions = [{ value: '', label: '不关联需求' }];
const filterOptions = [
  { value: '', label: '全部需求' },
  { value: 'unlinked', label: '未关联需求' },
];

export function RequirementSearchSelect({
  tenantId,
  projectId,
  value,
  selectedLabel,
  disabled,
  onChange,
  mode = 'assign',
  includeUnlinked = true,
  required = false,
}: {
  tenantId: string;
  projectId: string;
  value: string;
  selectedLabel?: string;
  disabled?: boolean;
  onChange: (value: string | null) => void;
  /** assign is for the create dialog; filter is for the task list. */
  mode?: 'filter' | 'assign';
  includeUnlinked?: boolean;
  required?: boolean;
}) {
  const options = (mode === 'assign' ? (required ? [] : assignOptions) : filterOptions).filter(
    (option) => includeUnlinked || option.value !== 'unlinked',
  );
  const [selected, setSelected] = useState<SearchSelectOption | null>(null);
  const loadOptions = useCallback(
    async ({ search, cursor, limit, signal }: SearchSelectRequest) => {
      const page = await listRequirements(
        tenantId,
        projectId,
        { q: search },
        cursor ?? null,
        limit,
        signal,
      );
      return {
        items: page.items.map((item) => ({
          value: item.id,
          label: `${item.code} · ${item.title}`,
          // Cancelled requirements still own historic tasks, so list filtering keeps them.
          disabled: mode === 'assign' && item.status === 'cancelled',
        })),
        total: page.total,
        nextCursor: page.pageInfo.nextCursor,
      };
    },
    [tenantId, projectId, mode],
  );
  const option = !value
    ? null
    : (options.find((item) => item.value === value) ?? {
        value,
        label: selected?.value === value ? selected.label : (selectedLabel ?? '所选需求'),
      });
  return (
    <RemoteSearchSelect
      label={mode === 'assign' ? '关联需求' : '按需求筛选'}
      placeholder={mode === 'assign' ? (required ? '选择需求' : '不关联需求') : '全部需求'}
      searchPlaceholder="搜索需求名称或编号"
      queryKey={['tenant', tenantId, 'project', projectId, 'requirements', 'search-options', mode]}
      loadOptions={loadOptions}
      disabled={disabled}
      className="w-60 max-w-full"
      pinnedOptions={options}
      value={option}
      onChange={(next) => {
        setSelected(next);
        onChange(next?.value || null);
      }}
    />
  );
}
