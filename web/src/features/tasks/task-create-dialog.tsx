import { z } from 'zod';
import { DiscardDraftDialog } from '@/components/common/discard-draft-dialog';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { DatePicker } from '@/components/common/date-picker';
import { WorkItemAttachmentMedia } from '@/features/work-items/attachment-media';
import { ProjectMemberSearchSelect, useProjectAccess } from '@/features/projects';
import { Checkbox } from '@/components/ui/checkbox';
import { useEffect, useRef, useState } from 'react';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { PriorityBadge } from '@/components/business/priority-badge';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ChevronDown, Maximize, Minimize, Plus, XIcon } from 'lucide-react';
import { StatusBadge } from '@/components/business/status-badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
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
import { TitleInput } from '@/components/common/title-input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from '@/components/ui/dropdown-menu';
import { usePendingCreate } from '@/hooks/use-pending-create';
import { uploadAttachment } from '@/features/work-items/api';
import { priorityLabels } from '@/features/projects';
import { RequirementSearchSelect, requirementDetailQuery } from '@/features/requirements';
import type { RequirementDetail } from '@/features/requirements';
import { createTask } from './api';
import { invalidateTaskScope } from './queries';
import { taskFormSchema } from './schemas';
import type { TaskDetail, TaskFormValues } from './schemas';

export function CreateTaskDialog({
  tenantId,
  projectId,
  parent,
  requirement,
  autoOpen = false,
  onClosed,
}: {
  tenantId: string;
  projectId: string;
  parent?: TaskDetail;
  requirement?: RequirementDetail;
  autoOpen?: boolean;
  onClosed?: () => void;
}) {
  const { canWrite, userId } = useProjectAccess(tenantId, projectId);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [open, setOpen] = useState(autoOpen);
  const [full, setFull] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const creation = usePendingCreate(
    JSON.stringify([userId, tenantId, projectId, 'create-task', parent?.id, requirement?.id]),
    taskFormSchema.extend({ confirmCompleted: z.boolean() }),
    ({ confirmCompleted, ...values }, key) =>
      createTask(tenantId, projectId, values, key, parent?.id, confirmCompleted),
  );
  const [confirmCompleted, setConfirmCompleted] = useState(
    creation.pending?.confirmCompleted ?? false,
  );
  const queryClient = useQueryClient();
  const emptyValues: TaskFormValues = {
    title: '',
    descriptionMd: '',
    priority: 'P2',
    assigneeId: '',
    requirementId: requirement?.id ?? parent?.requirementId ?? '',
    estimateHours: '',
    dueDate: '',
  };
  const form = useForm<TaskFormValues>({
    resolver: zodResolver(taskFormSchema),
    defaultValues: creation.pending ?? emptyValues,
  });
  const { errors, isSubmitting, isDirty } = form.formState;
  const priority = useWatch({ control: form.control, name: 'priority' });
  const documents = useWatch({ control: form.control, name: 'documents' });
  const descriptionMd = useWatch({ control: form.control, name: 'descriptionMd' });
  const assigneeId = useWatch({ control: form.control, name: 'assigneeId' });
  const requirementId = useWatch({ control: form.control, name: 'requirementId' });
  const requirementQuery = useQuery({
    ...requirementDetailQuery(tenantId, projectId, requirementId || ''),
    enabled: open && Boolean(requirementId) && !requirement,
  });
  const frozen = !canWrite || Boolean(creation.pending) || creation.saving;
  function close() {
    setOpen(false);
    setConfirmDiscard(false);
    creation.dismiss();
    setFull(false);
    setConfirmCompleted(false);
    form.reset(emptyValues);
    onClosed?.();
  }
  function changeOpen(next: boolean) {
    if (creation.saving || isSubmitting) return;
    if (next) {
      if (creation.pending) {
        form.reset(creation.pending);
        setConfirmCompleted(creation.pending.confirmCompleted);
      }
      setOpen(true);
    } else if (creation.pending) {
      creation.dismiss();
      setOpen(false);
      setFull(false);
      onClosed?.();
    } else if (isDirty) setConfirmDiscard(true);
    else close();
  }
  async function submit(values: TaskFormValues) {
    if (!canWrite || (!creation.pending && startBlocked)) return;
    const task = await creation.submit({ ...values, confirmCompleted });
    if (!task) return;
    if (live.current) close();
    void invalidateTaskScope(queryClient, tenantId, projectId, task.id).catch(() => undefined);
  }
  const linkedRequirement = requirement ?? requirementQuery.data;
  const requirementUnavailable =
    Boolean(requirementId) && (!linkedRequirement || (!requirement && requirementQuery.isError));
  const startBlocked =
    requirementUnavailable ||
    linkedRequirement?.status === 'cancelled' ||
    (linkedRequirement?.status === 'done' && !confirmCompleted);
  return (
    <Dialog
      disablePointerDismissal
      open={open}
      onOpenChange={(next, details) => {
        if (!next && full && details.reason === 'escape-key') {
          setFull(false);
          return;
        }
        if (!next && details.reason === 'escape-key') return;
        changeOpen(next);
      }}
    >
      <DialogTrigger disabled={!canWrite} render={<Button type="button" size="sm" />}>
        <Plus data-icon="inline-start" />
        {parent ? '新建子任务' : '新建任务'}
      </DialogTrigger>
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
            if (creation.pending) {
              event.preventDefault();
              void submit(creation.pending);
              return;
            }
            void form.handleSubmit(submit)(event);
          }}
        >
          <DialogHeader className="shrink-0 gap-3 border-b p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <DialogTitle className="sr-only">{parent ? '新建子任务' : '新建任务'}</DialogTitle>
                <Field data-invalid={Boolean(errors.title)} className="gap-1">
                  <FieldLabel htmlFor="task-title" className="sr-only">
                    标题
                  </FieldLabel>
                  <TitleInput
                    disabled={frozen}
                    id="task-title"
                    placeholder="例如 补齐列表错误提示"
                    aria-invalid={Boolean(errors.title)}
                    maxLength={200}
                    {...form.register('title')}
                  />
                  <FieldError errors={[errors.title]} />
                </Field>
                <DialogDescription className={parent ? 'mt-1 truncate text-xs' : 'sr-only'}>
                  {parent ? `${parent.code} · ${parent.title}` : '填写任务名称与属性后创建任务'}
                </DialogDescription>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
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
                        aria-label="关闭"
                        disabled={creation.saving}
                        onClick={() => changeOpen(false)}
                      />
                    }
                  >
                    <XIcon className="size-5" />
                  </TooltipTrigger>
                  <TooltipContent>关闭</TooltipContent>
                </Tooltip>
              </div>
            </div>
            <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
              <ProjectMemberSearchSelect
                tenantId={tenantId}
                projectId={projectId}
                mode="assign"
                value={assigneeId ?? ''}
                disabled={frozen}
                onChange={(value) =>
                  form.setValue('assigneeId', value ?? '', { shouldDirty: true })
                }
              />
              <span
                className="inline-flex h-7 items-center rounded-lg bg-secondary px-2.5"
                aria-label="初始状态：待办"
              >
                <StatusBadge status="todo" className="bg-transparent!" />
              </span>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={frozen}
                      aria-label="优先级"
                    />
                  }
                >
                  <PriorityBadge priority={priority} />
                  <ChevronDown className="size-3.5 text-muted-foreground" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuRadioGroup
                    value={priority}
                    onValueChange={(value: unknown) => {
                      const parsed = taskFormSchema.shape.priority.safeParse(value);
                      if (parsed.success)
                        form.setValue('priority', parsed.data, { shouldDirty: true });
                    }}
                  >
                    {Object.keys(priorityLabels).map((value) => (
                      <DropdownMenuRadioItem key={value} value={value}>
                        <PriorityBadge priority={value} />
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
              <Field data-invalid={Boolean(errors.dueDate)} className="w-auto gap-1">
                <div className="flex h-7 items-center gap-1.5">
                  <FieldLabel
                    htmlFor="task-due"
                    className="text-xs font-normal text-muted-foreground"
                  >
                    截止日期
                  </FieldLabel>
                  <DatePicker
                    disabled={frozen}
                    id="task-due"
                    ariaLabel="截止日期"
                    className="h-7 w-auto px-2 text-[13px]"
                    placeholder="未设置"
                    value={useWatch({ control: form.control, name: 'dueDate' }) || null}
                    onChange={(value) =>
                      form.setValue('dueDate', value ?? '', {
                        shouldValidate: true,
                        shouldDirty: true,
                      })
                    }
                  />
                </div>
                <FieldError errors={[errors.dueDate]} />
              </Field>
              <Field data-invalid={Boolean(errors.estimateHours)} className="w-auto gap-1">
                <div className="flex h-7 items-center gap-1.5">
                  <FieldLabel
                    htmlFor="task-estimate"
                    className="text-xs font-normal text-muted-foreground"
                  >
                    计划工时
                  </FieldLabel>
                  <Input
                    disabled={frozen}
                    id="task-estimate"
                    type="text"
                    inputMode="decimal"
                    placeholder="未设置"
                    aria-invalid={Boolean(errors.estimateHours)}
                    className="h-7 w-16 px-2 text-[13px] shadow-none md:text-[13px]"
                    {...form.register('estimateHours')}
                  />
                </div>
                <FieldError errors={[errors.estimateHours]} />
              </Field>
              <RequirementSearchSelect
                tenantId={tenantId}
                projectId={projectId}
                className="min-w-[min(10rem,100%)] max-w-[min(300px,100%)] flex-1"
                value={requirementId ?? ''}
                selectedLabel={linkedRequirement?.title}
                selectedLabelPrefix="需求："
                showOptionDetails
                disabled={Boolean(requirement) || frozen}
                onChange={(value) => {
                  setConfirmCompleted(false);
                  form.setValue('requirementId', value ?? '', { shouldDirty: true });
                }}
              />
            </div>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col p-1">
            <WorkItemAttachmentMedia tenantId={tenantId} projectId={projectId}>
              <MarkdownEditor
                document={documents?.descriptionMd}
                value={descriptionMd ?? ''}
                onChange={(next, document) => {
                  form.setValue('descriptionMd', next, { shouldValidate: true, shouldDirty: true });
                  form.setValue(
                    'documents',
                    { ...form.getValues('documents'), descriptionMd: document },
                    { shouldDirty: true },
                  );
                }}
                disabled={frozen}
                ariaLabel="任务描述"
                placeholder="描述任务内容与验收标准"
                fill
                bordered
                uploadFile={(file) => uploadAttachment(tenantId, projectId, file)}
              />
            </WorkItemAttachmentMedia>
            {(errors.descriptionMd ||
              linkedRequirement?.status === 'done' ||
              (requirementId && requirementQuery.isError && !requirement)) && (
              <div className="flex shrink-0 flex-col gap-3 p-4">
                <FieldError errors={[errors.descriptionMd]} />
                {linkedRequirement?.status === 'done' && (
                  <Field orientation="horizontal">
                    <Checkbox
                      disabled={frozen}
                      id="confirm-completed-requirement"
                      checked={confirmCompleted}
                      onCheckedChange={(value) => setConfirmCompleted(value === true)}
                    />
                    <FieldLabel htmlFor="confirm-completed-requirement">
                      明确保留需求已完成状态，继续创建关联任务（不会自动重开需求）
                    </FieldLabel>
                  </Field>
                )}
                {requirementId && requirementQuery.isError && !requirement && (
                  <>
                    <FeedbackDialog
                      title="关联需求加载失败"
                      message="请重新加载关联需求。"
                      eventKey={requirementQuery.errorUpdatedAt}
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => void requirementQuery.refetch()}
                    >
                      重试
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>
          <footer className="flex shrink-0 items-center justify-end gap-2 border-t bg-popover p-4">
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
              busy={creation.saving}
              busyLabel="提交中…"
              disabled={
                creation.saving || !canWrite || isSubmitting || (!creation.pending && startBlocked)
              }
            >
              {creation.expired ? '核对过期记录' : creation.pending ? '重试原提交' : '创建任务'}
            </Button>
          </footer>
        </form>
        {confirmDiscard && (
          <DiscardDraftDialog onCancel={() => setConfirmDiscard(false)} onDiscard={close} />
        )}
        <FeedbackDialog
          message={creation.error}
          type={creation.expired ? 'confirm' : creation.pending ? 'warning' : 'error'}
          title={creation.pending ? '创建结果待确认' : '创建任务未完成'}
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
