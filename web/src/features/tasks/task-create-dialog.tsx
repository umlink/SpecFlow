import { useProjectAccess } from '@/features/projects';
import { Checkbox } from '@/components/ui/checkbox';
import { useEffect, useRef, useState } from 'react';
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
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api/client';
import { clientErrorCodes } from '@/lib/api/error-codes';
import { uploadAttachment } from '@/features/work-items/api';
import {
  priorityLabels,
  projectCandidatesQuery,
  requirementStatusLabels,
} from '@/features/projects';
import { projectIterationsQuery } from '@/features/iterations';
import { requirementOptionsQuery } from '@/features/requirements';
import type { RequirementDetail } from '@/features/requirements';
import { createTask } from './api';
import { invalidateTaskScope } from './queries';
import { taskFormSchema } from './schemas';
import type { TaskDetail, TaskFormValues } from './schemas';

export function CreateTaskDialog({
  tenantId,
  projectId,
  onCreated,
  parent,
  requirement,
  autoOpen = false,
  onClosed,
}: {
  tenantId: string;
  projectId: string;
  onCreated: (task: TaskDetail) => void;
  parent?: TaskDetail;
  requirement?: RequirementDetail;
  autoOpen?: boolean;
  onClosed?: () => void;
}) {
  const { canWrite } = useProjectAccess(tenantId, projectId);
  const [open, setOpen] = useState(autoOpen);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const [confirmCompleted, setConfirmCompleted] = useState(false);
  const queryClient = useQueryClient();
  const idempotency = useRef<string | null>(null);
  const form = useForm<TaskFormValues>({
    resolver: zodResolver(taskFormSchema),
    defaultValues: {
      title: '',
      descriptionMd: '',
      priority: 'P2',
      assigneeId: '',
      requirementId: requirement?.id ?? parent?.requirementId ?? '',
      iterationId: requirement?.iterationId ?? parent?.iterationId ?? '',
      estimateHours: '',
      dueDate: '',
    },
  });
  const { errors, isSubmitting } = form.formState;
  const priority = useWatch({ control: form.control, name: 'priority' });
  const descriptionMd = useWatch({ control: form.control, name: 'descriptionMd' });
  const assigneeId = useWatch({ control: form.control, name: 'assigneeId' });
  const requirementId = useWatch({ control: form.control, name: 'requirementId' });
  const iterationId = useWatch({ control: form.control, name: 'iterationId' });
  const members = useQuery(projectCandidatesQuery(tenantId, projectId, '', open));
  const iterations = useQuery(projectIterationsQuery(tenantId, projectId));
  const requirements = useQuery(requirementOptionsQuery(tenantId, projectId, open));
  const mutation = useMutation({
    mutationFn: (values: TaskFormValues) => {
      const key = (idempotency.current ??= crypto.randomUUID());
      return createTask(tenantId, projectId, values, key, parent?.id, confirmCompleted);
    },
  });
  function changeOpen(next: boolean): void {
    if (!next && mutation.isPending) return;
    setOpen(next);
    if (!next) {
      form.reset();
      setConfirmCompleted(false);
      idempotency.current = null;
      onClosed?.();
    }
  }
  async function submit(values: TaskFormValues): Promise<void> {
    if (mutation.isPending || !canWrite) return;
    form.clearErrors('root');
    try {
      const task = await mutation.mutateAsync(values);
      idempotency.current = null;
      await invalidateTaskScope(queryClient, tenantId, projectId, task.id);
      if (!live.current) return;
      setOpen(false);
      onCreated(task);
    } catch (error) {
      if (!live.current) return;
      if (error instanceof ApiError && error.code !== clientErrorCodes.NETWORK_ERROR)
        idempotency.current = null;
      form.setError('root', {
        message: error instanceof ApiError ? error.message : '创建任务未完成，请检查网络后重试。',
      });
    }
  }
  const linkedRequirement =
    requirement ?? requirements.data?.items.find((item) => item.id === requirementId);
  const requirementItems = requirement
    ? [requirement]
    : (requirements.data?.items ?? []).filter((item) => item.status !== 'cancelled');
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger
        disabled={!canWrite}
        render={
          <Button type="button">
            <Plus data-icon="inline-start" />
            {parent ? '新建子任务' : '新建任务'}
          </Button>
        }
      />
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{parent ? '新建子任务' : '新建任务'}</DialogTitle>
          <DialogDescription>
            任务初始为待办；关联需求时迭代自动取需求当前迭代，也可不关联需求单独排入迭代。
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
              <FieldLabel htmlFor="task-title">标题</FieldLabel>
              <Textarea
                id="task-title"
                rows={2}
                placeholder="一句话描述要完成什么"
                aria-invalid={Boolean(errors.title)}
                {...form.register('title')}
              />
              <FieldError errors={[errors.title]} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="task-priority">优先级</FieldLabel>
                <Select
                  value={priority}
                  onValueChange={(value) => {
                    if (value) form.setValue('priority', value);
                  }}
                >
                  <SelectTrigger id="task-priority" className="w-full">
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
                <FieldLabel htmlFor="task-assignee">负责人</FieldLabel>
                <Select
                  value={assigneeId || 'none'}
                  onValueChange={(value) =>
                    form.setValue('assigneeId', value === 'none' ? '' : (value ?? ''))
                  }
                >
                  <SelectTrigger id="task-assignee" className="w-full">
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
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="task-requirement">关联需求</FieldLabel>
                <Select
                  value={requirementId || 'none'}
                  disabled={Boolean(requirement)}
                  onValueChange={(value) => {
                    setConfirmCompleted(false);
                    form.setValue('requirementId', value === 'none' ? '' : (value ?? ''));
                  }}
                >
                  <SelectTrigger id="task-requirement" className="w-full">
                    <SelectValue>
                      {linkedRequirement
                        ? linkedRequirement.title
                        : requirementId
                          ? '已选需求'
                          : '不关联需求'}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">不关联需求</SelectItem>
                    {requirementItems.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        <span className="font-mono text-xs">{item.code}</span>
                        <span className="ml-2">{item.title}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="task-iteration">所属迭代</FieldLabel>
                <Select
                  value={iterationId || 'none'}
                  disabled={Boolean(requirementId)}
                  onValueChange={(value) =>
                    form.setValue('iterationId', value === 'none' ? '' : (value ?? ''))
                  }
                >
                  <SelectTrigger id="task-iteration" className="w-full">
                    <SelectValue>
                      {requirementId
                        ? '跟随需求当前迭代'
                        : iterationId
                          ? (iterations.data?.items.find((item) => item.id === iterationId)?.name ??
                            '已选迭代')
                          : '未排入迭代'}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">未排入迭代</SelectItem>
                    {(iterations.data?.items ?? [])
                      .filter((item) => item.status !== 'completed')
                      .map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          {item.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  {requirementId
                    ? `关联「${requirementStatusLabels[linkedRequirement?.status ?? ''] ?? '需求'}」状态的需求时，任务迭代取需求当前迭代。`
                    : '仅计划中/进行中的迭代可接收任务。'}
                </p>
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={Boolean(errors.estimateHours)}>
                <FieldLabel htmlFor="task-estimate">估算工时（小时）</FieldLabel>
                <Input
                  id="task-estimate"
                  type="text"
                  inputMode="decimal"
                  placeholder="如 4 或 1.5，可留空"
                  aria-invalid={Boolean(errors.estimateHours)}
                  {...form.register('estimateHours')}
                />
                <FieldError errors={[errors.estimateHours]} />
              </Field>
              <Field data-invalid={Boolean(errors.dueDate)}>
                <FieldLabel htmlFor="task-due">截止日期</FieldLabel>
                <Input
                  id="task-due"
                  type="date"
                  aria-invalid={Boolean(errors.dueDate)}
                  {...form.register('dueDate')}
                />
                <FieldError errors={[errors.dueDate]} />
              </Field>
            </div>
            <Field data-invalid={Boolean(errors.descriptionMd)}>
              <FieldLabel>描述（Markdown）</FieldLabel>
              <MarkdownEditor
                value={descriptionMd ?? ''}
                onChange={(next) => form.setValue('descriptionMd', next, { shouldValidate: true })}
                ariaLabel="任务描述"
                placeholder="支持 Markdown，可插入表格、图片、公式与图表"
                uploadFile={(file) => uploadAttachment(tenantId, projectId, file)}
              />
              <FieldError errors={[errors.descriptionMd]} />
            </Field>
          </FieldGroup>
          {errors.root?.message && (
            <Alert variant="destructive">
              <AlertTitle>创建任务未完成</AlertTitle>
              <AlertDescription>{errors.root.message}</AlertDescription>
            </Alert>
          )}
          {linkedRequirement?.status === 'done' && (
            <Field orientation="horizontal">
              <Checkbox
                id="confirm-completed-requirement"
                checked={confirmCompleted}
                onCheckedChange={(value) => setConfirmCompleted(value === true)}
              />
              <FieldLabel htmlFor="confirm-completed-requirement">
                明确保留需求已完成状态，继续创建关联任务（不会自动重开需求）
              </FieldLabel>
            </Field>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => changeOpen(false)}
            >
              取消
            </Button>
            <Button
              type="submit"
              disabled={
                mutation.isPending ||
                !canWrite ||
                isSubmitting ||
                linkedRequirement?.status === 'cancelled' ||
                (linkedRequirement?.status === 'done' && !confirmCompleted)
              }
            >
              {mutation.isPending && <Spinner data-icon="inline-start" />}
              创建任务
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
