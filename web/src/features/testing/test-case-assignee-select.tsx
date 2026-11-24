import { useCallback } from 'react';
import {
  RemoteSearchSelect,
  type SearchSelectOption,
  type SearchSelectRequest,
} from '@/components/common/remote-search-select';
import { listProjectMemberCandidates } from '@/features/projects/api';

export function TestCaseAssigneeSelect({
  tenantId,
  projectId,
  value,
  onChange,
  disabled,
  filter = false,
  className,
  popupClassName,
}: {
  tenantId: string;
  projectId: string;
  value: SearchSelectOption | null;
  onChange: (value: SearchSelectOption | null) => void;
  disabled?: boolean;
  filter?: boolean;
  className?: string;
  popupClassName?: string;
}) {
  const load = useCallback(
    async ({ search, cursor, limit, signal }: SearchSelectRequest) => {
      const offset = Number(cursor ?? 0);
      const page = await listProjectMemberCandidates(
        tenantId,
        projectId,
        { q: search, offset, limit },
        signal,
      );
      return {
        items: page.items.map((member) => ({ value: member.userId, label: member.displayName })),
        total: page.total,
        nextCursor:
          offset + page.items.length < page.total ? String(offset + page.items.length) : null,
      };
    },
    [tenantId, projectId],
  );
  return (
    <RemoteSearchSelect
      label="责任人"
      placeholder={filter ? '全部责任人' : '选择责任人'}
      searchPlaceholder="搜索项目成员"
      className={className}
      popupClassName={popupClassName}
      queryKey={['tenant', tenantId, 'project', projectId, 'case-assignees']}
      loadOptions={load}
      value={value}
      onChange={onChange}
      disabled={disabled}
      pinnedOptions={filter ? [{ value: '', label: '全部责任人' }] : []}
    />
  );
}
