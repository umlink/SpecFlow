import { useCallback, useState } from 'react';
import {
  RemoteSearchSelect,
  type SearchSelectOption,
  type SearchSelectRequest,
} from '@/components/common/remote-search-select';
import { cn } from '@/lib/utils';
import { listProjectMemberCandidates } from './api';

const filterOptions = [
  { value: '', label: '全部负责人' },
  { value: 'unassigned', label: '未分配' },
];
const assignmentOptions = [{ value: '', label: '未分配' }];

export function ProjectMemberSearchSelect({
  tenantId,
  projectId,
  value,
  selectedLabel,
  onChange,
  mode = 'filter',
  disabled = false,
  ariaLabel,
  inline = false,
  className,
  popupClassName,
}: {
  tenantId: string;
  projectId: string;
  value: string;
  selectedLabel?: string;
  onChange: (value: string | null) => void;
  mode?: 'filter' | 'assign';
  disabled?: boolean;
  /** Contextual label for inline editors; filter usage keeps the default wording. */
  ariaLabel?: string;
  inline?: boolean;
  className?: string;
  popupClassName?: string;
}) {
  // Label metadata follows selection; the URL-owned value remains the source of truth.
  const [selected, setSelected] = useState<SearchSelectOption | null>(null);
  const pinnedOptions = mode === 'assign' ? assignmentOptions : filterOptions;
  const loadOptions = useCallback(
    async ({ search, offset, limit, signal }: SearchSelectRequest) => {
      const page = await listProjectMemberCandidates(
        tenantId,
        projectId,
        { q: search, offset, limit },
        signal,
      );
      return {
        items: page.items.map((member) => ({ value: member.userId, label: member.displayName })),
        total: page.total,
      };
    },
    [tenantId, projectId],
  );
  const option = !value
    ? null
    : (pinnedOptions.find((item) => item.value === value) ?? {
        value,
        label: selected?.value === value ? selected.label : (selectedLabel ?? '所选成员'),
      });
  return (
    <RemoteSearchSelect
      label={ariaLabel ?? (mode === 'assign' ? '负责人' : '按负责人筛选')}
      placeholder={mode === 'assign' ? '未分配' : '全部负责人'}
      searchPlaceholder="搜索负责人姓名"
      queryKey={['tenant', tenantId, 'project', projectId, 'member-candidates']}
      loadOptions={loadOptions}
      value={option}
      pinnedOptions={pinnedOptions}
      className={cn(mode === 'assign' && 'max-w-[min(10rem,100%)]', className)}
      popupClassName={popupClassName}
      disabled={disabled}
      inline={inline}
      onChange={(next) => {
        setSelected(next);
        onChange(next?.value || null);
      }}
    />
  );
}
