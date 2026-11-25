import { useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CalendarDays, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/common/date-picker';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';
import { IterationSearchSelect } from '@/features/iterations';
import { ProjectMemberSearchSelect } from './project-member-search-select';
import type { OverviewFilters } from './overview-filters';
import type { ProjectOverviewSummary } from './schemas';

export function ProjectOverviewFilters({
  tenantId,
  projectId,
  filters,
  data,
  onChange,
  onReset,
}: {
  tenantId: string;
  projectId: string;
  filters: OverviewFilters;
  data?: ProjectOverviewSummary;
  onChange: (changes: Record<string, string | null>) => void;
  onReset: () => void;
}) {
  const [custom, setCustom] = useState(false);
  const mineId = useId();
  const today = data
    ? new Intl.DateTimeFormat('en-CA', {
        timeZone: data.timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(data.dataAsOf))
    : undefined;
  return (
    <section aria-label="概览筛选" className="po-filters">
      <div className="po-filter-row">
        <Select
          value={custom ? 'custom' : (filters.period ?? 'all')}
          onValueChange={(value) => {
            if (value === 'custom') setCustom(true);
            else if (value) {
              setCustom(false);
              onChange({ period: value, startDate: null, endDate: null });
            }
          }}
        >
          <SelectTrigger aria-label="时间范围">
            <CalendarDays className="size-3.5" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all" closeOnClick>
              全部时间
            </SelectItem>
            <SelectItem value="week" closeOnClick>
              本周
            </SelectItem>
            <SelectItem value="month" closeOnClick>
              本月
            </SelectItem>
            <SelectItem value="last30" closeOnClick>
              近 30 天
            </SelectItem>
            <SelectItem value="custom" closeOnClick>
              自定义时间
            </SelectItem>
          </SelectContent>
        </Select>
        <IterationSearchSelect
          tenantId={tenantId}
          projectId={projectId}
          value={filters.iteration ?? ''}
          selectedLabel={data?.scope.iteration?.name}
          onChange={(value) => onChange({ iteration: value })}
        />
        <ProjectMemberSearchSelect
          tenantId={tenantId}
          projectId={projectId}
          value={filters.assignee ?? ''}
          selectedLabel={data?.scope.assignee?.displayName}
          onChange={(value) => onChange({ assignee: value })}
        />
        <label
          htmlFor={mineId}
          className="inline-flex h-7 cursor-pointer items-center gap-2 px-2 text-[13px]"
        >
          <Checkbox
            id={mineId}
            checked={filters.assignee === 'me'}
            onCheckedChange={(checked) => onChange({ assignee: checked ? 'me' : null })}
          />
          仅看我的
        </label>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setCustom(false);
            onReset();
          }}
        >
          <RotateCcw />
          重置
        </Button>
      </div>
      {(custom || filters.period === 'custom') && (
        <CustomRange
          key={`${filters.startDate}:${filters.endDate}`}
          today={today}
          startDate={filters.startDate ?? today ?? ''}
          endDate={filters.endDate ?? today ?? ''}
          onApply={({ startDate, endDate }) => {
            setCustom(false);
            onChange({ period: 'custom', startDate, endDate });
          }}
          onCancel={custom && filters.period !== 'custom' ? () => setCustom(false) : undefined}
        />
      )}
      <p className="po-filter-hint">
        时间范围用于延期任务的截止日期；数量、负载和问题列表展示当前状态，累计工时不受日期范围限制。取消项不计入统计。
      </p>
    </section>
  );
}

function CustomRange({
  today,
  startDate,
  endDate,
  onApply,
  onCancel,
}: {
  today?: string;
  startDate: string;
  endDate: string;
  onApply: (value: { startDate: string; endDate: string }) => void;
  onCancel?: () => void;
}) {
  const id = useId();
  const schema = z
    .object({
      startDate: z.iso.date('请输入有效开始日期'),
      endDate: z.iso.date('请输入有效结束日期'),
    })
    .refine(
      (value) =>
        value.startDate <= value.endDate &&
        (!today || value.endDate <= today) &&
        Date.parse(value.endDate) - Date.parse(value.startDate) <= 365 * 86400000,
      { path: ['endDate'], message: '请选择开始不晚于结束、不含未来且最多 366 天的日期范围。' },
    );
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { startDate, endDate } });
  const [rangeError, setRangeError] = useState<string | null>(null);
  return (
    <form
      className="po-custom-range"
      noValidate
      onSubmit={(event) => {
        void form.handleSubmit(onApply, (errors) => {
          setRangeError(errors.startDate?.message ?? errors.endDate?.message ?? '日期范围无效。');
        })(event);
      }}
    >
      <label htmlFor={`${id}-start`}>
        开始日期
        <DatePicker
          id={`${id}-start`}
          ariaLabel="开始日期"
          max={today}
          value={useWatch({ control: form.control, name: 'startDate' }) || null}
          onChange={(value) => form.setValue('startDate', value ?? '', { shouldValidate: true })}
        />
      </label>
      <label htmlFor={`${id}-end`}>
        结束日期
        <DatePicker
          id={`${id}-end`}
          ariaLabel="结束日期"
          max={today}
          value={useWatch({ control: form.control, name: 'endDate' }) || null}
          onChange={(value) => form.setValue('endDate', value ?? '', { shouldValidate: true })}
        />
      </label>
      <Button size="sm" type="submit">
        应用时间
      </Button>
      {onCancel && (
        <Button size="sm" variant="ghost" onClick={onCancel}>
          取消
        </Button>
      )}
      <FeedbackDialog
        title="日期范围无效"
        message={rangeError}
        onClose={() => setRangeError(null)}
      />
    </form>
  );
}
