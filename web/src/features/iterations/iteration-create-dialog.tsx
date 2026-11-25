import { FeedbackDialog } from '@/components/common/error-dialog';
import { DatePicker } from '@/components/common/date-picker';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { useProjectAccess } from '@/features/projects';
import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { TitleInput } from '@/components/common/title-input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { ApiError } from '@/lib/api/client';
import { clientErrorCodes } from '@/lib/api/error-codes';
import { createIteration } from './api';
import { invalidateIterationScope } from './queries';
import { iterationFormSchema } from './schemas';
import type { IterationDetail, IterationFormValues } from './schemas';

export function CreateIterationDialog({
  tenantId,
  projectId,
  onCreated,
}: {
  tenantId: string;
  projectId: string;
  onCreated: (iteration: IterationDetail) => void;
}) {
  const { canWrite, canManage } = useProjectAccess(tenantId, projectId);
  const [open, setOpen] = useState(false);
  const [dateRangeError, setDateRangeError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const idempotency = useRef<string | null>(null);
  const form = useForm<IterationFormValues>({
    resolver: zodResolver(iterationFormSchema),
    defaultValues: { name: '', goalMd: '', plannedStartDate: '', plannedEndDate: '' },
  });
  const { errors, isSubmitting } = form.formState;
  const mutation = useMutation({
    mutationFn: (values: IterationFormValues) => {
      const key = (idempotency.current ??= crypto.randomUUID());
      return createIteration(tenantId, projectId, values, key);
    },
  });
  function changeOpen(next: boolean): void {
    if (!next && mutation.isPending) return;
    setOpen(next);
    if (!next) {
      form.reset();
      idempotency.current = null;
    }
  }
  async function submit(values: IterationFormValues): Promise<void> {
    if (mutation.isPending || !canWrite || !canManage) return;
    form.clearErrors('root');
    try {
      const iteration = await mutation.mutateAsync(values);
      idempotency.current = null;
      setOpen(false);
      await invalidateIterationScope(queryClient, tenantId, projectId, iteration.id);
      onCreated(iteration);
    } catch (error) {
      if (error instanceof ApiError && error.code !== clientErrorCodes.NETWORK_ERROR)
        idempotency.current = null;
      form.setError('root', {
        message: error instanceof ApiError ? error.message : '创建迭代未完成，请检查网络后重试。',
      });
    }
  }
  return (
    <Dialog
      open={open}
      disablePointerDismissal
      onOpenChange={(next, details) => {
        if (!next && details.reason === 'escape-key') return;
        changeOpen(next);
      }}
    >
      <DialogTrigger
        disabled={!canWrite || !canManage}
        render={
          <Button type="button" size="sm" className="h-7">
            <Plus data-icon="inline-start" />
            新建迭代
          </Button>
        }
      />
      <DialogContent
        scrollable={false}
        className="flex max-h-[85vh] flex-col overflow-hidden sm:max-w-[612px]"
      >
        <DialogHeader>
          <DialogTitle className="text-lg">新建迭代</DialogTitle>
          <DialogDescription>
            迭代初始为计划中；开始后同项目同时最多一个进行中迭代。
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex min-h-0 flex-col gap-4"
          noValidate
          onSubmit={(event) => {
            void form.handleSubmit(submit, ({ plannedEndDate }) => {
              if (plannedEndDate?.type === 'custom')
                setDateRangeError(plannedEndDate.message ?? null);
            })(event);
          }}
        >
          <ScrollArea className="min-h-0" viewportClassName="p-1" contentClassName="space-y-4">
            <FieldGroup>
              <Field data-invalid={Boolean(errors.name)}>
                <FieldLabel htmlFor="iteration-name">名称</FieldLabel>
                <TitleInput
                  id="iteration-name"
                  placeholder="如 Sprint 12"
                  aria-invalid={Boolean(errors.name)}
                  {...form.register('name')}
                />
                <FieldError errors={[errors.name]} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field data-invalid={Boolean(errors.plannedStartDate)}>
                  <FieldLabel htmlFor="iteration-start">计划开始</FieldLabel>
                  <DatePicker
                    id="iteration-start"
                    ariaLabel="计划开始"
                    value={useWatch({ control: form.control, name: 'plannedStartDate' }) || null}
                    onChange={(value) =>
                      form.setValue('plannedStartDate', value ?? '', { shouldValidate: true })
                    }
                  />
                  <FieldError errors={[errors.plannedStartDate]} />
                </Field>
                <Field data-invalid={Boolean(errors.plannedEndDate)}>
                  <FieldLabel htmlFor="iteration-end">计划结束</FieldLabel>
                  <DatePicker
                    id="iteration-end"
                    ariaLabel="计划结束"
                    value={useWatch({ control: form.control, name: 'plannedEndDate' }) || null}
                    onChange={(value) =>
                      form.setValue('plannedEndDate', value ?? '', { shouldValidate: true })
                    }
                  />
                  <FieldError
                    errors={[
                      errors.plannedEndDate?.type === 'custom' ? undefined : errors.plannedEndDate,
                    ]}
                  />
                </Field>
              </div>
              <Field data-invalid={Boolean(errors.goalMd)}>
                <FieldLabel>目标（Markdown，可选）</FieldLabel>
                <Controller
                  control={form.control}
                  name="goalMd"
                  render={({ field }) => (
                    <MarkdownEditor
                      value={field.value ?? ''}
                      onChange={field.onChange}
                      ariaLabel="迭代目标"
                      height={160}
                      disabled={mutation.isPending || !canWrite}
                      placeholder="本迭代要达成的目标；支持 Markdown"
                    />
                  )}
                />
                <FieldError errors={[errors.goalMd]} />
              </Field>
            </FieldGroup>
            <FeedbackDialog
              title="日期范围无效"
              message={dateRangeError}
              onClose={() => setDateRangeError(null)}
            />
            {errors.root?.message && (
              <FeedbackDialog title="创建迭代未完成" message={errors.root.message} />
            )}
          </ScrollArea>
          <DialogFooter className="shrink-0 border-t pt-4">
            <Button
              type="button"
              variant="secondary"
              disabled={mutation.isPending}
              onClick={() => changeOpen(false)}
            >
              取消
            </Button>
            <Button
              type="submit"
              busy={mutation.isPending || isSubmitting}
              busyLabel="提交中…"
              disabled={mutation.isPending || isSubmitting || !canWrite || !canManage}
            >
              创建迭代
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
