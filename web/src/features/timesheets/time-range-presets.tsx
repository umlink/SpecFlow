import { useId, useRef, useState } from 'react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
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

export function TimeRangePresets({
  range,
  today,
  period,
  onApply,
}: {
  range: DateRange;
  today: string;
  period: string | null;
  onApply: (range: DateRange, period: string) => void;
}) {
  const [customOpen, setCustomOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const rangeId = useId();
  const presets = timeRangePresets(today);
  const matching = presets.filter(
    (preset) =>
      preset.range.startDate === range.startDate && preset.range.endDate === range.endDate,
  );
  const selectedPreset =
    period === 'custom'
      ? undefined
      : (matching.find((preset) => preset.id === period) ?? matching[0]);
  const activeId = selectedPreset?.id ?? 'custom';
  const label = `${selectedPreset?.label ?? '自定义'}：${range.startDate}至${range.endDate}`;

  return (
    <>
      <Select
        value={activeId}
        onValueChange={(next) => {
          const preset = presets.find(({ id }) => id === next);
          if (preset) onApply(preset.range, preset.id);
        }}
      >
        <SelectTrigger
          ref={trigger}
          aria-label="统计区间"
          aria-describedby={rangeId}
          className="max-w-[min(18rem,100%)]"
        >
          <SelectValue>
            <span id={rangeId}>{label}</span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {presets.map(({ id, label }) => (
            <SelectItem key={id} value={id}>
              {label}
            </SelectItem>
          ))}
          <SelectItem value="custom" onClick={() => setCustomOpen(true)}>
            自定义
          </SelectItem>
        </SelectContent>
      </Select>
      <Dialog open={customOpen} onOpenChange={setCustomOpen}>
        <DialogContent className="sm:max-w-md" finalFocus={trigger}>
          <DialogHeader>
            <DialogTitle>自定义统计区间</DialogTitle>
          </DialogHeader>
          {customOpen && (
            <TimeRangeFilter
              range={range}
              today={today}
              onApply={(value) => {
                onApply(value, 'custom');
                setCustomOpen(false);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
