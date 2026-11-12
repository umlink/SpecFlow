import { documentsSchema } from '@/lib/rich-text';
import { WorkItemAttachmentMedia } from '@/features/work-items/attachment-media';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { useRef, useState, type ReactElement } from 'react';
import { Plus } from 'lucide-react';
import { MarkdownEditor } from '@/components/business/markdown-editor';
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
import { Field, FieldError, FieldGroup, FieldLabel, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';
import { Spinner } from '@/components/ui/spinner';
import { ApiError } from '@/lib/api/client';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { projectCandidatesQuery } from '@/features/projects';
import { uploadAttachment } from '@/features/work-items/api';
import { projectIterationsQuery } from '@/features/iterations';
import { requirementOptionsQuery } from '@/features/requirements';
import { createDefect } from './api';
import { invalidateDefectScope } from './queries';
import { defectPrioritySchema, defectSeveritySchema } from './schemas';
import { z } from 'zod';

const formSchema = z.object({
  documents: documentsSchema,
  title: z.string().trim().min(1, '请输入缺陷标题').max(200),
  descriptionMd: z.string().max(100 * 1024),
  expectedMd: z.string().max(100 * 1024),
  actualMd: z.string().max(100 * 1024),
  reproStepsMd: z.string().max(100 * 1024),
  environmentMd: z.string().max(100 * 1024),
  severity: defectSeveritySchema,
  priority: defectPrioritySchema,
  requirementId: z.string(),
  iterationId: z.string(),
  assigneeId: z.string(),
});
type FormValues = z.infer<typeof formSchema>;

export function CreateDefectDialog({
  tenantId,
  projectId,
  sourceTestCaseId,
  initialTitle = '',
  initialRequirementId = '',
  initialReproStepsMd = '',
  initialExpectedMd = '',
  open: controlledOpen,
  onOpenChange,
  trigger,
  onCreated,
}: {
  tenantId: string;
  projectId: string;
  sourceTestCaseId?: string;
  initialTitle?: string;
  initialRequirementId?: string;
  initialReproStepsMd?: string;
  initialExpectedMd?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: ReactElement;
  onCreated?: (defect: Awaited<ReturnType<typeof createDefect>>) => void;
}) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen ?? localOpen;
  const setOpen = (next: boolean) => {
    setLocalOpen(next);
    onOpenChange?.(next);
  };
  const queryClient = useQueryClient();
  const request = useRef<{ key: string; body: Parameters<typeof createDefect>[2] } | null>(null);
  const [resultUnknown, setResultUnknown] = useState(false);
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      title: initialTitle,
      descriptionMd: '',
      expectedMd: initialExpectedMd,
      actualMd: '',
      reproStepsMd: initialReproStepsMd,
      environmentMd: '',
      severity: 'medium',
      priority: 'P2',
      requirementId: initialRequirementId,
      iterationId: '',
      assigneeId: '',
    },
  });
  const [error, setError] = useState<string | null>(null);
  const members = useQuery(projectCandidatesQuery(tenantId, projectId, '', open));
  const requirements = useQuery(requirementOptionsQuery(tenantId, projectId, open));
  const iterations = useQuery(projectIterationsQuery(tenantId, projectId));
  const mutation = useMutation({
    mutationFn: (values: FormValues) => {
      // An uncertain response must replay the exact request, including its key and payload.
      request.current ??= {
        key: crypto.randomUUID(),
        body: {
          title: values.title,
          documents: values.documents,
          attachments: { mountIds: [] },
          descriptionMd: values.descriptionMd.trim() ? values.descriptionMd : null,
          expectedMd: values.expectedMd.trim() ? values.expectedMd : null,
          actualMd: values.actualMd.trim() ? values.actualMd : null,
          reproStepsMd: values.reproStepsMd.trim() ? values.reproStepsMd : null,
          environmentMd: values.environmentMd.trim() ? values.environmentMd : null,
          severity: values.severity,
          priority: values.priority,
          requirementId: values.requirementId || null,
          iterationId: values.iterationId || null,
          assigneeId: values.assigneeId || null,
          ...(sourceTestCaseId ? { sourceTestCaseId } : {}),
        },
      };
      return createDefect(tenantId, projectId, request.current.body, request.current.key);
    },
  });
  const severity = useWatch({ control: form.control, name: 'severity' });
  const priority = useWatch({ control: form.control, name: 'priority' });
  const documents = useWatch({ control: form.control, name: 'documents' });
  const descriptionMd = useWatch({ control: form.control, name: 'descriptionMd' });
  const expectedMd = useWatch({ control: form.control, name: 'expectedMd' });
  const actualMd = useWatch({ control: form.control, name: 'actualMd' });
  const reproStepsMd = useWatch({ control: form.control, name: 'reproStepsMd' });
  const environmentMd = useWatch({ control: form.control, name: 'environmentMd' });
  const requirementId = useWatch({ control: form.control, name: 'requirementId' });
  const iterationId = useWatch({ control: form.control, name: 'iterationId' });
  const assigneeId = useWatch({ control: form.control, name: 'assigneeId' });
  async function submit(values: FormValues): Promise<void> {
    setError(null);
    try {
      const defect = await mutation.mutateAsync(values);
      request.current = null;
      setResultUnknown(false);
      setOpen(false);
      form.reset({
        title: initialTitle,
        descriptionMd: '',
        actualMd: '',
        expectedMd: initialExpectedMd,
        reproStepsMd: initialReproStepsMd,
        environmentMd: '',
        requirementId: initialRequirementId,
        iterationId: '',
        assigneeId: '',
        severity: 'medium',
        priority: 'P2',
        documents: undefined,
      });
      await invalidateDefectScope(queryClient, tenantId, projectId, defect.id);
      onCreated?.(defect);
    } catch (cause) {
      const rejected =
        cause instanceof ApiError &&
        typeof cause.code === 'number' &&
        cause.status !== null &&
        cause.status >= 400 &&
        cause.status < 500;
      if (rejected) request.current = null;
      setResultUnknown(!rejected);
      const message = cause instanceof ApiError ? cause.message : '创建缺陷未完成。';
      setError(rejected ? message : `${message} 请重试原提交确认结果，避免重复创建。`);
    }
  }
  return (
    <>
      <UnsavedNavigation
        dirty={mutation.isPending || resultUnknown}
        saving={mutation.isPending}
        description="缺陷提交结果尚未确认。请重试原提交确认结果，离开后可能无法判断是否已经创建。"
      />
      <Dialog open={open} onOpenChange={(next) => !mutation.isPending && setOpen(next)}>
        <DialogTrigger
          render={
            trigger ?? (
              <Button type="button">
                <Plus data-icon="inline-start" />
                新建缺陷
              </Button>
            )
          }
        />
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>新建缺陷</DialogTitle>
            <DialogDescription>
              缺陷提交后直接进入待处理；后续由处理人选择修复、非问题或需求设计调整等结论。
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-5"
            noValidate
            onSubmit={(event) => void form.handleSubmit(submit)(event)}
          >
            <FieldSet disabled={mutation.isPending || resultUnknown}>
              <FieldGroup>
                <Field data-invalid={Boolean(form.formState.errors.title)}>
                  <FieldLabel htmlFor="defect-title">标题</FieldLabel>
                  <Input
                    id="defect-title"
                    placeholder="描述可复现的问题"
                    aria-invalid={Boolean(form.formState.errors.title)}
                    {...form.register('title')}
                  />
                  <FieldError errors={[form.formState.errors.title]} />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="defect-severity">严重程度</FieldLabel>
                    <Select
                      value={severity}
                      onValueChange={(value) => value && form.setValue('severity', value)}
                    >
                      <SelectTrigger id="defect-severity">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(['critical', 'high', 'medium', 'low'] as const).map((value) => (
                          <SelectItem key={value} value={value}>
                            {{ critical: '致命', high: '高', medium: '中', low: '低' }[value]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="defect-priority">优先级</FieldLabel>
                    <Select
                      value={priority}
                      onValueChange={(value) => value && form.setValue('priority', value)}
                    >
                      <SelectTrigger id="defect-priority">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(['P0', 'P1', 'P2', 'P3'] as const).map((value) => (
                          <SelectItem key={value} value={value}>
                            {value}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field>
                    <FieldLabel htmlFor="defect-assignee">负责人</FieldLabel>
                    <Select
                      value={assigneeId || 'none'}
                      onValueChange={(value) =>
                        form.setValue('assigneeId', value === 'none' ? '' : (value ?? ''))
                      }
                    >
                      <SelectTrigger id="defect-assignee">
                        <SelectValue>
                          {assigneeId
                            ? (members.data?.items.find((item) => item.userId === assigneeId)
                                ?.displayName ?? '已选成员')
                            : '未分配'}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">未分配</SelectItem>
                        {members.data?.items.map((member) => (
                          <SelectItem key={member.userId} value={member.userId}>
                            {member.displayName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="defect-requirement">关联需求</FieldLabel>
                    <Select
                      value={requirementId || 'none'}
                      onValueChange={(value) =>
                        form.setValue('requirementId', value === 'none' ? '' : (value ?? ''))
                      }
                    >
                      <SelectTrigger id="defect-requirement">
                        <SelectValue>{requirementId ? '已选需求' : '未关联'}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">未关联</SelectItem>
                        {requirements.data?.items.map((requirement) => (
                          <SelectItem key={requirement.id} value={requirement.id}>
                            {requirement.code} · {requirement.title}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="defect-iteration">发现迭代</FieldLabel>
                    <Select
                      value={iterationId || 'none'}
                      onValueChange={(value) =>
                        form.setValue('iterationId', value === 'none' ? '' : (value ?? ''))
                      }
                    >
                      <SelectTrigger id="defect-iteration">
                        <SelectValue>{iterationId ? '已选迭代' : '未排期'}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">未排期</SelectItem>
                        {iterations.data?.items.map((iteration) => (
                          <SelectItem key={iteration.id} value={iteration.id}>
                            {iteration.code} · {iteration.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
                <Field data-invalid={Boolean(form.formState.errors.descriptionMd)}>
                  <FieldLabel>问题描述（Markdown）</FieldLabel>
                  <WorkItemAttachmentMedia tenantId={tenantId} projectId={projectId}>
                    <MarkdownEditor
                      document={documents?.descriptionMd}
                      value={descriptionMd}
                      disabled={mutation.isPending || resultUnknown}
                      onChange={(next, document) => {
                        form.setValue('descriptionMd', next, { shouldValidate: true });
                        form.setValue(
                          'documents',
                          { ...form.getValues('documents'), descriptionMd: document },
                          { shouldDirty: true },
                        );
                      }}
                      ariaLabel="缺陷问题描述"
                      placeholder="支持 Markdown，可粘贴或上传图片、表格和代码"
                      uploadFile={(file) => uploadAttachment(tenantId, projectId, file)}
                    />
                  </WorkItemAttachmentMedia>
                  <FieldError errors={[form.formState.errors.descriptionMd]} />
                </Field>
                <Field data-invalid={Boolean(form.formState.errors.expectedMd)}>
                  <FieldLabel>期望结果（Markdown）</FieldLabel>
                  <WorkItemAttachmentMedia tenantId={tenantId} projectId={projectId}>
                    <MarkdownEditor
                      document={documents?.expectedMd}
                      value={expectedMd}
                      disabled={mutation.isPending || resultUnknown}
                      onChange={(next, document) => {
                        form.setValue('expectedMd', next, { shouldValidate: true });
                        form.setValue(
                          'documents',
                          { ...form.getValues('documents'), expectedMd: document },
                          { shouldDirty: true },
                        );
                      }}
                      ariaLabel="缺陷期望结果"
                      placeholder="描述正确的结果，可插入图片或代码片段"
                      uploadFile={(file) => uploadAttachment(tenantId, projectId, file)}
                      height={220}
                    />
                  </WorkItemAttachmentMedia>
                  <FieldError errors={[form.formState.errors.expectedMd]} />
                </Field>
                <Field data-invalid={Boolean(form.formState.errors.actualMd)}>
                  <FieldLabel>实际结果（Markdown）</FieldLabel>
                  <WorkItemAttachmentMedia tenantId={tenantId} projectId={projectId}>
                    <MarkdownEditor
                      document={documents?.actualMd}
                      value={actualMd}
                      disabled={mutation.isPending || resultUnknown}
                      onChange={(next, document) => {
                        form.setValue('actualMd', next, { shouldValidate: true });
                        form.setValue(
                          'documents',
                          { ...form.getValues('documents'), actualMd: document },
                          { shouldDirty: true },
                        );
                      }}
                      ariaLabel="缺陷实际结果"
                      placeholder="描述实际表现，可粘贴截图或日志"
                      uploadFile={(file) => uploadAttachment(tenantId, projectId, file)}
                      height={220}
                    />
                  </WorkItemAttachmentMedia>
                  <FieldError errors={[form.formState.errors.actualMd]} />
                </Field>
                <Field data-invalid={Boolean(form.formState.errors.reproStepsMd)}>
                  <FieldLabel>复现步骤（Markdown）</FieldLabel>
                  <WorkItemAttachmentMedia tenantId={tenantId} projectId={projectId}>
                    <MarkdownEditor
                      document={documents?.reproStepsMd}
                      value={reproStepsMd}
                      disabled={mutation.isPending || resultUnknown}
                      onChange={(next, document) => {
                        form.setValue('reproStepsMd', next, { shouldValidate: true });
                        form.setValue(
                          'documents',
                          { ...form.getValues('documents'), reproStepsMd: document },
                          { shouldDirty: true },
                        );
                      }}
                      ariaLabel="缺陷复现步骤"
                      placeholder="按执行顺序填写步骤，可使用有序列表并插入图片"
                      uploadFile={(file) => uploadAttachment(tenantId, projectId, file)}
                      height={220}
                    />
                  </WorkItemAttachmentMedia>
                  <FieldError errors={[form.formState.errors.reproStepsMd]} />
                </Field>
                <Field data-invalid={Boolean(form.formState.errors.environmentMd)}>
                  <FieldLabel>环境信息（Markdown）</FieldLabel>
                  <WorkItemAttachmentMedia tenantId={tenantId} projectId={projectId}>
                    <MarkdownEditor
                      document={documents?.environmentMd}
                      value={environmentMd}
                      disabled={mutation.isPending || resultUnknown}
                      onChange={(next, document) => {
                        form.setValue('environmentMd', next, { shouldValidate: true });
                        form.setValue(
                          'documents',
                          { ...form.getValues('documents'), environmentMd: document },
                          { shouldDirty: true },
                        );
                      }}
                      ariaLabel="缺陷环境信息"
                      placeholder="填写设备、浏览器、版本等信息，可附环境截图"
                      uploadFile={(file) => uploadAttachment(tenantId, projectId, file)}
                      height={220}
                    />
                  </WorkItemAttachmentMedia>
                  <FieldError errors={[form.formState.errors.environmentMd]} />
                </Field>
              </FieldGroup>
            </FieldSet>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                disabled={mutation.isPending}
                onClick={() => setOpen(false)}
              >
                取消
              </Button>
              <Button type="submit" disabled={mutation.isPending}>
                {mutation.isPending ? <Spinner /> : null}
                {resultUnknown ? '重试原提交' : '提交缺陷'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
