import { useCallback, useState } from 'react';
import {
  RemoteSearchSelect,
  type SearchSelectOption,
  type SearchSelectRequest,
} from '@/components/common/remote-search-select';
import { listRequirements } from './api';

export function RequirementSearchSelect({
  tenantId,
  projectId,
  value,
  selectedLabel,
  disabled,
  onChange,
}: {
  tenantId: string;
  projectId: string;
  value: string;
  selectedLabel?: string;
  disabled?: boolean;
  onChange: (value: string | null) => void;
}) {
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
          disabled: item.status === 'cancelled',
        })),
        total: page.total,
        nextCursor: page.pageInfo.nextCursor,
      };
    },
    [tenantId, projectId],
  );
  return (
    <RemoteSearchSelect
      label="关联需求"
      placeholder="不关联需求"
      searchPlaceholder="搜索需求名称或编号"
      queryKey={['tenant', tenantId, 'project', projectId, 'requirements', 'search-options']}
      loadOptions={loadOptions}
      disabled={disabled}
      className="w-60 max-w-full"
      pinnedOptions={[{ value: '', label: '不关联需求' }]}
      value={
        value
          ? {
              value,
              label: selected?.value === value ? selected.label : (selectedLabel ?? '所选需求'),
            }
          : null
      }
      onChange={(next) => {
        setSelected(next);
        onChange(next?.value || null);
      }}
    />
  );
}
