import { useId } from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DateRangeSelect, type DateRange } from '@/components/common/date-range-select';
import { Checkbox } from '@/components/ui/checkbox';
import { IterationSearchSelect } from '@/features/iterations';
import { ProjectMemberSearchSelect } from './project-member-search-select';
import type { OverviewFilters } from './overview-filters';
import type { ProjectOverviewSummary } from './schemas';

const overviewPresets = [
  { id: 'all', label: '全部时间' },
  { id: 'week', label: '本周' },
  { id: 'month', label: '本月' },
  { id: 'last30', label: '近 30 天' },
];
const maxCustomDays = 366;

export function ProjectOverviewFilters({
  tenantId,
  projectId,
  filters,
  data,
  dateRange,
  onChange,
  onReset,
}: {
  tenantId: string;
  projectId: string;
  filters: OverviewFilters;
  data?: ProjectOverviewSummary;
  dateRange?: DateRange | null;
  onChange: (changes: Record<string, string | null>) => void;
  onReset: () => void;
}) {
  const mineId = useId();
  const today = data
    ? new Intl.DateTimeFormat('en-CA', {
        timeZone: data.timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(data.dataAsOf))
    : undefined;
  const range =
    filters.period === 'custom' && filters.startDate && filters.endDate
      ? { startDate: filters.startDate, endDate: filters.endDate }
      : (dateRange ?? null);
  return (
    <section aria-label="概览筛选" className="po-filters">
      <div className="po-filter-row">
        <DateRangeSelect
          ariaLabel="时间范围"
          period={filters.period ?? 'all'}
          presets={overviewPresets}
          range={range}
          today={today}
          maxDays={maxCustomDays}
          onPreset={(period) => onChange({ period, startDate: null, endDate: null })}
          onCustom={({ startDate, endDate }) => onChange({ period: 'custom', startDate, endDate })}
        />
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
        <Button size="sm" variant="ghost" onClick={onReset}>
          <RotateCcw />
          重置
        </Button>
      </div>
      <p className="po-filter-hint">
        时间范围用于延期任务的截止日期；数量、负载和问题列表展示当前状态，累计工时不受日期范围限制。取消项不计入统计。
      </p>
    </section>
  );
}
