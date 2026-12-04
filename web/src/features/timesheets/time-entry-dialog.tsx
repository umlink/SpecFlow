import { FeedbackDialog } from '@/components/common/error-dialog';
import { DatePicker } from '@/components/common/date-picker';
import { EditIcon } from '@/components/common/edit-icon';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { TimeTaskPicker } from './time-task-picker';
import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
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
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ApiError, isWriteOutcomeUnknown } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { createTimeEntry, updateTimeEntry } from './api';
import { entryFormSchema } from './calendar';
import type { EntryFormValues } from './calendar';
import { invalidateTime } from './queries';
import { useSession } from '@/lib/auth/session';
import type { TimeEntry, TimePolicy } from './schemas';

function EntryNavigationGuard({
  dirty,
  busy,
  uncertain,
}: {
  dirty: boolean;
  busy: boolean;
  uncertain: boolean;
}) {
  return (
    <UnsavedNavigation
      dirty={dirty || busy || uncertain}
      saving={busy}
      description={
        busy
          ? '请等待保存结果后再离开。'
          : uncertain
            ? '结果尚未确定。离开后请先刷新记录确认结果，避免重复录入。'
            : '离开会丢失尚未保存的工时内容。'
      }
    />
  );
}

export function TimeEntryDialog({
  tenantId,
  projectId,
  policy,
  entry,
  fixedTask,
  initialTaskId,
  date,
  disabled = false,
  recordUserId,
  defaultOpen = false,
  hideTrigger = false,
  triggerVariant = 'outline',
  onClose,
}: {
  tenantId: string;
  projectId: string;
  policy: TimePolicy;
  entry?: TimeEntry;
  fixedTask?: string | null;
  initialTaskId?: string;
  date?: string;
  disabled?: boolean;
  recordUserId?: string;
  defaultOpen?: boolean;
  hideTrigger?: boolean;
  triggerVariant?: 'outline' | 'link' | 'icon';
  onClose?: () => void;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const iconTrigger = Boolean(entry && triggerVariant === 'icon');
  const editVariant = triggerVariant === 'icon' ? 'ghost' : triggerVariant;
  const [unknown, setUnknown] = useState(false);
  const queryClient = useQueryClient();
  const session = useSession();
  const sendRequest = useRef<(() => Promise<TimeEntry>) | null>(null);
  const busy = useRef(false);
  const form = useForm<EntryFormValues>({
    resolver: zodResolver(entryFormSchema(policy)),
    defaultValues: {
      taskId: entry?.taskId ?? fixedTask ?? initialTaskId ?? 'none',
      workDate: entry?.workDate ?? date ?? policy.today,
      hours: entry?.hours ?? '',
      note: entry?.note ?? '',
    },
  });
  const taskId = useWatch({ control: form.control, name: 'taskId' });
  const mutation = useMutation({
    mutationFn: async (values: EntryFormValues) => {
      if (sendRequest.current) return sendRequest.current();
      const key = crypto.randomUUID();
      const body = {
        taskId: values.taskId === 'none' ? null : values.taskId,
        workDate: values.workDate,
        hours: values.hours,
        note: values.note.trim() || null,
        ...(recordUserId ? { userId: recordUserId } : {}),
      };
      sendRequest.current = entry
        ? () =>
            updateTimeEntry(
              tenantId,
              projectId,
              entry.id,
              { ...body, userId: entry.user.id, version: entry.version },
              key,
            )
        : () => createTimeEntry(tenantId, projectId, body, key);
      return sendRequest.current();
    },
  });
  async function submit(values: EntryFormValues): Promise<void> {
    if (busy.current) return;
    busy.current = true;
    form.clearErrors('root');
    try {
      const saved = await mutation.mutateAsync(values);
      sendRequest.current = null;
      setUnknown(false);
      setOpen(false);
      form.reset();
      onClose?.();
      void invalidateTime(queryClient, tenantId, projectId, {
        entries: entry ? [entry, saved] : [saved],
        currentUserId: session.user?.id,
      });
    } catch (error) {
      const uncertain = isWriteOutcomeUnknown(error);
      setUnknown(uncertain);
      if (!uncertain) sendRequest.current = null;
      const conflict =
        error instanceof ApiError && error.code === serverErrorCodes.VERSION_CONFLICT;
      form.setError('root', {
        message: conflict
          ? '记录已被更新，当前输入已保留。请先复制输入，关闭后刷新记录再编辑。'
          : error instanceof ApiError
            ? error.message
            : '网络结果尚未确定，请用相同内容重试。',
      });
    } finally {
      busy.current = false;
    }
  }
  function changeOpen(next: boolean): void {
    if (busy.current) return;
    if (
      !next &&
      (unknown || form.formState.isDirty) &&
      !window.confirm(
        unknown
          ? '结果尚未确定。关闭后请先刷新记录确认结果，避免重复录入。'
          : '放弃尚未保存的工时内容？',
      )
    )
      return;
    setOpen(next);
    if (!next) {
      form.reset();
      sendRequest.current = null;
      setUnknown(false);
      mutation.reset();
      onClose?.();
    }
  }
  const { errors } = form.formState;
  const locked = mutation.isPending || unknown;
  const triggerLabel = entry ? '编辑' : '记录工时';
  const trigger = (
    <DialogTrigger
      render={
        <Button
          type="button"
          size={iconTrigger ? 'icon-sm' : 'sm'}
          variant={entry ? editVariant : 'default'}
          className={entry && triggerVariant === 'link' ? 'h-auto px-0 text-foreground' : undefined}
          aria-label={iconTrigger ? '编辑工时' : undefined}
          disabled={disabled || policy.projectArchived}
        >
          {!entry && <Plus data-icon="inline-start" />}
          {iconTrigger ? <EditIcon /> : triggerLabel}
        </Button>
      }
    />
  );
  return (
    <Dialog
      open={open}
      disablePointerDismissal
      onOpenChange={(next, details) => {
        if (!next && details.reason === 'escape-key') return;
        changeOpen(next);
      }}
    >
      {open && (
        <EntryNavigationGuard
          dirty={form.formState.isDirty}
          busy={mutation.isPending}
          uncertain={unknown}
        />
      )}
      {!hideTrigger &&
        (iconTrigger ? (
          <Tooltip>
            <TooltipTrigger render={<span className="inline-flex" />}>{trigger}</TooltipTrigger>
            <TooltipContent>编辑工时</TooltipContent>
          </Tooltip>
        ) : (
          trigger
        ))}
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{entry ? '编辑工时记录' : '记录实际投入'}</DialogTitle>
          {entry && (
            <DialogDescription>
              时区 {policy.timezone}；每次保存一条记录，不覆盖当日合计。
            </DialogDescription>
          )}
        </DialogHeader>
        <form
          className="flex flex-col gap-5"
          noValidate
          onSubmit={(event) => {
            if (unknown && sendRequest.current) {
              event.preventDefault();
              void submit(form.getValues());
              return;
            }
            void form.handleSubmit(submit)(event);
          }}
        >
          <FieldGroup>
            {fixedTask === undefined && (
              <TimeTaskPicker
                tenantId={tenantId}
                projectId={projectId}
                value={taskId}
                onChange={(value) => form.setValue('taskId', value, { shouldDirty: true })}
                disabled={locked || !open}
              />
            )}
            {entry && fixedTask !== undefined && (
              <p className="text-sm text-muted-foreground">
                {fixedTask ? '记录到当前任务' : '记录为非任务工时'}
              </p>
            )}
            <Field data-invalid={Boolean(errors.workDate)}>
              <FieldLabel htmlFor="time-date">工作日期</FieldLabel>
              <DatePicker
                id="time-date"
                ariaLabel="工作日期"
                max={policy.today}
                disabled={mutation.isPending || unknown}
                value={useWatch({ control: form.control, name: 'workDate' }) || null}
                onChange={(value) =>
                  form.setValue('workDate', value ?? '', { shouldValidate: true })
                }
              />
              <FieldError>{errors.workDate?.message}</FieldError>
            </Field>
            <Field data-invalid={Boolean(errors.hours)}>
              <FieldLabel htmlFor="time-hours">实际工时（小时）</FieldLabel>
              <Input
                id="time-hours"
                inputMode="decimal"
                placeholder={policy.stepHours}
                disabled={mutation.isPending}
                readOnly={unknown}
                aria-invalid={Boolean(errors.hours)}
                {...form.register('hours')}
              />
              <FieldDescription>
                步长 {policy.stepHours}h；跨项目每日合计上限 {policy.dailyMaxHours}h，由服务端检查。
                {!policy.canManage && `可维护最近${policy.editWindowDays}个自然日。`}
              </FieldDescription>
              <FieldError>{errors.hours?.message}</FieldError>
            </Field>
            <Field data-invalid={Boolean(errors.note)}>
              <FieldLabel htmlFor="time-note">投入说明</FieldLabel>
              <Textarea
                id="time-note"
                placeholder="简要记录本次完成的工作"
                rows={3}
                className="max-h-[calc(7lh+1rem)] resize-none overflow-y-auto"
                maxLength={500}
                disabled={mutation.isPending}
                readOnly={unknown}
                aria-invalid={Boolean(errors.note)}
                {...form.register('note')}
              />
              <FieldError>{errors.note?.message}</FieldError>
            </Field>
          </FieldGroup>
          {errors.root?.message && (
            <FeedbackDialog
              type={unknown ? 'warning' : 'error'}
              title={unknown ? '结果尚未确认' : '保存未完成'}
              eventKey={errors.root}
              message={
                <>
                  {errors.root.message}
                  {unknown && <p>内容已锁定；重试会使用原请求标识。</p>}
                </>
              }
            />
          )}
          <DialogFooter>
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
              busy={mutation.isPending}
              busyLabel="保存中…"
              disabled={mutation.isPending}
            >
              {unknown ? '用原请求重试' : '保存工时'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
