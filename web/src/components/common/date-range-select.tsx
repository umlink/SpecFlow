import { useId, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { DatePicker } from './date-picker';
import { FeedbackDialog } from './error-dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './option-dropdown';

const dateRangeSchema = z.object({ startDate: z.iso.date(), endDate: z.iso.date() });
export type DateRange = z.infer<typeof dateRangeSchema>;

export function DateRangeSelect({
  presets,
  period,
  range,
  today,
  maxDays,
  ariaLabel = '统计区间',
  onPreset,
  onCustom,
}: {
  presets: readonly { id: string; label: string }[];
  period: string;
  range: DateRange | null;
  today?: string;
  maxDays?: number;
  ariaLabel?: string;
  onPreset: (period: string) => void;
  onCustom: (range: DateRange) => void;
}) {
  const [customOpen, setCustomOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const rangeId = useId();
  const periodLabel = presets.find((preset) => preset.id === period)?.label ?? '自定义';
  const label = range ? `${periodLabel}：${range.startDate}至${range.endDate}` : periodLabel;

  return (
    <>
      <Select
        value={period}
        onValueChange={(next) => {
          if (next && next !== 'custom') onPreset(next);
        }}
      >
        <SelectTrigger
          ref={trigger}
          aria-label={ariaLabel}
          aria-describedby={rangeId}
          className="max-w-[min(18rem,100%)]"
        >
          <SelectValue>
            <span id={rangeId}>{label}</span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {presets.map(({ id, label }) => (
            <SelectItem key={id} value={id} closeOnClick>
              {label}
            </SelectItem>
          ))}
          <SelectItem value="custom" closeOnClick onClick={() => setCustomOpen(true)}>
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
            <CustomDateRangeForm
              range={range ?? { startDate: today ?? '', endDate: today ?? '' }}
              today={today}
              maxDays={maxDays}
              onApply={(value) => {
                onCustom(value);
                setCustomOpen(false);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function CustomDateRangeForm({
  range,
  today,
  maxDays,
  onApply,
}: {
  range: DateRange;
  today?: string;
  maxDays?: number;
  onApply: (range: DateRange) => void;
}) {
  const id = useId();
  const schema = dateRangeSchema.refine(
    ({ startDate, endDate }) =>
      startDate <= endDate &&
      (!today || endDate <= today) &&
      (maxDays === undefined ||
        Date.parse(endDate) - Date.parse(startDate) <= (maxDays - 1) * 86400000),
    {
      path: ['endDate'],
      message: maxDays
        ? `请选择开始不晚于结束、不含未来且最多 ${maxDays} 天的日期范围。`
        : '请选择开始不晚于结束、且不含未来的区间',
    },
  );
  const form = useForm<DateRange>({ resolver: zodResolver(schema), defaultValues: range });
  const [rangeError, setRangeError] = useState<string | null>(null);
  return (
    <form
      className="flex min-w-0 flex-col gap-5"
      noValidate
      onSubmit={(event) => {
        void form.handleSubmit(onApply, (errors) => {
          setRangeError(errors.startDate?.message ?? errors.endDate?.message ?? '日期范围无效。');
        })(event);
      }}
    >
      <FieldGroup className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field data-invalid={Boolean(form.formState.errors.startDate)}>
          <FieldLabel htmlFor={`${id}-start`}>开始日期</FieldLabel>
          <DatePicker
            id={`${id}-start`}
            ariaLabel="开始日期"
            placeholder="开始日期"
            className="w-full min-w-0"
            value={useWatch({ control: form.control, name: 'startDate' })}
            max={today}
            onChange={(value) => form.setValue('startDate', value ?? '', { shouldValidate: true })}
          />
        </Field>
        <Field data-invalid={Boolean(form.formState.errors.endDate)}>
          <FieldLabel htmlFor={`${id}-end`}>结束日期</FieldLabel>
          <DatePicker
            id={`${id}-end`}
            ariaLabel="结束日期"
            placeholder="结束日期"
            className="w-full min-w-0"
            value={useWatch({ control: form.control, name: 'endDate' })}
            max={today}
            onChange={(value) => form.setValue('endDate', value ?? '', { shouldValidate: true })}
          />
        </Field>
      </FieldGroup>
      <FeedbackDialog
        title="日期范围无效"
        message={rangeError}
        onClose={() => setRangeError(null)}
      />
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="secondary" />}>取消</DialogClose>
        <Button type="submit">确认</Button>
      </DialogFooter>
    </form>
  );
}
