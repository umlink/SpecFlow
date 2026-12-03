import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { shiftDate, weekStart } from './calendar';

function MonthOptions({
  start,
  today,
  onSelect,
}: {
  start: string;
  today: string;
  onSelect: (date: string) => void;
}) {
  const [year, setYear] = useState(Number(start.slice(0, 4)));
  return (
    <>
      <div className="flex items-center justify-between">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="上一年"
          disabled={year <= 1}
          onClick={() => setYear(year - 1)}
        >
          <ChevronLeft />
        </Button>
        <span aria-live="polite" className="font-semibold tabular-nums">
          {year} 年
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="下一年"
          disabled={year >= Number(today.slice(0, 4))}
          onClick={() => setYear(year + 1)}
        >
          <ChevronRight />
        </Button>
      </div>
      <div className="grid grid-cols-3 gap-1">
        {Array.from({ length: 12 }, (_, index) => {
          const month = index + 1;
          const date = String(year).padStart(4, '0') + '-' + String(month).padStart(2, '0') + '-01';
          return (
            <Button
              key={month}
              size="sm"
              variant={date === start ? 'default' : 'ghost'}
              aria-pressed={date === start}
              disabled={date > today}
              onClick={() => onSelect(date)}
            >
              {month} 月
            </Button>
          );
        })}
      </div>
    </>
  );
}

export function TimePeriodPicker({
  mode,
  start,
  today,
  onSelect,
  children,
}: {
  mode: 'week' | 'month';
  start: string;
  today: string;
  onSelect: (date: string) => void;
  children: string;
}) {
  const [open, setOpen] = useState(false);
  const label = mode === 'week' ? '选择周' : '选择月份';
  function select(date: string) {
    setOpen(false);
    if (date !== start) onSelect(date);
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            aria-label={label + '，' + children}
            className="border-field-border bg-field-surface font-medium focus-visible:control-focus"
          >
            <CalendarDays aria-hidden="true" />
            {children}
            <ChevronDown aria-hidden="true" className="size-3.5 text-muted-foreground" />
          </Button>
        }
      />
      <PopoverContent
        align="start"
        aria-label={label}
        className={mode === 'week' ? 'w-auto p-0' : 'w-60 p-2'}
      >
        {mode === 'month' ? (
          <MonthOptions start={start} today={today} onSelect={select} />
        ) : (
          <Calendar
            mode="range"
            locale={zhCN}
            weekStartsOn={1}
            captionLayout="dropdown"
            defaultMonth={parseISO(start)}
            endMonth={parseISO(today)}
            today={parseISO(today)}
            selected={{ from: parseISO(start), to: parseISO(shiftDate(start, 6)) }}
            disabled={{ after: parseISO(today) }}
            onSelect={(_range, day) => select(weekStart(format(day, 'yyyy-MM-dd')))}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}
