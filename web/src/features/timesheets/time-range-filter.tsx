import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/common/date-picker';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { cn } from '@/lib/utils';
import { dateRangeSchema } from './schemas';
import type { DateRange } from './schemas';
export function TimeRangeFilter({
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
  const schema = dateRangeSchema.refine(
    (value) => value.startDate <= value.endDate && value.endDate <= today,
    { path: ['endDate'], message: '请选择开始不晚于结束、且不含未来的区间' },
  );
  const form = useForm<DateRange>({ resolver: zodResolver(schema), defaultValues: range });
  return (
    <form
      className={cn('min-w-0 max-w-full', className)}
      onSubmit={(event) => {
        void form.handleSubmit(onApply)(event);
      }}
    >
      <FieldGroup className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[minmax(140px,1fr)_minmax(140px,1fr)_auto]">
        <Field>
          <FieldLabel htmlFor="time-start">开始日期</FieldLabel>
          <DatePicker
            id="time-start"
            ariaLabel="开始日期"
            value={useWatch({ control: form.control, name: 'startDate' })}
            max={today}
            onChange={(value) => form.setValue('startDate', value ?? '', { shouldValidate: true })}
          />
        </Field>
        <Field data-invalid={Boolean(form.formState.errors.endDate)}>
          <FieldLabel htmlFor="time-end">结束日期</FieldLabel>
          <DatePicker
            id="time-end"
            ariaLabel="结束日期"
            value={useWatch({ control: form.control, name: 'endDate' })}
            max={today}
            onChange={(value) => form.setValue('endDate', value ?? '', { shouldValidate: true })}
          />
          <FieldError>{form.formState.errors.endDate?.message}</FieldError>
        </Field>
        <Button type="submit" size="sm">
          查看区间
        </Button>
      </FieldGroup>
    </form>
  );
}
