import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { shiftDate, weekStart } from './calendar';
import { TimeRangeFilter } from './time-range-filter';
import type { DateRange } from './schemas';

type Preset = { id: string; label: string; range: DateRange };

export function timeRangePresets(today: string): Preset[] {
  const thisWeek = weekStart(today);
  return [
    { id: 'this-week', label: '本周', range: { startDate: thisWeek, endDate: today } },
    {
      id: 'last-week',
      label: '上周',
      range: { startDate: shiftDate(thisWeek, -7), endDate: shiftDate(thisWeek, -1) },
    },
    {
      id: 'last-7',
      label: '近 7 天',
      range: { startDate: shiftDate(today, -6), endDate: today },
    },
    {
      id: 'last-30',
      label: '近 30 天',
      range: { startDate: shiftDate(today, -29), endDate: today },
    },
  ];
}

/** 预设区间直接生效；自定义区间在弹层内校验后应用。 */
export function TimeRangePresets({
  range,
  today,
  onApply,
  className,
}: {
  range: DateRange;
  today: string;
  onApply: (range: DateRange) => void;
  className?: string;
}) {
  const [customOpen, setCustomOpen] = useState(false);
  const presets = timeRangePresets(today);
  const activeId = presets.find(
    (preset) =>
      preset.range.startDate === range.startDate && preset.range.endDate === range.endDate,
  )?.id;
  return (
    <div className={cn('flex min-w-0 flex-wrap items-center gap-2', className)}>
      <div
        role="group"
        aria-label="统计区间"
        className="flex flex-wrap items-center gap-0.5 rounded-lg border p-0.5"
      >
        {presets.map((preset) => (
          <Button
            key={preset.id}
            type="button"
            size="sm"
            variant={activeId === preset.id ? 'secondary' : 'ghost'}
            aria-pressed={activeId === preset.id}
            onClick={() => onApply(preset.range)}
          >
            {preset.label}
          </Button>
        ))}
        <Dialog open={customOpen} onOpenChange={setCustomOpen}>
          <DialogTrigger
            render={
              <Button
                type="button"
                size="sm"
                variant={activeId === undefined ? 'secondary' : 'ghost'}
                aria-pressed={activeId === undefined}
              />
            }
          >
            自定义
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>自定义统计区间</DialogTitle>
              <DialogDescription>按工作日期统计，最多查看到今天。</DialogDescription>
            </DialogHeader>
            <TimeRangeFilter
              key={`${range.startDate}:${range.endDate}`}
              range={range}
              today={today}
              onApply={(value) => {
                onApply(value);
                setCustomOpen(false);
              }}
            />
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}
