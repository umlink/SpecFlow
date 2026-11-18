import { priorityValues } from '@/lib/work-item-definitions';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { PriorityBadge } from '@/components/business/priority-badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { businessModulesQuery } from '@/features/requirements/business-modules-api';
import { retireTestCase, setTestCaseExecutionStatus, updateTestCase } from './api';
import { executionStatusLabels, TestCaseStatus } from './test-case-status';
import type { TestCaseInlineEdit } from './use-test-case-inline-edit';
import type { TestCaseSummary } from './schemas';

const priorityOptions = priorityValues;
const executionStatusOptions = Object.entries(executionStatusLabels) as [
  'pending' | 'passed' | 'failed',
  string,
][];
const stateOptions = [
  { value: 'active', label: '有效' },
  { value: 'retired', label: '已停用' },
] as const;

function InlineField({
  label,
  current,
  options,
  edit,
  pending,
  onSelect,
  children,
}: {
  label: string;
  current: string;
  options: readonly { value: string; label: ReactNode }[];
  edit: TestCaseInlineEdit;
  pending: boolean;
  onSelect: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={edit.disabled || pending}
        aria-label={label}
        render={
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-7 min-w-0 max-w-full gap-1 px-2"
          />
        }
      >
        {children}
        {pending ? (
          <Spinner className="size-3 text-muted-foreground" />
        ) : (
          <ChevronDown
            data-icon="inline-end"
            className="text-muted-foreground"
            aria-hidden="true"
          />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-max min-w-(--anchor-width) max-w-64">
        <DropdownMenuRadioGroup
          value={current}
          onValueChange={(next: unknown) => {
            if (typeof next === 'string' && next !== current) onSelect(next);
          }}
        >
          {options.map((option) => (
            <DropdownMenuRadioItem
              key={option.value}
              value={option.value}
              disabled={option.value === current}
            >
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function TestCaseExecutionStatusField({
  row,
  edit,
  tenantId,
  projectId,
  onFailed,
}: {
  row: TestCaseSummary;
  edit: TestCaseInlineEdit;
  tenantId: string;
  projectId: string;
  onFailed?: (updated: Awaited<ReturnType<typeof setTestCaseExecutionStatus>>) => void;
}) {
  if (edit.disabled) return <TestCaseStatus status={row.executionStatus} />;
  return (
    <InlineField
      label={`修改用例 ${row.code} 的测试状态`}
      current={row.executionStatus}
      options={executionStatusOptions.map(([value]) => ({
        value,
        label: <TestCaseStatus status={value} />,
      }))}
      edit={edit}
      pending={edit.pendingCaseId === row.id}
      onSelect={(next) => {
        void edit
          .save(row, (key) =>
            setTestCaseExecutionStatus(
              tenantId,
              projectId,
              row.id,
              { version: row.version, status: next as 'pending' | 'passed' | 'failed' },
              key,
            ),
          )
          .then((updated) => {
            if (next === 'failed' && updated?.executionStatus === 'failed') onFailed?.(updated);
          });
      }}
    >
      <TestCaseStatus status={row.executionStatus} />
    </InlineField>
  );
}

export function TestCaseStateField({
  row,
  edit,
  tenantId,
  projectId,
}: {
  row: TestCaseSummary;
  edit: TestCaseInlineEdit;
  tenantId: string;
  projectId: string;
}) {
  const label = row.state === 'active' ? '有效' : '已停用';
  if (edit.disabled) return <span className="text-sm">{label}</span>;
  return (
    <InlineField
      label={`修改用例 ${row.code} 的用例状态`}
      current={row.state}
      options={stateOptions}
      edit={edit}
      pending={edit.pendingCaseId === row.id}
      onSelect={(next) => {
        void edit.save(row, (key) =>
          retireTestCase(
            tenantId,
            projectId,
            row.id,
            { version: row.version },
            next === 'retired' ? 'retire' : 'restore',
            key,
          ),
        );
      }}
    >
      <span className="truncate text-sm">{label}</span>
    </InlineField>
  );
}

export function TestCasePriorityField({
  row,
  edit,
  tenantId,
  projectId,
}: {
  row: TestCaseSummary;
  edit: TestCaseInlineEdit;
  tenantId: string;
  projectId: string;
}) {
  if (edit.disabled) return <PriorityBadge priority={row.priority} />;
  return (
    <InlineField
      label={`修改用例 ${row.code} 的优先级`}
      current={row.priority}
      options={priorityOptions.map((priority) => ({
        value: priority,
        label: <PriorityBadge priority={priority} />,
      }))}
      edit={edit}
      pending={edit.pendingCaseId === row.id}
      onSelect={(next) => {
        void edit.save(row, (key) =>
          updateTestCase(
            tenantId,
            projectId,
            row.id,
            { version: row.version, priority: next as 'P0' | 'P1' | 'P2' | 'P3' },
            key,
          ),
        );
      }}
    >
      <PriorityBadge priority={row.priority} />
    </InlineField>
  );
}

export function TestCaseModuleField({
  row,
  edit,
  tenantId,
  projectId,
}: {
  row: TestCaseSummary;
  edit: TestCaseInlineEdit;
  tenantId: string;
  projectId: string;
}) {
  const modules = useQuery(businessModulesQuery(tenantId, projectId, row.requirementId));
  const currentName = row.businessModule?.name ?? '未分类';
  const options = (modules.data?.items ?? []).map((item) => ({
    value: item.id,
    label: item.name,
  }));
  if (edit.disabled) return <span className="block truncate text-sm">{currentName}</span>;
  return (
    <InlineField
      label={`修改用例 ${row.code} 的业务模块`}
      current={row.businessModule?.id ?? ''}
      options={options}
      edit={edit}
      pending={edit.pendingCaseId === row.id}
      onSelect={(next) => {
        void edit.save(row, (key) =>
          updateTestCase(
            tenantId,
            projectId,
            row.id,
            { version: row.version, businessModuleId: next },
            key,
          ),
        );
      }}
    >
      <span className="truncate text-sm">{currentName}</span>
    </InlineField>
  );
}
