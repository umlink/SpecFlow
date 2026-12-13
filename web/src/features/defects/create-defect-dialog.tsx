import { DiscardDraftDialog } from '@/components/common/discard-draft-dialog';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { priorityValues } from '@/lib/work-item-definitions';
import { documentsSchema } from '@/lib/rich-text';
import { WorkItemAttachmentMedia } from '@/features/work-items/attachment-media';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { useCallback, useId, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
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
import { ApiError, isWriteOutcomeUnknown } from '@/lib/api/client';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { ProjectMemberSearchSelect, useProjectAccess } from '@/features/projects';
import { uploadAttachment } from '@/features/work-items/api';
import { listRequirements } from '@/features/requirements/api';
import { requirementDetailQuery } from '@/features/requirements';
import { cn } from '@/lib/utils';
import { createDefect } from './api';
import { TitleInput } from '@/components/common/title-input';
import { invalidateDefectScope } from './queries';
import {
  defectCategoryLabels,
  defectCategorySchema,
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
  severity: defectSeveritySchema,
  scene: defectSceneSchema,
  category: defectCategorySchema.nullable(),
  priority: defectPrioritySchema,
  requirementId: z.string(),
  assigneeId: z.string(),
});
type FormValues = z.infer<typeof formSchema>;

type DefectCreateRequest = {
  key: string;
  body: Parameters<typeof createDefect>[2];
  pending: boolean;
};

type CreateDefectDialogProps = {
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
  keepRequestsOnSearchChange?: boolean;
};

export function CreateDefectDialog(props: CreateDefectDialogProps) {
  const scope = JSON.stringify([props.tenantId, props.projectId]);
  return <ScopedDefectDialog key={scope} {...props} />;
}

function ScopedDefectDialog(props: CreateDefectDialogProps) {
  const source = props.sourceTestCaseId ?? '';
  const [requests, setRequests] = useState<Map<string, DefectCreateRequest>>(() => new Map());
  return (
    <>
      <UnsavedNavigation
        dirty={requests.size > 0}
        saving={[...requests.values()].some((request) => request.pending)}
        allowSearchChanges={props.keepRequestsOnSearchChange}
        description="缺陷提交结果尚未确认。请重试原提交确认结果，离开后可能无法判断是否已经创建。"
      />
      <DefectForm
        key={source}
        {...props}
        request={requests.get(source)}
        saveRequest={(request) =>
          setRequests((previous) => {
            const next = new Map(previous);
            if (request) next.set(source, request);
            else next.delete(source);
            return next;
          })
        }
      />
    </>
  );
}

function DefectForm({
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
  request,
  saveRequest,
}: CreateDefectDialogProps & {
  request?: DefectCreateRequest;
  saveRequest: (request: DefectCreateRequest | undefined) => void;
}) {
  const { canWrite } = useProjectAccess(tenantId, projectId);
  const [localOpen, setLocalOpen] = useState(false);
  const [full, setFull] = useState(false);
  const [selectedRequirement, setSelectedRequirement] = useState<SearchSelectOption | null>(null);
  const open = controlledOpen ?? localOpen;
  const isPending = request?.pending ?? false;
  const resultUnknown = Boolean(request && !request.pending);
  const mounted = useRef(false);
  const submitting = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const setOpen = (next: boolean) => {
    if (!next && isPending) return;
    if (!next) setFull(false);
    setLocalOpen(next);
    onOpenChange?.(next);
  };
  const queryClient = useQueryClient();
  const submitted = request?.body;
  const defaultDescriptionMd = [
    '### 1. 复现步骤',
    '> 通过哪些步骤触发问题',
    initialReproStepsMd,
    '### 2. 实际结果',
    '> 缺陷的具体现象',
    '### 3. 期望结果',
    '> 正常的表现和功能要求是什么',
    initialExpectedMd,
    '### 4. 环境信息',
    '> 当前出现缺陷的设备信息以及附带的特殊前提调整等',
  ]
    .filter(Boolean)
    .join('\n\n');
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      documents: documentsSchema.parse(submitted?.documents),
      title: submitted?.title ?? initialTitle,
      descriptionMd: submitted ? (submitted.descriptionMd ?? '') : defaultDescriptionMd,
      severity: submitted?.severity ?? 'medium',
      scene: submitted?.scene ?? 'offline',
      category: submitted ? (submitted.category ?? null) : 'FUNCTIONAL',
      priority: submitted?.priority ?? 'P2',
      requirementId: submitted ? (submitted.requirementId ?? '') : initialRequirementId,
      assigneeId: submitted?.assigneeId ?? '',
    },
  });
  const [error, setError] = useState<string | null>(null);
  const [feedbackDismissed, setFeedbackDismissed] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: ({ body, key }: DefectCreateRequest) =>
      createDefect(tenantId, projectId, body, key),
  });
  function createRequest(values: FormValues): DefectCreateRequest {
    return {
      pending: true,
      key: crypto.randomUUID(),
      body: {
        title: values.title,
        documents: values.documents,
        attachments: { mountIds: [] },
        descriptionMd: values.descriptionMd.trim() ? values.descriptionMd : null,
        severity: values.severity,
        scene: values.scene,
        ...(values.category ? { category: values.category } : {}),
        priority: values.priority,
        requirementId: values.requirementId || null,
        assigneeId: values.assigneeId || null,
        ...(sourceTestCaseId ? { sourceTestCaseId } : {}),
      },
    };
  }
  const severity = useWatch({ control: form.control, name: 'severity' });
  const scene = useWatch({ control: form.control, name: 'scene' });
  const category = useWatch({ control: form.control, name: 'category' });
  const categoryErrorId = useId();
  const categoryError = form.formState.errors.category;
  const priority = useWatch({ control: form.control, name: 'priority' });
  const documents = useWatch({ control: form.control, name: 'documents' });
  const descriptionMd = useWatch({ control: form.control, name: 'descriptionMd' });
  const requirementId = useWatch({ control: form.control, name: 'requirementId' });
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
          label: item.title,
        })),
        total: page.total,
        nextCursor: page.pageInfo.nextCursor,
      };
    },
    [tenantId, projectId],
  );
  async function submit(values: FormValues): Promise<void> {
    if (!canWrite || submitting.current || isPending) return;
    if (!request && !values.category) {
      form.setError('category', { message: '请选择缺陷类型。' });
      return;
    }
    if (!request && !sourceTestCaseId && !values.requirementId) {
      setLocalError('请选择关联需求。');
      return;
    }
    submitting.current = true;
    const currentRequest = request ? { ...request, pending: true } : createRequest(values);
    saveRequest(currentRequest);
    setError(null);
    setLocalError(null);
    setFeedbackDismissed(false);
    let defect: Awaited<ReturnType<typeof createDefect>>;
    try {
      defect = await mutation.mutateAsync(currentRequest);
    } catch (cause) {
      const rejected = !request && !isWriteOutcomeUnknown(cause);
      saveRequest(rejected ? undefined : { ...currentRequest, pending: false });
      const message = cause instanceof ApiError ? cause.message : '创建缺陷未完成。';
      if (mounted.current)
        setError(rejected ? message : `${message} 请重试原提交确认结果，避免重复创建。`);
      return;
    } finally {
      submitting.current = false;
    }
    saveRequest(undefined);
    if (mounted.current) {
      setOpen(false);
      form.reset();
    }
    void invalidateDefectScope(queryClient, tenantId, projectId, defect.id);
  }
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const { isDirty } = form.formState;
  function closeDraft(discard = false) {
    if (isPending) return;
    if (isDirty && !resultUnknown && !discard) return setConfirmDiscard(true);
    if (!resultUnknown) {
      form.reset();
      setSelectedRequirement(null);
      setLocalError(null);
      setError(null);
    }
    setConfirmDiscard(false);
    setOpen(false);
  }
  const disabled = !canWrite || isPending || resultUnknown;
  // 受控模式下弹窗由调用方打开，未指定触发器时不再渲染多余的默认入口。
  const dialogTrigger =
    trigger ??
    (controlledOpen === undefined ? (
      <Button type="button" size="sm">
        <Plus data-icon="inline-start" />
        新建缺陷
      </Button>
    ) : null);
  return (
    <>
      <Dialog
        disablePointerDismissal
        open={open}
        onOpenChange={(next, details) => {
          if (!next && full && details.reason === 'escape-key') {
            setFull(false);
            return;
          }
          if (!next && details.reason === 'escape-key') return;
          if (next) setOpen(true);
          else closeDraft();
        }}
      >
        {dialogTrigger && <DialogTrigger disabled={!canWrite} render={dialogTrigger} />}
        <DialogContent
          scrollable={false}
          showCloseButton={false}
          className={cn(
            'flex flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(960px,90vw)]',
            full ? 'h-[calc(100dvh-2rem)] sm:max-w-[calc(100vw-2rem)]' : 'h-[85dvh]',
          )}
        >
          <form
            className="flex min-h-0 flex-1 flex-col"
            noValidate
            onSubmit={(event) => {
              if (resultUnknown) {
                event.preventDefault();
                void submit(form.getValues());
              } else {
                void form.handleSubmit(submit)(event);
              }
            }}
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
                    <TitleInput
                      id="defect-title"
                      placeholder="输入缺陷名称"
                      aria-invalid={Boolean(form.formState.errors.title)}
                      maxLength={200}
                      disabled={disabled}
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
                          disabled={isPending}
                          onClick={() => closeDraft()}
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
                <Field data-invalid={Boolean(categoryError)} className="w-fit gap-1">
                  <Select
                    value={category}
                    disabled={disabled}
                    onValueChange={(value) => {
                      if (!value) return;
                      form.setValue('category', value, { shouldDirty: true });
                      form.clearErrors('category');
                    }}
                  >
                    <SelectTrigger
                      aria-label="缺陷类型"
                      aria-invalid={Boolean(categoryError)}
                      aria-describedby={categoryError ? categoryErrorId : undefined}
                    >
                      <SelectValue placeholder="选择类型" />
                    </SelectTrigger>
                    <SelectContent>
                      {defectCategorySchema.options.map((value) => (
                        <SelectItem key={value} value={value}>
                          {defectCategoryLabels[value]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldError id={categoryErrorId} errors={[categoryError]} />
                </Field>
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
                {sourceTestCaseId ? (
                  <dl className="flex min-w-0 items-baseline text-[13px]">
                    <dt className="shrink-0 text-muted-foreground">需求：</dt>
                    <dd className="min-w-0 [overflow-wrap:anywhere]">
                      {initialRequirement.data?.title ?? '来源用例所属需求'}
                    </dd>
                  </dl>
                ) : (
                  <RemoteSearchSelect
                    label="关联需求"
                    placeholder="选择需求"
                    selectedLabelPrefix="需求："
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
                    className="max-w-[min(300px,100%)] flex-1"
                    value={
                      requirementId
                        ? {
                            value: requirementId,
                            label:
                              selectedRequirement?.value === requirementId
                                ? selectedRequirement.label
                                : (initialRequirement.data?.title ?? '所选需求'),
                          }
                        : null
                    }
                    onChange={(next) => {
                      setSelectedRequirement(next);
                      form.setValue('requirementId', next?.value ?? '', { shouldDirty: true });
                    }}
                  />
                )}
              </div>
            </DialogHeader>
            <Field
              className="min-h-0 flex-1 gap-0 overflow-hidden p-1"
              data-invalid={Boolean(form.formState.errors.descriptionMd)}
            >
              <WorkItemAttachmentMedia tenantId={tenantId} projectId={projectId}>
                <MarkdownEditor
                  document={documents?.descriptionMd}
                  value={descriptionMd}
                  disabled={disabled}
                  onChange={(next, document) => {
                    form.setValue('descriptionMd', next, { shouldValidate: true });
                    form.setValue('documents', { descriptionMd: document }, { shouldDirty: true });
                  }}
                  ariaLabel="缺陷问题描述"
                  placeholder="支持 Markdown，可粘贴或上传图片、表格和代码"
                  uploadFile={(file) => uploadAttachment(tenantId, projectId, file)}
                  fill
                  bordered
                />
              </WorkItemAttachmentMedia>
              <FieldError
                className="shrink-0 px-4 py-2"
                errors={[form.formState.errors.descriptionMd]}
              />
            </Field>
            <footer className="flex shrink-0 flex-col gap-3 border-t bg-popover p-4">
              {localError && (
                <p role="alert" className="text-sm text-destructive">
                  {localError}
                </p>
              )}
              {error && (
                <FeedbackDialog
                  type={resultUnknown ? 'warning' : 'error'}
                  message={feedbackDismissed ? null : error}
                  onClose={() => setFeedbackDismissed(true)}
                />
              )}
              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={isPending}
                  onClick={() => closeDraft()}
                >
                  取消
                </Button>
                <Button
                  type="submit"
                  busy={isPending}
                  busyLabel="提交中…"
                  disabled={!canWrite || isPending}
                >
                  {resultUnknown ? '重试原提交' : '提交缺陷'}
                </Button>
              </div>
            </footer>
          </form>
          {confirmDiscard && (
            <DiscardDraftDialog
              onCancel={() => setConfirmDiscard(false)}
              onDiscard={() => closeDraft(true)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
