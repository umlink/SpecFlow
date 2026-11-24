import { useCallback, useState } from 'react';
import {
  RemoteSearchSelect,
  type SearchSelectOption,
  type SearchSelectRequest,
} from '@/components/common/remote-search-select';
import { cn } from '@/lib/utils';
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
  selectedLabelPrefix,
  disabled,
  onChange,
  mode = 'assign',
  includeUnlinked = true,
  required = false,
  showOptionDetails = false,
  className,
  popupClassName,
}: {
  tenantId: string;
  projectId: string;
  value: string;
  selectedLabel?: string;
  selectedLabelPrefix?: string;
  disabled?: boolean;
  onChange: (value: string | null) => void;
  /** Assignment excludes cancelled requirements; list filters can still select them. */
  mode?: 'filter' | 'assign';
  includeUnlinked?: boolean;
  required?: boolean;
  showOptionDetails?: boolean;
  className?: string;
  popupClassName?: string;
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
          label: showOptionDetails ? item.title : `${item.code} · ${item.title}`,
          ...(showOptionDetails && {
            subtitle: `${item.code} · ${item.assignee?.displayName ?? '未分配'}`,
          }),
          // Keep cancelled requirements selectable in filters for historical records.
          disabled: mode === 'assign' && item.status === 'cancelled',
        })),
        total: page.total,
        nextCursor: page.pageInfo.nextCursor,
      };
    },
    [tenantId, projectId, mode, showOptionDetails],
  );
  const option = !value
    ? null
    : (options.find((item) => item.value === value) ??
      (selected?.value === value ? selected : { value, label: selectedLabel ?? '所选需求' }));
  return (
    <RemoteSearchSelect
      label={mode === 'assign' ? '关联需求' : '按需求筛选'}
      placeholder={mode === 'assign' ? (required ? '选择需求' : '不关联需求') : '全部需求'}
      selectedLabelPrefix={selectedLabelPrefix}
      searchPlaceholder="搜索需求名称或编号"
      queryKey={[
        'tenant',
        tenantId,
        'project',
        projectId,
        'requirements',
        'search-options',
        mode,
        showOptionDetails,
      ]}
      loadOptions={loadOptions}
      disabled={disabled}
      className={cn('w-60 max-w-full', className)}
      popupClassName={popupClassName}
      pinnedOptions={options}
      value={option}
      onChange={(next) => {
        setSelected(next);
        onChange(next?.value || null);
      }}
    />
  );
}
