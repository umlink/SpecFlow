import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { dateRangeSchema } from './schemas';
import type { DateRange } from './schemas';
export function TimeRangeFilter({
  range,
  today,
  onApply,
}: {
  range: DateRange;
  today: string;
  onApply: (range: DateRange) => void;
}) {
  const schema = dateRangeSchema.refine(
    (value) => value.startDate <= value.endDate && value.endDate <= today,
    { path: ['endDate'], message: '请选择开始不晚于结束、且不含未来的区间' },
  );
  const form = useForm<DateRange>({ resolver: zodResolver(schema), defaultValues: range });
  return (
    <form
      onSubmit={(event) => {
        void form.handleSubmit(onApply)(event);
      }}
    >
      <FieldGroup className="flex-row flex-wrap items-end gap-3">
        <Field className="w-auto">
          <FieldLabel htmlFor="time-start">开始日期</FieldLabel>
          <Input id="time-start" type="date" max={today} {...form.register('startDate')} />
        </Field>
        <Field data-invalid={Boolean(form.formState.errors.endDate)} className="w-auto">
          <FieldLabel htmlFor="time-end">结束日期</FieldLabel>
          <Input
            id="time-end"
            type="date"
            max={today}
            aria-invalid={Boolean(form.formState.errors.endDate)}
            {...form.register('endDate')}
          />
          <FieldError>{form.formState.errors.endDate?.message}</FieldError>
        </Field>
        <Button type="submit" variant="outline">
          查看区间
        </Button>
      </FieldGroup>
    </form>
  );
}
