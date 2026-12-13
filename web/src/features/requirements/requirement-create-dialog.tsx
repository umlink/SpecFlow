import { DiscardDraftDialog } from '@/components/common/discard-draft-dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { WorkItemAttachmentMedia } from '@/features/work-items/attachment-media';
import { useProjectAccess } from '@/features/projects';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { useSession } from '@/lib/auth/session';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import {
  clearPendingRequirement,
  isCurrentCreateScope,
  readPendingRequirement,
  requirementCreateLifetimeMs,
  savePendingRequirement,
  subscribePendingRequirements,
  type CreateRequirementScope,
  type PendingRequirementCreate,
} from './requirement-create-pending';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { PriorityBadge } from '@/components/business/priority-badge';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Plus } from 'lucide-react';
import { FeedbackDialog } from '@/components/common/error-dialog';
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
import { TitleInput } from '@/components/common/title-input';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { uploadAttachment } from '@/features/work-items/api';
import { ProjectMemberSearchSelect } from '@/features/projects/project-member-search-select';
import { createRequirement } from './api';
import { IterationSearchSelect } from '@/features/iterations/iteration-search-select';
import { requirementScope } from './queries';
import { priorityLabels, requirementStatusLabels } from '@/features/projects';
import { requirementFormSchema } from './schemas';
import type { RequirementDetail, RequirementFormValues } from './schemas';

const emptyRequirementValues: RequirementFormValues = {
  title: '',
  descriptionMd: '',
  acceptanceCriteriaMd: '',
  priority: 'P2',
  assigneeId: '',
  iterationId: '',
};

export function CreateRequirementDialog({
  tenantId,
  projectId,
  onCreated,
}: {
  tenantId: string;
  projectId: string;
  onCreated: (requirement: RequirementDetail) => void;
}) {
  const session = useSession();
  // A same-identity refresh briefly re-reads /me as initializing. Keep the
  // in-flight operation mounted; submit still requires an authenticated scope.
  if (
    !session.user ||
    session.tenantId !== tenantId ||
    (session.status !== 'authenticated' && session.status !== 'initializing')
  )
    return null;
  const scope = { userId: session.user.id, tenantId, projectId };
  return (
    <ScopedCreateRequirementDialog
      key={JSON.stringify(scope)}
      scope={scope}
      onCreated={onCreated}
    />
  );
}

function ScopedCreateRequirementDialog({
  scope,
  onCreated,
}: {
  scope: CreateRequirementScope;
  onCreated: (requirement: RequirementDetail) => void;
}) {
  const { tenantId, projectId } = scope;
  const { canWrite } = useProjectAccess(tenantId, projectId);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [open, setOpen] = useState(false);
  const [dismissedResult, setDismissedResult] = useState<unknown>(null);
  const [now, setNow] = useState(Date.now);
  const queryClient = useQueryClient();
  const pending = useSyncExternalStore(subscribePendingRequirements, () =>
    readPendingRequirement(scope),
  );
  const actionLock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const form = useForm<RequirementFormValues>({
    resolver: zodResolver(requirementFormSchema),
    defaultValues: pending?.values ?? emptyRequirementValues,
  });
  const { errors, isSubmitting, isDirty } = form.formState;
  const priority = useWatch({ control: form.control, name: 'priority' });
  const assigneeId = useWatch({ control: form.control, name: 'assigneeId' });
  const iterationId = useWatch({ control: form.control, name: 'iterationId' });
  const documents = useWatch({ control: form.control, name: 'documents' });
  const descriptionMd = useWatch({ control: form.control, name: 'descriptionMd' });
  const acceptanceCriteriaMd = useWatch({ control: form.control, name: 'acceptanceCriteriaMd' });
  const mutation = useMutation({
    mutationFn: (record: PendingRequirementCreate) =>
      createRequirement(tenantId, projectId, record.values, record.key),
    retry: false,
  });
  const frozen = Boolean(pending) || mutation.isPending || !canWrite;
  const expired = Boolean(pending && now - pending.startedAt >= requirementCreateLifetimeMs);
  useEffect(() => {
    if (!pending) return;
    const remaining = pending.startedAt + requirementCreateLifetimeMs - Date.now();
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(remaining, 0));
    return () => window.clearTimeout(timer);
  }, [pending]);
  const recoveryStopped = expired || pending?.blocked;
  let recoveryDescription = '输入已冻结；仅回放原请求找回结果。收起不会撤销创建。';
  if (expired)
    recoveryDescription = '原请求已超过7天，已停止回放，请人工核验；按标题搜不到不代表未创建。';
  else if (pending?.blocked)
    recoveryDescription = '原请求无法安全回放，请人工核验，不会自动更换幂等标识。';
  function changeOpen(next: boolean, discard = false): void {
    if (!next && actionLock.current) return;
    if (!next && isDirty && !pending && !discard) return setConfirmDiscard(true);
    setConfirmDiscard(false);
    setOpen(next);
    setNow(Date.now());
    if (next && pending) form.reset(structuredClone(pending.values));
    if (!next && !pending) form.reset();
  }
  async function submit(values: RequirementFormValues): Promise<void> {
    if (actionLock.current || !canWrite || !isCurrentCreateScope(scope)) return;
    const previous = readPendingRequirement(scope);
    if (
      previous &&
      (previous.blocked || Date.now() - previous.startedAt >= requirementCreateLifetimeMs)
    )
      return;
    const record = previous ?? {
      scope,
      key: crypto.randomUUID(),
      values: structuredClone(values),
      startedAt: Date.now(),
      blocked: false,
    };
    actionLock.current = true;
    savePendingRequirement(record);
    form.clearErrors('root');
    try {
      const requirement = await mutation.mutateAsync(record);
      if (!isCurrentCreateScope(scope)) return;
      // Commit the guard removal before onCreated may navigate to the new detail.
      flushSync(() => {
        clearPendingRequirement(record);
        if (mounted.current) {
          setOpen(false);
          form.reset(emptyRequirementValues);
        }
      });
      if (!mounted.current) return;
      onCreated(requirement);
      void queryClient
        .invalidateQueries({ queryKey: requirementScope(tenantId, projectId) })
        .catch(() => undefined);
    } catch (error) {
      if (!isCurrentCreateScope(scope)) return;
      // Only the first, explicit validation rejection proves this operation did not run.
      // A restored record is uncertain even if its original component never saw a response.
      const definiteRejection =
        !previous &&
        error instanceof ApiError &&
        (error.status === 400 || error.status === 422) &&
        (error.code === serverErrorCodes.FIELD_VALIDATION ||
          error.code === serverErrorCodes.INVALID_VALUE);
      const message =
        error instanceof ApiError ? error.message : '创建需求未完成，请检查网络后重试。';
      if (definiteRejection) clearPendingRequirement(record);
      else {
        const blocked =
          error instanceof ApiError &&
          (error.code === serverErrorCodes.IDEMPOTENCY_CONFLICT ||
            error.status === 403 ||
            error.status === 404);
        savePendingRequirement({ ...record, blocked, message });
      }
      if (mounted.current) form.setError('root', { message });
    } finally {
      actionLock.current = false;
    }
  }
  return (
    <>
      <UnsavedNavigation
        dirty={Boolean(pending) || mutation.isPending}
        saving={mutation.isPending}
        description="新建结果可能尚未确定，可能已创建。关闭或离开不会撤销创建；刷新页面将丢失本次恢复记录，请先找回结果。"
      />
      <Dialog
        open={open}
        disablePointerDismissal
        onOpenChange={(next, details) => {
          if (!next && details.reason === 'escape-key') return;
          changeOpen(next);
        }}
      >
        <DialogTrigger
          disabled={!canWrite}
          render={
            <Button type="button" size="sm">
              <Plus data-icon="inline-start" />
              新建需求
            </Button>
          }
        />
        <DialogContent
          scrollable={false}
          className="flex h-[85dvh] max-w-[min(960px,90vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(960px,90vw)]"
        >
          <DialogHeader className="shrink-0 border-b p-4 pr-14">
            <DialogTitle>新建需求</DialogTitle>
            <DialogDescription>
              需求初始为草案，可先留在未规划；进入实现中前需排入迭代。
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex min-h-0 flex-1 flex-col"
            noValidate
            onSubmit={(event) => {
              if (pending) {
                event.preventDefault();
                void submit(pending.values);
              } else void form.handleSubmit(submit)(event);
            }}
          >
            <ScrollArea className="min-h-0 flex-1" contentClassName="px-4 pb-4">
              <FieldGroup className="gap-3 bg-popover py-4 sm:sticky sm:top-0 sm:z-10">
                <Field data-invalid={Boolean(errors.title)}>
                  <FieldLabel htmlFor="requirement-title">标题</FieldLabel>
                  <TitleInput
                    className="w-full"
                    id="requirement-title"
                    disabled={frozen}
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
                      disabled={frozen}
                      onValueChange={(value) => {
                        if (value) form.setValue('priority', value, { shouldDirty: true });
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
                    <FieldLabel>负责人</FieldLabel>
                    <ProjectMemberSearchSelect
                      className="w-full max-w-none"
                      tenantId={tenantId}
                      projectId={projectId}
                      mode="assign"
                      value={assigneeId ?? ''}
                      disabled={frozen}
                      onChange={(value) =>
                        form.setValue('assigneeId', value ?? '', { shouldDirty: true })
                      }
                    />
                  </Field>
                  <Field>
                    <FieldLabel>所属迭代</FieldLabel>
                    <IterationSearchSelect
                      className="w-full max-w-none"
                      tenantId={tenantId}
                      projectId={projectId}
                      mode="assign"
                      value={iterationId ?? ''}
                      disabled={frozen}
                      onChange={(value) =>
                        form.setValue('iterationId', value ?? '', { shouldDirty: true })
                      }
                    />
                  </Field>
                </div>
              </FieldGroup>
              <FieldGroup className="gap-4">
                <Field data-invalid={Boolean(errors.descriptionMd)}>
                  <FieldLabel>需求描述</FieldLabel>
                  <WorkItemAttachmentMedia tenantId={tenantId} projectId={projectId}>
                    <MarkdownEditor
                      document={documents?.descriptionMd}
                      value={descriptionMd ?? ''}
                      disabled={frozen}
                      onChange={(next, document) => {
                        form.setValue('descriptionMd', next, {
                          shouldValidate: true,
                          shouldDirty: true,
                        });
                        form.setValue(
                          'documents',
                          { ...form.getValues('documents'), descriptionMd: document },
                          { shouldDirty: true },
                        );
                      }}
                      ariaLabel="需求描述"
                      placeholder="描述需求背景、目标和具体范围"
                      uploadFile={(file) => uploadAttachment(tenantId, projectId, file)}
                    />
                  </WorkItemAttachmentMedia>
                  <FieldError errors={[errors.descriptionMd]} />
                </Field>
                <Field data-invalid={Boolean(errors.acceptanceCriteriaMd)}>
                  <FieldLabel>验收标准（可选）</FieldLabel>
                  <WorkItemAttachmentMedia tenantId={tenantId} projectId={projectId}>
                    <MarkdownEditor
                      document={documents?.acceptanceCriteriaMd}
                      value={acceptanceCriteriaMd ?? ''}
                      disabled={frozen}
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
            </ScrollArea>
            <DialogFooter className="m-0 shrink-0 flex-row flex-wrap justify-end rounded-none">
              <Button
                type="button"
                variant="secondary"
                disabled={mutation.isPending}
                onClick={() => changeOpen(false)}
              >
                {pending ? '收起' : '取消'}
              </Button>
              <Button
                type="submit"
                busy={mutation.isPending || isSubmitting}
                busyLabel="提交中…"
                disabled={
                  mutation.isPending || isSubmitting || !canWrite || Boolean(recoveryStopped)
                }
              >
                {pending ? '重试原请求/找回结果' : '创建需求'}
              </Button>
            </DialogFooter>
          </form>
          {confirmDiscard && (
            <DiscardDraftDialog
              onCancel={() => setConfirmDiscard(false)}
              onDiscard={() => changeOpen(false, true)}
            />
          )}
          <FeedbackDialog
            title={pending ? '结果尚未确定，可能已创建' : '创建需求未完成'}
            type={pending ? 'warning' : 'error'}
            eventKey={pending ?? mutation.error}
            onClose={() => setDismissedResult(pending ?? mutation.error)}
            message={
              open &&
              !Object.is(dismissedResult, pending ?? mutation.error) &&
              !mutation.isPending &&
              (pending || errors.root?.message) ? (
                <>
                  {pending && <p>{recoveryDescription}</p>}
                  <p>{errors.root?.message ?? pending?.message}</p>
                </>
              ) : null
            }
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
export function requirementStatusLabel(status: string): string {
  return requirementStatusLabels[status] ?? status;
}
