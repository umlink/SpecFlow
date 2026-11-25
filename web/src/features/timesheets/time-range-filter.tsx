import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/common/date-picker';
import { DialogClose, DialogFooter } from '@/components/ui/dialog';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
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
      className="flex min-w-0 flex-col gap-5"
      noValidate
      onSubmit={(event) => {
        void form.handleSubmit(onApply)(event);
      }}
    >
      <FieldGroup className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field data-invalid={Boolean(form.formState.errors.startDate)}>
          <FieldLabel htmlFor="time-start">开始日期</FieldLabel>
          <DatePicker
            id="time-start"
            ariaLabel="开始日期"
            placeholder="开始日期"
            className="w-full min-w-0"
            value={useWatch({ control: form.control, name: 'startDate' })}
            max={today}
            onChange={(value) => form.setValue('startDate', value ?? '', { shouldValidate: true })}
          />
          <FieldError>{form.formState.errors.startDate?.message}</FieldError>
        </Field>
        <Field data-invalid={Boolean(form.formState.errors.endDate)}>
          <FieldLabel htmlFor="time-end">结束日期</FieldLabel>
          <DatePicker
            id="time-end"
            ariaLabel="结束日期"
            placeholder="结束日期"
            className="w-full min-w-0"
            value={useWatch({ control: form.control, name: 'endDate' })}
            max={today}
            onChange={(value) => form.setValue('endDate', value ?? '', { shouldValidate: true })}
          />
          <FieldError>{form.formState.errors.endDate?.message}</FieldError>
        </Field>
      </FieldGroup>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="secondary" />}>取消</DialogClose>
        <Button type="submit">确认</Button>
      </DialogFooter>
    </form>
  );
}
