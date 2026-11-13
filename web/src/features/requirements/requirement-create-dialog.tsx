import { WorkItemAttachmentMedia } from '@/features/work-items/attachment-media';
import { useProjectAccess } from '@/features/projects';
import { useEffect, useRef, useState } from 'react';
import { useSession } from '@/lib/auth/session';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { PriorityBadge } from '@/components/business/priority-badge';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Plus } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api/client';
import { clientErrorCodes } from '@/lib/api/error-codes';
import { uploadAttachment } from '@/features/work-items/api';
import { projectCandidatesQuery } from '@/features/projects';
import { createRequirement } from './api';
import { projectIterationsQuery } from '@/features/iterations';
import { requirementScope } from './queries';
import { settingsQuery } from '@/features/settings/queries';
import { priorityLabels, requirementStatusLabels } from '@/features/projects';
import { requirementFormSchema } from './schemas';
import type { RequirementDetail, RequirementFormValues } from './schemas';
import { initialRequirementDescription } from './requirement-change-template';

export function CreateRequirementDialog({
  tenantId,
  projectId,
  onCreated,
}: {
  tenantId: string;
  projectId: string;
  onCreated: (requirement: RequirementDetail) => void;
}) {
  const { canWrite } = useProjectAccess(tenantId, projectId);
  const session = useSession();
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const idempotency = useRef<string | null>(null);
  const templateInitialized = useRef(false);
  const form = useForm<RequirementFormValues>({
    resolver: zodResolver(requirementFormSchema),
    defaultValues: {
      title: '',
      descriptionMd: '',
      acceptanceCriteriaMd: '',
      priority: 'P2',
      assigneeId: '',
      iterationId: '',
    },
  });
  const { errors, isSubmitting } = form.formState;
  const priority = useWatch({ control: form.control, name: 'priority' });
  const assigneeId = useWatch({ control: form.control, name: 'assigneeId' });
  const iterationId = useWatch({ control: form.control, name: 'iterationId' });
  const documents = useWatch({ control: form.control, name: 'documents' });
  const descriptionMd = useWatch({ control: form.control, name: 'descriptionMd' });
  const acceptanceCriteriaMd = useWatch({ control: form.control, name: 'acceptanceCriteriaMd' });
  const members = useQuery(projectCandidatesQuery(tenantId, projectId, '', open));
  const iterations = useQuery(projectIterationsQuery(tenantId, projectId));
  const settings = useQuery({ ...settingsQuery(tenantId), enabled: open });
  useEffect(() => {
    if (
      !open ||
      templateInitialized.current ||
      form.formState.isDirty ||
      form.getValues('descriptionMd')
    )
      return;
    const initial = initialRequirementDescription(
      session.user?.displayName ?? '',
      settings.data?.timezone ?? 'Asia/Shanghai',
    );
    form.reset({
      ...form.getValues(),
      descriptionMd: initial.markdown,
      documents: { ...form.getValues('documents'), descriptionMd: initial.document },
    });
    templateInitialized.current = true;
  }, [form, open, session.user?.displayName, settings.data?.timezone]);
  const mutation = useMutation({
    mutationFn: (values: RequirementFormValues) => {
      const key = (idempotency.current ??= crypto.randomUUID());
      return createRequirement(tenantId, projectId, values, key);
    },
  });
  function changeOpen(next: boolean): void {
    if (!next && mutation.isPending) return;
    setOpen(next);
    if (!next) {
      form.reset();
      idempotency.current = null;
      templateInitialized.current = false;
    }
  }
  async function submit(values: RequirementFormValues): Promise<void> {
    if (mutation.isPending || !canWrite) return;
    form.clearErrors('root');
    try {
      const requirement = await mutation.mutateAsync(values);
      idempotency.current = null;
      setOpen(false);
      await queryClient.invalidateQueries({ queryKey: requirementScope(tenantId, projectId) });
      onCreated(requirement);
    } catch (error) {
      if (error instanceof ApiError && error.code !== clientErrorCodes.NETWORK_ERROR)
        idempotency.current = null;
      form.setError('root', {
        message: error instanceof ApiError ? error.message : '创建需求未完成，请检查网络后重试。',
      });
    }
  }
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger
        disabled={!canWrite}
        render={
          <Button type="button" size="sm">
            <Plus data-icon="inline-start" />
            新建需求
          </Button>
        }
      />
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>新建需求</DialogTitle>
          <DialogDescription>
            需求初始为草案，可先留在未规划；进入实现中前需排入迭代。
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-5"
          noValidate
          onSubmit={(event) => {
            void form.handleSubmit(submit)(event);
          }}
        >
          <FieldGroup>
            <Field data-invalid={Boolean(errors.title)}>
              <FieldLabel htmlFor="requirement-title">标题</FieldLabel>
              <Textarea
                id="requirement-title"
                disabled={mutation.isPending || !canWrite}
                rows={2}
                placeholder="一句话描述要交付什么"
                aria-invalid={Boolean(errors.title)}
                {...form.register('title')}
              />
              <FieldError errors={[errors.title]} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field>
                <FieldLabel htmlFor="requirement-priority">优先级</FieldLabel>
                <Select
                  value={priority}
                  disabled={mutation.isPending || !canWrite}
                  onValueChange={(value) => {
                    if (value) form.setValue('priority', value);
                  }}
                >
                  <SelectTrigger id="requirement-priority" className="w-full">
                    <SelectValue>
                      <PriorityBadge priority={priority} />
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {Object.keys(priorityLabels).map((value) => (
                      <SelectItem key={value} value={value}>
                        <PriorityBadge priority={value} />
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="requirement-assignee">负责人</FieldLabel>
                <Select
                  value={assigneeId || 'none'}
                  disabled={mutation.isPending || !canWrite}
                  onValueChange={(value) =>
                    form.setValue('assigneeId', value === 'none' ? '' : (value ?? ''))
                  }
                >
                  <SelectTrigger id="requirement-assignee" className="w-full">
                    <SelectValue>
                      {assigneeId
                        ? (members.data?.items.find((item) => item.userId === assigneeId)
                            ?.displayName ?? '已选成员')
                        : '未分配'}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">未分配</SelectItem>
                    {members.data?.items.map((item) => (
                      <SelectItem key={item.userId} value={item.userId}>
                        {item.displayName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="requirement-iteration">所属迭代</FieldLabel>
                <Select
                  value={iterationId || 'none'}
                  disabled={mutation.isPending || !canWrite}
                  onValueChange={(value) =>
                    form.setValue('iterationId', value === 'none' ? '' : (value ?? ''))
                  }
                >
                  <SelectTrigger id="requirement-iteration" className="w-full">
                    <SelectValue>
                      {iterationId
                        ? (iterations.data?.items.find((item) => item.id === iterationId)?.name ??
                          '已选迭代')
                        : '未规划'}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">未规划</SelectItem>
                    {(iterations.data?.items ?? [])
                      .filter((item) => item.status !== 'completed')
                      .map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          {item.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <Field data-invalid={Boolean(errors.descriptionMd)}>
              <FieldLabel>描述（Markdown）</FieldLabel>
              <WorkItemAttachmentMedia tenantId={tenantId} projectId={projectId}>
                <MarkdownEditor
                  document={documents?.descriptionMd}
                  value={descriptionMd ?? ''}
                  disabled={mutation.isPending || !canWrite}
                  onChange={(next, document) => {
                    form.setValue('descriptionMd', next, { shouldValidate: true });
                    form.setValue(
                      'documents',
                      { ...form.getValues('documents'), descriptionMd: document },
                      { shouldDirty: true },
                    );
                  }}
                  ariaLabel="需求描述"
                  placeholder="支持 Markdown，可插入表格、图片、公式与图表"
                  uploadFile={(file) => uploadAttachment(tenantId, projectId, file)}
                />
              </WorkItemAttachmentMedia>
              <FieldError errors={[errors.descriptionMd]} />
            </Field>
            <Field data-invalid={Boolean(errors.acceptanceCriteriaMd)}>
              <FieldLabel>验收标准（Markdown，可选）</FieldLabel>
              <WorkItemAttachmentMedia tenantId={tenantId} projectId={projectId}>
                <MarkdownEditor
                  document={documents?.acceptanceCriteriaMd}
                  value={acceptanceCriteriaMd ?? ''}
                  disabled={mutation.isPending || !canWrite}
                  onChange={(next, document) => {
                    form.setValue('acceptanceCriteriaMd', next, { shouldValidate: true });
                    form.setValue(
                      'documents',
                      { ...form.getValues('documents'), acceptanceCriteriaMd: document },
                      { shouldDirty: true },
                    );
                  }}
                  ariaLabel="需求验收标准"
                  placeholder="描述期望结果、边界条件与可验证的完成条件"
                  uploadFile={(file) => uploadAttachment(tenantId, projectId, file)}
                  height={220}
                />
              </WorkItemAttachmentMedia>
              <FieldError errors={[errors.acceptanceCriteriaMd]} />
            </Field>
          </FieldGroup>
          {errors.root?.message && (
            <Alert variant="destructive">
              <AlertTitle>创建需求未完成</AlertTitle>
              <AlertDescription>{errors.root.message}</AlertDescription>
            </Alert>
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
            <Button type="submit" disabled={mutation.isPending || isSubmitting || !canWrite}>
              {mutation.isPending && <Spinner data-icon="inline-start" />}
              创建需求
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
export function requirementStatusLabel(status: string): string {
  return requirementStatusLabels[status] ?? status;
}
