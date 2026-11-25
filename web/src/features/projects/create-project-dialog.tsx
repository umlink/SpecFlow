import { FeedbackDialog } from '@/components/common/error-dialog';
import { DatePicker } from '@/components/common/date-picker';
import { useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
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
import { TitleInput } from '@/components/common/title-input';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api/client';
import { clientErrorCodes, serverErrorCodes } from '@/lib/api/error-codes';
import { createProject } from './api';
import { projectFormSchema } from './schemas';
import type { Project, ProjectFormValues } from './schemas';
import { projectsScope } from './queries';

export function CreateProjectDialog({
  tenantId,
  onCreated,
}: {
  tenantId: string;
  onCreated: (project: Project) => void;
}) {
  const [open, setOpen] = useState(false);
  const [dateRangeError, setDateRangeError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const idempotency = useRef<string | null>(null);
  const form = useForm<ProjectFormValues>({
    resolver: zodResolver(projectFormSchema),
    defaultValues: { key: '', name: '', description: '', startDate: '', endDate: '' },
  });
  const { errors, isSubmitting } = form.formState;
  const mutation = useMutation({
    mutationFn: (values: ProjectFormValues) => {
      const key = (idempotency.current ??= crypto.randomUUID());
      return createProject(tenantId, values, key);
    },
  });
  function applyFailure(error: unknown): void {
    if (!(error instanceof ApiError)) {
      form.setError('root', { message: '创建项目未完成，请重试。' });
      return;
    }
    // Keep the key only when the result is undetermined; a server response means the request ran.
    if (error.code !== clientErrorCodes.NETWORK_ERROR) idempotency.current = null;
    if (error.code === serverErrorCodes.STATE_CONFLICT) {
      form.setError('root', { message: '该项目标识已被使用，请更换。' });
      return;
    }
    form.setError('root', { message: error.message });
  }
  async function submit(values: ProjectFormValues): Promise<void> {
    if (mutation.isPending) return;
    form.clearErrors('root');
    try {
      const project = await mutation.mutateAsync(values);
      idempotency.current = null;
      form.reset();
      setOpen(false);
      await queryClient.invalidateQueries({ queryKey: projectsScope(tenantId) });
      onCreated(project);
    } catch (error) {
      applyFailure(error);
    }
  }
  function changeOpen(next: boolean): void {
    if (!next && mutation.isPending) return;
    setOpen(next);
    if (!next) {
      form.reset();
      idempotency.current = null;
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
        render={
          <Button type="button">
            <Plus data-icon="inline-start" />
            新建项目
          </Button>
        }
      />
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>新建项目</DialogTitle>
          <DialogDescription>
            项目标识创建后不可修改，并作为需求、任务与迭代业务编码的前缀。
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-5"
          noValidate
          onSubmit={(event) => {
            void form.handleSubmit(submit, ({ endDate }) => {
              if (endDate?.type === 'custom') setDateRangeError(endDate.message ?? null);
            })(event);
          }}
        >
          <FieldGroup>
            <Field data-invalid={Boolean(errors.key)}>
              <FieldLabel htmlFor="project-key">项目标识</FieldLabel>
              <Input
                id="project-key"
                autoComplete="off"
                placeholder="例如 FLOW"
                aria-invalid={Boolean(errors.key)}
                {...form.register('key')}
              />
              <FieldDescription>
                1–16 位，字母开头，可含数字、下划线与短横线；示例编码 FLOW-T-1024。
              </FieldDescription>
              <FieldError errors={[errors.key]} />
            </Field>
            <Field data-invalid={Boolean(errors.name)}>
              <FieldLabel htmlFor="project-name">项目名称</FieldLabel>
              <TitleInput
                id="project-name"
                autoComplete="off"
                placeholder="例如 协作平台"
                aria-invalid={Boolean(errors.name)}
                {...form.register('name')}
              />
              <FieldError errors={[errors.name]} />
            </Field>
            <Field data-invalid={Boolean(errors.description)}>
              <FieldLabel htmlFor="project-description">项目描述</FieldLabel>
              <Textarea
                id="project-description"
                rows={3}
                placeholder="简要说明项目目标与范围，可稍后补充"
                aria-invalid={Boolean(errors.description)}
                {...form.register('description')}
              />
              <FieldError errors={[errors.description]} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={Boolean(errors.startDate)}>
                <FieldLabel htmlFor="project-start">开始日期</FieldLabel>
                <DatePicker
                  id="project-start"
                  ariaLabel="开始日期"
                  value={useWatch({ control: form.control, name: 'startDate' }) || null}
                  onChange={(value) =>
                    form.setValue('startDate', value ?? '', { shouldValidate: true })
                  }
                />
                <FieldError errors={[errors.startDate]} />
              </Field>
              <Field data-invalid={Boolean(errors.endDate)}>
                <FieldLabel htmlFor="project-end">结束日期</FieldLabel>
                <DatePicker
                  id="project-end"
                  ariaLabel="结束日期"
                  value={useWatch({ control: form.control, name: 'endDate' }) || null}
                  onChange={(value) =>
                    form.setValue('endDate', value ?? '', { shouldValidate: true })
                  }
                />
                <FieldError
                  errors={[errors.endDate?.type === 'custom' ? undefined : errors.endDate]}
                />
              </Field>
            </div>
          </FieldGroup>
          <FeedbackDialog
            title="日期范围无效"
            message={dateRangeError}
            onClose={() => setDateRangeError(null)}
          />
          {errors.root?.message && (
            <FeedbackDialog
              type={
                mutation.error instanceof ApiError &&
                mutation.error.code === clientErrorCodes.NETWORK_ERROR
                  ? 'warning'
                  : 'error'
              }
              title="创建项目未完成"
              eventKey={errors.root}
              message={errors.root.message}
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
              busy={mutation.isPending || isSubmitting}
              busyLabel="提交中…"
              disabled={mutation.isPending || isSubmitting}
            >
              创建项目
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
