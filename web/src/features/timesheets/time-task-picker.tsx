import { FeedbackDialog } from '@/components/common/error-dialog';
import { useId, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { timeTaskOptionsQuery } from './queries';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';

export function TimeTaskPicker({
  tenantId,
  projectId,
  value,
  onChange,
  disabled = false,
  enabled = true,
  emptyValue = 'none',
  emptyLabel = '非任务工时',
}: {
  tenantId: string;
  projectId: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  enabled?: boolean;
  emptyValue?: string;
  emptyLabel?: string;
}) {
  const [code, setCode] = useState(''),
    id = useId();
  const tasks = useInfiniteQuery(timeTaskOptionsQuery(tenantId, projectId, code, enabled));
  const options = tasks.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <Field>
      <FieldLabel htmlFor={id}>关联任务</FieldLabel>
      <Input
        id={id}
        placeholder="按任务编码查找，如 FLOW-T-1"
        value={code}
        disabled={disabled}
        onChange={(event) => setCode(event.target.value.trim())}
      />
      <Select
        value={value}
        disabled={disabled}
        onValueChange={(next) => onChange(next ?? emptyValue)}
      >
        <SelectTrigger aria-label="工时关联任务">
          <SelectValue>
            {value === emptyValue
              ? emptyLabel
              : (options.find((item) => item.id === value)?.title ?? '所选任务')}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectItem value={emptyValue}>{emptyLabel}</SelectItem>
            {value !== emptyValue && !options.some((item) => item.id === value) && (
              <SelectItem value={value}>所选任务</SelectItem>
            )}
            {options.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.code} · {item.title}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      {tasks.hasNextPage && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={disabled || tasks.isFetchingNextPage}
          onClick={() => void tasks.fetchNextPage()}
        >
          加载更多任务
        </Button>
      )}
      {tasks.isError && (
        <>
          <FeedbackDialog
            title="任务选项加载失败"
            message="请调整编码或重新加载。"
            eventKey={tasks.error}
          />
          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              void (tasks.isFetchNextPageError ? tasks.fetchNextPage() : tasks.refetch())
            }
          >
            重新加载任务
          </Button>
        </>
      )}
    </Field>
  );
}
