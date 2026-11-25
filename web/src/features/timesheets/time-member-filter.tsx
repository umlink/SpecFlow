import { useCallback, useState } from 'react';
import {
  RemoteSearchSelect,
  type SearchSelectOption,
  type SearchSelectRequest,
} from '@/components/common/remote-search-select';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';
import { listProjectMemberCandidates } from '@/features/projects';

const pinnedOptions: SearchSelectOption[] = [
  { value: 'all', label: '项目整体' },
  { value: 'mine', label: '仅本人' },
];

/** 管理者可搜索成员；普通成员只在项目整体与本人汇总之间切换。 */
export function TimeMemberFilter({
  tenantId,
  projectId,
  canManage,
  value,
  selectedLabel,
  onChange,
  className,
}: {
  tenantId: string;
  projectId: string;
  canManage: boolean;
  value: string;
  selectedLabel?: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const [selected, setSelected] = useState<SearchSelectOption | null>(null);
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
  if (!canManage) {
    return (
      <Select value={value} onValueChange={(next) => onChange(next ?? 'all')}>
        <SelectTrigger aria-label="工时成员筛选" className={className}>
          <SelectValue>{value === 'mine' ? '仅本人' : '项目整体'}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">项目整体</SelectItem>
          <SelectItem value="mine">仅本人</SelectItem>
        </SelectContent>
      </Select>
    );
  }
  const member =
    selected?.value === value ? selected : { value, label: selectedLabel ?? '所选成员' };
  const option = pinnedOptions.find((candidate) => candidate.value === value) ?? member;
  return (
    <RemoteSearchSelect
      label="工时成员筛选"
      placeholder="项目整体"
      searchPlaceholder="搜索成员姓名"
      queryKey={['tenant', tenantId, 'project', projectId, 'time-member-filter']}
      loadOptions={loadOptions}
      value={option}
      pinnedOptions={pinnedOptions}
      onChange={(next) => {
        setSelected(next);
        onChange(next?.value ?? 'all');
      }}
      className={className}
    />
  );
}
