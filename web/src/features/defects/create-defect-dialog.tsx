import { priorityValues } from '@/lib/work-item-definitions';
import { documentsSchema } from '@/lib/rich-text';
import { WorkItemAttachmentMedia } from '@/features/work-items/attachment-media';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { useCallback, useRef, useState, type ReactElement } from 'react';
import { Maximize, Minimize, Plus, XIcon } from 'lucide-react';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { PriorityBadge } from '@/components/business/priority-badge';
import { StatusBadge } from '@/components/business/status-badge';
import {
  RemoteSearchSelect,
  type SearchSelectOption,
  type SearchSelectRequest,
} from '@/components/common/remote-search-select';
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
import { ProjectMemberSearchSelect } from '@/features/projects';
import { uploadAttachment } from '@/features/work-items/api';
import { listIterations } from '@/features/iterations/api';
import { listRequirements } from '@/features/requirements/api';
import { requirementDetailQuery } from '@/features/requirements';
import { cn } from '@/lib/utils';
import { createDefect } from './api';
import { invalidateDefectScope } from './queries';
import {
  defectPrioritySchema,
  defectSeveritySchema,
  defectSceneSchema,
  defectSceneLabels,
} from './schemas';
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
  scene: defectSceneSchema,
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
  const [full, setFull] = useState(false);
  const [selectedRequirement, setSelectedRequirement] = useState<SearchSelectOption | null>(null);
  const [selectedIteration, setSelectedIteration] = useState<SearchSelectOption | null>(null);
  const open = controlledOpen ?? localOpen;
  const setOpen = (next: boolean) => {
    if (!next && mutation.isPending) return;
    if (!next) setFull(false);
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
      scene: 'offline',
      priority: 'P2',
      requirementId: initialRequirementId,
      iterationId: '',
      assigneeId: '',
    },
  });
  const [error, setError] = useState<string | null>(null);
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
          scene: values.scene,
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
  const scene = useWatch({ control: form.control, name: 'scene' });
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
  const initialRequirement = useQuery({
    ...requirementDetailQuery(tenantId, projectId, initialRequirementId),
    enabled: open && Boolean(initialRequirementId) && requirementId === initialRequirementId,
  });
  const loadRequirements = useCallback(
    async ({ search, cursor, limit, signal }: SearchSelectRequest) => {
      const page = await listRequirements(
        tenantId,
        projectId,
        { q: search },
        cursor ?? null,
        limit,
        signal,
      );
      return {
        items: page.items.map((item) => ({
          value: item.id,
          label: `${item.code} · ${item.title}`,
        })),
        total: page.total,
        nextCursor: page.pageInfo.nextCursor,
      };
    },
    [tenantId, projectId],
  );
  const loadIterations = useCallback(
    async ({ search, offset, limit, signal }: SearchSelectRequest) => {
      const page = await listIterations(tenantId, projectId, { q: search }, offset, limit, signal);
      return {
        items: page.items.map((item) => ({ value: item.id, label: `${item.code} · ${item.name}` })),
        total: page.total,
      };
    },
    [tenantId, projectId],
  );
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
        scene: 'offline',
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
  const disabled = mutation.isPending || resultUnknown;
  // 受控模式下弹窗由调用方打开，未指定触发器时不再渲染多余的默认入口。
  const dialogTrigger =
    trigger ??
    (controlledOpen === undefined ? (
      <Button type="button">
        <Plus data-icon="inline-start" />
        新建缺陷
      </Button>
    ) : null);
  return (
    <>
      <UnsavedNavigation
        dirty={mutation.isPending || resultUnknown}
        saving={mutation.isPending}
        description="缺陷提交结果尚未确认。请重试原提交确认结果，离开后可能无法判断是否已经创建。"
      />
      <Dialog
        open={open}
        onOpenChange={(next, details) => {
          if (!next && full && details.reason === 'escape-key') {
            setFull(false);
            return;
          }
          setOpen(next);
        }}
      >
        {dialogTrigger && <DialogTrigger render={dialogTrigger} />}
        <DialogContent
          scrollable={false}
          showCloseButton={false}
          className={cn(
            'flex flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(960px,90vw)]',
            full ? 'h-[calc(100dvh-2rem)] sm:max-w-[calc(100vw-2rem)]' : 'h-[85vh]',
          )}
        >
          <form
            className="flex min-h-0 flex-1 flex-col"
            noValidate
            onSubmit={(event) => void form.handleSubmit(submit)(event)}
          >
            <DialogHeader className="shrink-0 gap-3 border-b p-4 pr-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <DialogTitle className="sr-only">新建缺陷</DialogTitle>
                  <DialogDescription className="sr-only">
                    填写缺陷名称、属性和问题信息后提交。
                  </DialogDescription>
                  <Field data-invalid={Boolean(form.formState.errors.title)} className="gap-1">
                    <FieldLabel htmlFor="defect-title" className="sr-only">
                      标题
                    </FieldLabel>
                    <Input
                      id="defect-title"
                      placeholder="输入缺陷名称"
                      aria-invalid={Boolean(form.formState.errors.title)}
                      maxLength={200}
                      disabled={disabled}
                      className="h-8 rounded-md border-transparent bg-transparent px-0 text-[18px] font-semibold shadow-none hover:bg-secondary focus-visible:bg-secondary md:text-[18px]"
                      {...form.register('title')}
                    />
                    <FieldError errors={[form.formState.errors.title]} />
                  </Field>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          aria-label={full ? '退出全屏' : '全屏查看'}
                          onClick={() => setFull((value) => !value)}
                        />
                      }
                    >
                      {full ? <Minimize className="size-5" /> : <Maximize className="size-5" />}
                    </TooltipTrigger>
                    <TooltipContent>{full ? '退出全屏' : '全屏查看'}</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          aria-label="关闭"
                          disabled={mutation.isPending}
                          onClick={() => setOpen(false)}
                        />
                      }
                    >
                      <XIcon className="size-5" />
                    </TooltipTrigger>
                    <TooltipContent>关闭</TooltipContent>
                  </Tooltip>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ProjectMemberSearchSelect
                  tenantId={tenantId}
                  projectId={projectId}
                  mode="assign"
                  value={assigneeId}
                  disabled={disabled}
                  onChange={(value) =>
                    form.setValue('assigneeId', value ?? '', { shouldDirty: true })
                  }
                />
                <span className="inline-flex h-7 items-center rounded-md bg-secondary px-2.5 text-[13px] text-muted-foreground">
                  <StatusBadge status="reported" label="待处理" />
                </span>
                <Select
                  value={scene}
                  disabled={disabled}
                  onValueChange={(value) =>
                    value && form.setValue('scene', value, { shouldDirty: true })
                  }
                >
                  <SelectTrigger aria-label="缺陷场景">
                    <SelectValue>{defectSceneLabels[scene]}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {defectSceneSchema.options.map((value) => (
                      <SelectItem key={value} value={value}>
                        {defectSceneLabels[value]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={severity}
                  disabled={disabled}
                  onValueChange={(value) =>
                    value && form.setValue('severity', value, { shouldDirty: true })
                  }
                >
                  <SelectTrigger aria-label="严重程度">
                    <SelectValue>
                      {{ critical: '致命', high: '高', medium: '中', low: '低' }[severity]}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {(['critical', 'high', 'medium', 'low'] as const).map((value) => (
                      <SelectItem key={value} value={value}>
                        {{ critical: '致命', high: '高', medium: '中', low: '低' }[value]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={priority}
                  disabled={disabled}
                  onValueChange={(value) =>
                    value && form.setValue('priority', value, { shouldDirty: true })
                  }
                >
                  <SelectTrigger aria-label="优先级">
                    <SelectValue>
                      <PriorityBadge priority={priority} />
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {priorityValues.map((value) => (
                      <SelectItem key={value} value={value}>
                        <PriorityBadge priority={value} />
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="flex min-w-0 max-w-full items-center gap-2">
                  <span className="shrink-0 text-xs text-muted-foreground">关联需求</span>
                  <RemoteSearchSelect
                    label="关联需求"
                    placeholder="未关联"
                    searchPlaceholder="搜索需求名称或编号"
                    queryKey={[
                      'tenant',
                      tenantId,
                      'project',
                      projectId,
                      'defects',
                      'create',
                      'requirements',
                    ]}
                    loadOptions={loadRequirements}
                    disabled={disabled}
                    className="w-60 max-w-full"
                    pinnedOptions={[{ value: '', label: '未关联' }]}
                    value={
                      requirementId
                        ? {
                            value: requirementId,
                            label:
                              selectedRequirement?.value === requirementId
                                ? selectedRequirement.label
                                : initialRequirement.data
                                  ? `${initialRequirement.data.code} · ${initialRequirement.data.title}`
                                  : '所选需求',
                          }
                        : null
                    }
                    onChange={(next) => {
                      setSelectedRequirement(next);
                      form.setValue('requirementId', next?.value ?? '', { shouldDirty: true });
                    }}
                  />
                </div>
                <div className="flex min-w-0 max-w-full items-center gap-2">
                  <span className="shrink-0 text-xs text-muted-foreground">发现迭代</span>
                  <RemoteSearchSelect
                    label="发现迭代"
                    placeholder="未排期"
                    searchPlaceholder="搜索迭代名称或编号"
                    queryKey={[
                      'tenant',
                      tenantId,
                      'project',
                      projectId,
                      'defects',
                      'create',
                      'iterations',
                    ]}
                    loadOptions={loadIterations}
                    disabled={disabled}
                    className="w-44 max-w-full"
                    pinnedOptions={[{ value: '', label: '未排期' }]}
                    value={
                      iterationId
                        ? {
                            value: iterationId,
                            label:
                              selectedIteration?.value === iterationId
                                ? selectedIteration.label
                                : '所选迭代',
                          }
                        : null
                    }
                    onChange={(next) => {
                      setSelectedIteration(next);
                      form.setValue('iterationId', next?.value ?? '', { shouldDirty: true });
                    }}
                  />
                </div>
              </div>
            </DialogHeader>
            <ScrollArea className="min-h-0 flex-1" viewportProps={{ 'aria-label': '新建缺陷正文' }}>
              <div className="flex min-w-0 flex-col gap-6 p-4">
                <Field data-invalid={Boolean(form.formState.errors.descriptionMd)}>
                  <FieldLabel className="text-sm font-medium">问题描述</FieldLabel>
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
                      height={220}
                    />
                  </WorkItemAttachmentMedia>
                  <FieldError errors={[form.formState.errors.descriptionMd]} />
                </Field>
                <Field data-invalid={Boolean(form.formState.errors.expectedMd)}>
                  <FieldLabel className="text-sm font-medium">期望结果</FieldLabel>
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
                      height={180}
                    />
                  </WorkItemAttachmentMedia>
                  <FieldError errors={[form.formState.errors.expectedMd]} />
                </Field>
                <Field data-invalid={Boolean(form.formState.errors.actualMd)}>
                  <FieldLabel className="text-sm font-medium">实际结果</FieldLabel>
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
                      height={180}
                    />
                  </WorkItemAttachmentMedia>
                  <FieldError errors={[form.formState.errors.actualMd]} />
                </Field>
                <Field data-invalid={Boolean(form.formState.errors.reproStepsMd)}>
                  <FieldLabel className="text-sm font-medium">复现步骤</FieldLabel>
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
                      height={180}
                    />
                  </WorkItemAttachmentMedia>
                  <FieldError errors={[form.formState.errors.reproStepsMd]} />
                </Field>
                <Field data-invalid={Boolean(form.formState.errors.environmentMd)}>
                  <FieldLabel className="text-sm font-medium">环境信息</FieldLabel>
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
                      height={180}
                    />
                  </WorkItemAttachmentMedia>
                  <FieldError errors={[form.formState.errors.environmentMd]} />
                </Field>
              </div>
            </ScrollArea>
            <footer className="flex shrink-0 flex-col gap-3 border-t bg-popover p-4">
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <div className="flex items-center justify-end gap-2">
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
              </div>
            </footer>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
