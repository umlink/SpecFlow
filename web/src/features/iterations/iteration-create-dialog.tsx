import { DiscardDraftDialog } from '@/components/common/discard-draft-dialog';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { DatePicker } from '@/components/common/date-picker';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { useProjectAccess } from '@/features/projects';
import { useLayoutEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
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
import { usePendingCreate } from '@/hooks/use-pending-create';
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
  const { canWrite, canManage, userId } = useProjectAccess(tenantId, projectId);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [open, setOpen] = useState(false);
  const [dateRangeError, setDateRangeError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const creation = usePendingCreate(
    JSON.stringify([userId, tenantId, projectId, 'create-iteration']),
    iterationFormSchema,
    (values, key) => createIteration(tenantId, projectId, values, key),
  );
  const emptyValues: IterationFormValues = {
    name: '',
    goalMd: '',
    plannedStartDate: '',
    plannedEndDate: '',
  };
  const form = useForm<IterationFormValues>({
    resolver: zodResolver(iterationFormSchema),
    defaultValues: creation.pending ?? emptyValues,
  });
  const { errors, isSubmitting, isDirty } = form.formState;
  const frozen = !canWrite || !canManage || Boolean(creation.pending) || creation.saving;
  function close() {
    setOpen(false);
    setConfirmDiscard(false);
    creation.dismiss();
    setDateRangeError(null);
    form.reset(emptyValues);
  }
  function changeOpen(next: boolean) {
    if (creation.saving || isSubmitting) return;
    if (next) {
      if (creation.pending) {
        form.reset(creation.pending);
      }
      setOpen(true);
    } else if (creation.pending) {
      creation.dismiss();
      setOpen(false);
    } else if (isDirty) setConfirmDiscard(true);
    else close();
  }
  async function submit(values: IterationFormValues) {
    if (!canWrite || !canManage) return;
    const iteration = await creation.submit(values);
    if (!iteration) return;
    if (mounted.current) {
      close();
      onCreated(iteration);
    }
    void invalidateIterationScope(queryClient, tenantId, projectId, iteration.id).catch(
      () => undefined,
    );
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
        className="flex max-h-[85dvh] flex-col overflow-hidden sm:max-w-[612px]"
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
            if (creation.pending) {
              event.preventDefault();
              void submit(creation.pending);
              return;
            }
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
                  disabled={frozen}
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
                    disabled={frozen}
                    id="iteration-start"
                    ariaLabel="计划开始"
                    value={useWatch({ control: form.control, name: 'plannedStartDate' }) || null}
                    onChange={(value) =>
                      form.setValue('plannedStartDate', value ?? '', {
                        shouldValidate: true,
                        shouldDirty: true,
                      })
                    }
                  />
                  <FieldError errors={[errors.plannedStartDate]} />
                </Field>
                <Field data-invalid={Boolean(errors.plannedEndDate)}>
                  <FieldLabel htmlFor="iteration-end">计划结束</FieldLabel>
                  <DatePicker
                    disabled={frozen}
                    id="iteration-end"
                    ariaLabel="计划结束"
                    value={useWatch({ control: form.control, name: 'plannedEndDate' }) || null}
                    onChange={(value) =>
                      form.setValue('plannedEndDate', value ?? '', {
                        shouldValidate: true,
                        shouldDirty: true,
                      })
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
                      disabled={frozen}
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
          </ScrollArea>
          <DialogFooter className="shrink-0 flex-row flex-wrap justify-end">
            <Button
              type="button"
              variant="secondary"
              disabled={creation.saving}
              onClick={() => changeOpen(false)}
            >
              {creation.pending ? '收起' : '取消'}
            </Button>
            <Button
              type="submit"
              busy={creation.saving || isSubmitting}
              busyLabel="提交中…"
              disabled={creation.saving || isSubmitting || !canWrite || !canManage}
            >
              {creation.expired ? '核对过期记录' : creation.pending ? '重试原提交' : '创建迭代'}
            </Button>
          </DialogFooter>
        </form>
        {confirmDiscard && (
          <DiscardDraftDialog onCancel={() => setConfirmDiscard(false)} onDiscard={close} />
        )}
        <FeedbackDialog
          message={creation.error}
          type={creation.expired ? 'confirm' : creation.pending ? 'warning' : 'error'}
          title={creation.pending ? '创建结果待确认' : '创建迭代未完成'}
          onClose={creation.dismiss}
          cancelLabel="返回"
          confirmLabel="已核对，清除本地记录"
          destructive
          onConfirm={() => {
            creation.clearExpired();
            close();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
