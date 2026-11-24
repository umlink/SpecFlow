import { useCallback } from 'react';
import {
  RemoteSearchSelect,
  type SearchSelectOption,
  type SearchSelectRequest,
} from '@/components/common/remote-search-select';
import { listBusinessModuleOptions } from '@/features/requirements/business-modules-api';
export function TestCaseModuleSelect({
  tenantId,
  projectId,
  requirementId,
  value,
  onChange,
  disabled,
  filter = false,
  className,
  popupClassName,
}: {
  tenantId: string;
  projectId: string;
  requirementId?: string;
  value: SearchSelectOption | null;
  onChange: (value: SearchSelectOption | null) => void;
  disabled?: boolean;
  filter?: boolean;
  className?: string;
  popupClassName?: string;
}) {
  const load = useCallback(
    async ({ search, cursor, limit, signal }: SearchSelectRequest) => {
      const page = await listBusinessModuleOptions(
        tenantId,
        projectId,
        {
          q: search,
          ...(requirementId ? { requirementId } : {}),
          ...(cursor ? { cursor } : {}),
          limit,
        },
        signal,
      );
      return {
        items: page.items.map((module) => ({ value: module.id, label: module.name })),
        total: page.total,
        nextCursor: page.pageInfo.nextCursor,
      };
    },
    [tenantId, projectId, requirementId],
  );
  return (
    <RemoteSearchSelect
      label="业务模块"
      placeholder={filter ? '全部业务模块' : '选择业务模块'}
      searchPlaceholder="搜索业务模块"
      className={className}
      popupClassName={popupClassName}
      queryKey={[
        'tenant',
        tenantId,
        'project',
        projectId,
        'business-modules',
        requirementId ?? 'all',
        'options',
      ]}
      loadOptions={load}
      value={value}
      onChange={onChange}
      disabled={disabled || (!filter && !requirementId)}
      pinnedOptions={filter ? [{ value: '', label: '全部业务模块' }] : []}
    />
  );
}
