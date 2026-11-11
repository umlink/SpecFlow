import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Save, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldGroup, FieldLabel, FieldError } from '@/components/ui/field';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Separator } from '@/components/ui/separator';
import { Trace, TraceLine, TraceTitle, TraceDescription } from '@/components/ui/trace';
import { Item, ItemContent, ItemTitle, ItemActions } from '@/components/ui/item';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/common/option-dropdown';
import { ProjectMemberSearchSelect } from '@/features/projects/project-member-search-select';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { paths } from '@/lib/paths';
import { ApiError } from '@/lib/api/client';
import { invalidateRequirementScope } from './queries';
import { saveAssistantDrafts, confirmAssistantDrafts } from './requirement-assistant-api';
import type { AssistantDraftResponse, DraftConfirm } from './requirement-assistant-schemas';
import type { ResourceScope } from './resource-schemas';

const formSchema = z.object({
  drafts: z
    .array(
      z.object({
        draftId: z.string(),
        title: z.string().trim().min(1, '请填写任务标题').max(200),
        descriptionMd: z.string().nullable().optional(),
        priority: z.enum(['P0', 'P1', 'P2', 'P3']),
        assigneeId: z.string().nullable().optional(),
        estimateHours: z
          .string()
          .nullable()
          .optional()
          .refine(
            (v) => !v || (/^\d{1,4}(\.\d{1,2})?$/.test(v) && Number(v) > 0),
            '估算需为大于 0、最多两位小数的数字',
          ),
      }),
    )
    .max(8),
  selectedDraftIds: z.array(z.string()).max(8),
});
type Values = z.infer<typeof formSchema>;
const media = '(min-width: 1280px)';
function subscribe(listener: () => void) {
  const m = window.matchMedia(media);
  m.addEventListener('change', listener);
  return () => m.removeEventListener('change', listener);
}
const values = (data: AssistantDraftResponse): Values => ({
  drafts:
    data.draftSet?.drafts.map((draft) => ({
      draftId: draft.draftId,
      title: draft.title,
      descriptionMd: draft.descriptionMd,
      priority: draft.priority,
      assigneeId: draft.assigneeId,
      estimateHours: draft.estimateHours,
    })) ?? [],
  selectedDraftIds: data.draftSet?.selectedDraftIds ?? [],
});
export function AssistantDraftPanel({
  scope,
  cid,
  data,
  disabled,
  completedRequirement,
  discarding = false,
  onRefresh,
  onDirty,
  open,
  onOpenChange,
  sources,
}: {
  scope: ResourceScope;
  cid: string;
  data: AssistantDraftResponse | undefined;
  disabled: boolean;
  completedRequirement: boolean;
  discarding?: boolean;
  onRefresh: () => Promise<unknown>;
  onDirty: (dirty: boolean) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sources: ReactNode;
}) {
  const desktop = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(media).matches,
    () => true,
  );
  const [base, setBase] = useState(data);
  const [error, setError] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [keepCompleted, setKeepCompleted] = useState(false);
  const [attempt, setAttempt] = useState<{ key: string; body: DraftConfirm } | null>(null);
  const client = useQueryClient();
  const form = useForm<Values>({
    resolver: zodResolver(formSchema),
    defaultValues: data ? values(data) : { drafts: [], selectedDraftIds: [] },
  });
  const { fields, remove } = useFieldArray({ control: form.control, name: 'drafts' });
  const dirty = form.formState.isDirty;
  useEffect(() => {
    onDirty(dirty && !discarding);
    return () => onDirty(false);
  }, [dirty, discarding, onDirty]);
  if (!dirty && data && base !== data) setBase(data);
  useEffect(() => {
    if (!dirty && data) {
      form.reset(values(data));
    }
  }, [data, dirty, form]);
  const selected = useWatch({ control: form.control, name: 'selectedDraftIds' });
  const mutation = useMutation({
    mutationFn: async (action: 'save' | 'confirm') => {
      setError('');
      if (!base?.draftSet) return;
      const input = await new Promise<Values>((resolve, reject) => {
        void form.handleSubmit(resolve, () => reject(new Error('请检查任务草稿中的字段。')))();
      });
      if (action === 'save') {
        await saveAssistantDrafts(scope, cid, { ...input, draftVersion: base.draftVersion });
      } else {
        const request = attempt ?? {
          key: crypto.randomUUID(),
          body: {
            ...input,
            draftVersion: base.draftVersion,
            sourceRequestId: base.draftSet.sourceRequestId,
            confirmCompletedRequirement: keepCompleted,
          },
        };
        setAttempt(request);
        const result = await confirmAssistantDrafts(scope, cid, request.body, request.key);
        setAttempt(null);
        setConfirmOpen(false);
        await invalidateRequirementScope(
          client,
          scope.tenantId,
          scope.projectId,
          scope.requirementId,
        );
        form.reset(input);
        await onRefresh();
        return result;
      }
      form.reset(input);
      await onRefresh();
    },
    onError: (failure) => {
      if (failure instanceof ApiError && failure.status !== null && failure.status < 500)
        setAttempt(null);
      setError(failure instanceof Error ? failure.message : '操作失败，请保留编辑并重试。');
    },
  });
  const locked =
    disabled || mutation.isPending || base?.draftSet?.state === 'confirmed' || Boolean(attempt);
  const conflicts = dirty && data?.draftVersion !== base?.draftVersion;
  const content = (
    <div className="flex min-h-0 min-w-0 flex-col gap-5">
      {sources}
      <Separator />
      <Trace aria-label="任务草稿概览">
        <TraceLine>
          <TraceTitle>当前任务草稿</TraceTitle>
          <TraceDescription>
            {base?.draftSet?.state === 'confirmed'
              ? '已创建'
              : `${fields.length} 项 · ${dirty ? '未保存' : '已保存'}`}
          </TraceDescription>
        </TraceLine>
      </Trace>
      {(data?.sourceState === 'changed' || conflicts) && (
        <Alert>
          <AlertDescription>
            {conflicts ? '其他页面已更新草稿，本地修改仍保留。' : data?.changedReasons.join(' ')}
            <Button
              variant="ghost"
              size="sm"
              disabled={mutation.isPending}
              onClick={() => {
                if (data) {
                  setBase(data);
                  form.reset(values(data));
                  setAttempt(null);
                }
              }}
            >
              重新载入已保存草稿
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>
            {error}
            {attempt && (
              <Button variant="secondary" size="sm" onClick={() => mutation.mutate('confirm')}>
                按原请求恢复创建结果
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      {base?.draftSet?.confirmation ? (
        <div className="flex flex-col gap-2" aria-label="任务创建结果">
          {base.draftSet.confirmation.createdTasks.map((task) => (
            <Button
              key={task.id}
              variant="link"
              nativeButton={false}
              role="link"
              render={<Link to={paths.task(scope.tenantId, scope.projectId, task.id)} />}
            >
              {task.code}
            </Button>
          ))}
        </div>
      ) : (
        <>
          {!fields.length && (
            <p className="text-sm text-muted-foreground">
              {base?.draftSet
                ? '本轮暂无新增任务，请先澄清问题或继续讨论。'
                : '讨论清楚后，生成任务草稿并在这里编辑确认。'}
            </p>
          )}
          <FieldGroup>
            {fields.map((draft, index) => (
              <div key={draft.id} className="flex min-w-0 flex-col gap-3 border-b pb-5">
                <div className="flex items-center justify-between gap-2">
                  <Field orientation="horizontal">
                    <Checkbox
                      aria-label={`选择任务 ${index + 1}`}
                      checked={selected.includes(draft.draftId)}
                      disabled={locked}
                      onCheckedChange={(checked) =>
                        form.setValue(
                          'selectedDraftIds',
                          checked
                            ? [...selected, draft.draftId]
                            : selected.filter((id) => id !== draft.draftId),
                          { shouldDirty: true },
                        )
                      }
                    />
                    <FieldLabel>任务 {index + 1}</FieldLabel>
                  </Field>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`移除任务 ${index + 1}`}
                    disabled={locked}
                    onClick={() => {
                      form.setValue(
                        'selectedDraftIds',
                        selected.filter((id) => id !== draft.draftId),
                        { shouldDirty: true },
                      );
                      remove(index);
                    }}
                  >
                    <Trash2 />
                  </Button>
                </div>
                <Field data-invalid={Boolean(form.formState.errors.drafts?.[index]?.title)}>
                  <FieldLabel htmlFor={`draft-title-${draft.draftId}`}>标题</FieldLabel>
                  <Input
                    id={`draft-title-${draft.draftId}`}
                    {...form.register(`drafts.${index}.title`)}
                    disabled={locked}
                    aria-invalid={Boolean(form.formState.errors.drafts?.[index]?.title)}
                  />
                  <FieldError>{form.formState.errors.drafts?.[index]?.title?.message}</FieldError>
                </Field>
                <Field>
                  <FieldLabel>描述与验收建议</FieldLabel>
                  <Controller
                    control={form.control}
                    name={`drafts.${index}.descriptionMd`}
                    render={({ field }) => (
                      <MarkdownEditor
                        ariaLabel={`任务 ${index + 1} 描述`}
                        value={field.value ?? ''}
                        onChange={field.onChange}
                        disabled={locked}
                      />
                    )}
                  />
                </Field>
                <Field orientation="horizontal">
                  <FieldLabel>优先级</FieldLabel>
                  <Controller
                    control={form.control}
                    name={`drafts.${index}.priority`}
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={(v) => {
                          if (v) field.onChange(v);
                        }}
                        disabled={locked}
                      >
                        <SelectTrigger aria-label={`任务 ${index + 1} 优先级`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {(['P0', 'P1', 'P2', 'P3'] as const).map((p) => (
                            <SelectItem key={p} value={p}>
                              {p}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </Field>
                <Field orientation="horizontal">
                  <FieldLabel>负责人</FieldLabel>
                  <Controller
                    control={form.control}
                    name={`drafts.${index}.assigneeId`}
                    render={({ field }) => (
                      <ProjectMemberSearchSelect
                        tenantId={scope.tenantId}
                        projectId={scope.projectId}
                        value={field.value ?? ''}
                        onChange={field.onChange}
                        mode="assign"
                        disabled={locked}
                        ariaLabel={`任务 ${index + 1} 负责人`}
                      />
                    )}
                  />
                </Field>
                <Field data-invalid={Boolean(form.formState.errors.drafts?.[index]?.estimateHours)}>
                  <FieldLabel htmlFor={`draft-estimate-${draft.draftId}`}>
                    估算工时（可留空）
                  </FieldLabel>
                  <Controller
                    control={form.control}
                    name={`drafts.${index}.estimateHours`}
                    render={({ field }) => (
                      <Input
                        id={`draft-estimate-${draft.draftId}`}
                        value={field.value ?? ''}
                        inputMode="decimal"
                        disabled={locked}
                        onChange={(e) => field.onChange(e.target.value || null)}
                      />
                    )}
                  />
                  <FieldError>
                    {form.formState.errors.drafts?.[index]?.estimateHours?.message}
                  </FieldError>
                </Field>
              </div>
            ))}
          </FieldGroup>
          {base?.draftSet && (
            <Item>
              <ItemContent>
                <ItemTitle>{selected.length} 项待确认</ItemTitle>
              </ItemContent>
              <ItemActions>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={locked || !dirty}
                  onClick={() => mutation.mutate('save')}
                >
                  <Save data-icon="inline-start" />
                  保存草稿
                </Button>
                <Button
                  size="sm"
                  disabled={
                    locked || !selected.length || data?.sourceState === 'changed' || conflicts
                  }
                  onClick={() => setConfirmOpen(true)}
                >
                  确认创建
                </Button>
              </ItemActions>
            </Item>
          )}
        </>
      )}
    </div>
  );
  return (
    <>
      <UnsavedNavigation
        dirty={!discarding && (dirty || Boolean(attempt))}
        saving={mutation.isPending}
        description="任务草稿还有未保存修改或创建结果待恢复，离开会丢失本地操作记录。"
      />
      <>
        {desktop ? (
          <aside
            className="min-h-0 min-w-0 overflow-y-auto border-l pl-5"
            aria-label="参考资料与任务草稿"
          >
            {content}
          </aside>
        ) : (
          <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
              <SheetHeader>
                <SheetTitle>参考资料与任务草稿</SheetTitle>
              </SheetHeader>
              <div className="px-4 pb-5">{content}</div>
            </SheetContent>
          </Sheet>
        )}
      </>
      <Dialog
        open={confirmOpen}
        onOpenChange={(v) => {
          if (!mutation.isPending && !attempt) setConfirmOpen(v);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>创建选中的 {selected.length} 项任务？</DialogTitle>
            <DialogDescription>
              本次编辑与任务创建将一起保存，任务继承需求当前迭代。
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            {form
              .getValues('drafts')
              .filter((d) => selected.includes(d.draftId))
              .map((d) => (
                <Item key={d.draftId}>
                  <ItemContent>
                    <ItemTitle>{d.title}</ItemTitle>
                  </ItemContent>
                </Item>
              ))}
          </div>
          {completedRequirement && (
            <Field orientation="horizontal">
              <Checkbox
                checked={keepCompleted}
                onCheckedChange={(v) => setKeepCompleted(v === true)}
                id="assistant-keep-completed"
              />
              <FieldLabel htmlFor="assistant-keep-completed">
                确认新增任务，并保留需求已完成状态
              </FieldLabel>
            </Field>
          )}
          <DialogFooter>
            <Button
              variant="secondary"
              disabled={mutation.isPending || Boolean(attempt)}
              onClick={() => setConfirmOpen(false)}
            >
              取消
            </Button>
            <Button
              disabled={mutation.isPending || (completedRequirement && !keepCompleted)}
              onClick={() => mutation.mutate('confirm')}
            >
              {mutation.isPending ? '正在创建…' : '确认创建任务'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
