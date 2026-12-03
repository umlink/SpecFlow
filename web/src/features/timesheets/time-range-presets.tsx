import { DateRangeSelect } from '@/components/common/date-range-select';
import { shiftDate, weekStart } from './calendar';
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
  const presets = timeRangePresets(today);
  const matching = presets.filter(
    (preset) =>
      preset.range.startDate === range.startDate && preset.range.endDate === range.endDate,
  );
  const selectedPreset =
    period === 'custom'
      ? undefined
      : (matching.find((preset) => preset.id === period) ?? matching[0]);
  return (
    <DateRangeSelect
      range={range}
      today={today}
      period={selectedPreset?.id ?? 'custom'}
      presets={presets}
      onPreset={(next) => {
        const preset = presets.find(({ id }) => id === next);
        if (preset) onApply(preset.range, preset.id);
      }}
      onCustom={(next) => onApply(next, 'custom')}
    />
  );
}
