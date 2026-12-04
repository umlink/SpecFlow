import { FeedbackDialog } from '@/components/common/error-dialog';
import { detailSectionHeadingClassName } from '@/components/common/section-heading';
import { prioritySchema, priorityValues } from '@/lib/work-item-definitions';
import { ScrollArea } from '@/components/ui/scroll-area';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { useEffect, useRef, useState } from 'react';
import type { SearchSelectOption } from '@/components/common/remote-search-select';
import { Textarea } from '@/components/ui/textarea';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Maximize, Minimize, Plus, Trash2, XIcon } from 'lucide-react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { TitleInput } from '@/components/common/title-input';
import { PriorityBadge } from '@/components/business/priority-badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { ApiError } from '@/lib/api/client';
import { useSession } from '@/lib/auth/session';
import { TestCaseAssigneeSelect } from './test-case-assignee-select';
import { TestCaseModuleSelect } from './test-case-module-select';
import { clientErrorCodes } from '@/lib/api/error-codes';
import { RequirementSearchSelect } from '@/features/requirements';
import { cn } from '@/lib/utils';
import {
  createTestCase,
  updateTestCase,
  type TestCaseCreateBody,
  type TestCasePatchBody,
} from './api';
import { syncTestCaseWrite } from './test-case-list-cache';
import { testCaseBasisInputSchema, testCaseStepInputSchema, type TestCase } from './schemas';

const maxSteps = 30;
const compactTextarea = 'min-h-8 max-h-28 resize-none overflow-y-auto py-1.5 leading-5';
const stepColumns = [
  { name: 'action', label: '操作步骤', inputLabel: '操作' },
  { name: 'expected', label: '预期结果', inputLabel: '预期' },
] as const;

const formSchema = z.object({
  businessModuleId: z.uuid('请选择业务模块'),
  assigneeId: z.uuid('请选择责任人'),
  requirementId: z.string().uuid('请选择关联需求'),
  title: z.string().trim().min(1, '请输入用例名称').max(200, '用例名称不能超过 200 个字符'),
  priority: prioritySchema,
  method: z.enum(['api', 'browser', 'script', 'manual']),
  preconditionMd: z.string().max(10000).optional(),
  basisText: testCaseBasisInputSchema,
  steps: z.array(testCaseStepInputSchema).min(1).max(maxSteps),
});
type FormValues = z.infer<typeof formSchema>;

function defaultValues(testCase?: TestCase): FormValues {
  return {
    businessModuleId: testCase?.businessModule?.id ?? '',
    assigneeId: testCase?.assignee?.id ?? '',
    requirementId: testCase?.requirementId ?? '',
    title: testCase?.title ?? '',
    priority: testCase?.priority ?? 'P2',
    method: testCase?.method ?? 'manual',
    preconditionMd: testCase?.preconditionMd ?? '',
    basisText: '',
    steps: testCase?.steps.length ? testCase.steps : [{ action: '', expected: '' }],
  };
}

export function TestCaseEditorDialog({
  tenantId,
  projectId,
  requirementId: initialRequirementId,
  requirementLabel,
  testCase,
  open,
  onOpenChange,
  additionalDirty = false,
}: {
  tenantId: string;
  projectId: string;
  requirementId?: string;
  requirementLabel?: string;
  testCase?: TestCase;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  additionalDirty?: boolean;
}) {
  const session = useSession();
  const [full, setFull] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [moduleOption, setModuleOption] = useState<SearchSelectOption | null>(null);
  const [assigneeOption, setAssigneeOption] = useState<SearchSelectOption | null>(null);
  const queryClient = useQueryClient();
  const keyRef = useRef<string | null>(null);
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      ...defaultValues(testCase),
      assigneeId: testCase?.assignee?.id ?? session.user?.id ?? '',
      requirementId: testCase?.requirementId ?? initialRequirementId ?? '',
    },
  });
  const selectedRequirementId = useWatch({ control: form.control, name: 'requirementId' });
  const businessModuleId = useWatch({ control: form.control, name: 'businessModuleId' });
  const assigneeId = useWatch({ control: form.control, name: 'assigneeId' });
  const steps = useFieldArray({ control: form.control, name: 'steps' });
  const priority = useWatch({ control: form.control, name: 'priority' });
  const method = useWatch({ control: form.control, name: 'method' });
  useEffect(() => {
    if (open && !form.formState.isDirty)
      form.reset({
        ...defaultValues(testCase),
        assigneeId: testCase?.assignee?.id ?? session.user?.id ?? '',
        requirementId: testCase?.requirementId ?? initialRequirementId ?? '',
      });
  }, [form, open, testCase, initialRequirementId, session.user?.id]);
  const mutation = useMutation({
    mutationFn: (values: FormValues) => {
      if (testCase) {
        const body: TestCasePatchBody = {
          businessModuleId: values.businessModuleId,
          assigneeId: values.assigneeId,
          version: testCase.version,
          title: values.title,
          priority: values.priority,
          method: values.method,
          preconditionMd: values.preconditionMd || null,
          steps: values.steps,
        };
        return updateTestCase(
          tenantId,
          projectId,
          testCase.id,
          body,
          keyRef.current ?? (keyRef.current = crypto.randomUUID()),
        );
      }
      const body: TestCaseCreateBody = {
        businessModuleId: values.businessModuleId,
        assigneeId: values.assigneeId,
        title: values.title,
        priority: values.priority,
        method: values.method,
        preconditionMd: values.preconditionMd || null,
        ...(values.basisText ? { basisText: values.basisText } : {}),
        steps: values.steps,
      };
      return createTestCase(
        tenantId,
        projectId,
        values.requirementId,
        body,
        keyRef.current ?? (keyRef.current = crypto.randomUUID()),
      );
    },
    onSuccess: async (saved) => {
      await syncTestCaseWrite(queryClient, tenantId, projectId, saved);
      keyRef.current = null;
      setFull(false);
      form.reset(defaultValues(testCase));
      setModuleOption(null);
      setAssigneeOption(null);
      onOpenChange(false);
    },
  });
  function closeEditor() {
    setConfirmDiscard(false);
    form.reset(defaultValues(testCase));
    keyRef.current = null;
    setFull(false);
    setModuleOption(null);
    setAssigneeOption(null);
    onOpenChange(false);
  }
  function changeOpen(next: boolean) {
    if (mutation.isPending) return;
    if (next) {
      onOpenChange(true);
      return;
    }
    if (form.formState.isDirty) {
      setConfirmDiscard(true);
      return;
    }
    closeEditor();
  }
  async function submit(values: FormValues): Promise<void> {
    form.clearErrors('root');
    try {
      await mutation.mutateAsync(values);
    } catch (error) {
      const resultUnknown =
        error instanceof ApiError && error.code === clientErrorCodes.NETWORK_ERROR;
      if (error instanceof ApiError && error.code !== clientErrorCodes.NETWORK_ERROR)
        keyRef.current = null;
      form.setError('root', {
        type: resultUnknown ? 'warning' : 'error',
        message:
          error instanceof ApiError
            ? error.message
            : error instanceof Error
              ? error.message
              : '保存未完成，请重试。',
      });
    }
  }
  return (
    <>
      <UnsavedNavigation
        dirty={(open && form.formState.isDirty) || additionalDirty}
        description="测试用例还有未保存内容，离开会丢失本次编辑。"
      />
      <Dialog
        disablePointerDismissal
        open={open}
        onOpenChange={(next, details) => {
          if (!next && details.reason === 'escape-key') {
            setFull(false);
            return;
          }
          changeOpen(next);
        }}
      >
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
            onSubmit={(event) => void form.handleSubmit(submit)(event)}
            noValidate
          >
            <DialogHeader className="gap-3 border-b p-4">
              <div className="flex items-start justify-between gap-3">
                <Field className="min-w-0 flex-1 gap-1">
                  <DialogTitle className="sr-only">
                    {testCase ? '编辑测试用例' : '新建测试用例'}
                  </DialogTitle>
                  <DialogDescription className="sr-only">
                    填写用例属性、操作步骤和对应的预期结果。
                  </DialogDescription>
                  <TitleInput
                    id="test-case-title"
                    aria-label="用例名称"
                    aria-invalid={Boolean(form.formState.errors.title)}
                    placeholder="例如 无权成员无法编辑任务"
                    maxLength={200}
                    autoComplete="off"
                    disabled={mutation.isPending}
                    {...form.register('title')}
                  />
                  <FieldError errors={[form.formState.errors.title]} />
                </Field>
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
              <div className="flex flex-wrap items-start gap-2">
                {!testCase && (
                  <Field className="w-fit max-w-full gap-1">
                    <RequirementSearchSelect
                      tenantId={tenantId}
                      projectId={projectId}
                      value={selectedRequirementId}
                      selectedLabel={requirementLabel}
                      selectedLabelPrefix="需求："
                      required
                      showOptionDetails
                      disabled={mutation.isPending}
                      onChange={(value) => {
                        const next = value ?? '';
                        if (next === selectedRequirementId) return;
                        form.setValue('requirementId', next, {
                          shouldValidate: true,
                          shouldDirty: true,
                        });
                        form.setValue('businessModuleId', '', { shouldDirty: true });
                        setModuleOption(null);
                      }}
                    />
                    <FieldError errors={[form.formState.errors.requirementId]} />
                  </Field>
                )}
                <Field className="w-fit max-w-full gap-1">
                  <TestCaseModuleSelect
                    tenantId={tenantId}
                    projectId={projectId}
                    requirementId={selectedRequirementId}
                    disabled={mutation.isPending}
                    className="max-w-48"
                    value={
                      businessModuleId
                        ? (moduleOption ?? {
                            value: businessModuleId,
                            label: testCase?.businessModule?.name ?? '所选业务模块',
                          })
                        : null
                    }
                    onChange={(option) => {
                      setModuleOption(option);
                      form.setValue('businessModuleId', option?.value ?? '', {
                        shouldDirty: true,
                        shouldValidate: true,
                      });
                    }}
                  />
                  <FieldError errors={[form.formState.errors.businessModuleId]} />
                </Field>
                <Field className="w-fit max-w-full gap-1">
                  <TestCaseAssigneeSelect
                    tenantId={tenantId}
                    projectId={projectId}
                    disabled={mutation.isPending}
                    className="max-w-48"
                    value={
                      assigneeId
                        ? (assigneeOption ?? {
                            value: assigneeId,
                            label:
                              testCase?.assignee?.displayName ??
                              session.user?.displayName ??
                              '所选责任人',
                          })
                        : null
                    }
                    onChange={(option) => {
                      setAssigneeOption(option);
                      form.setValue('assigneeId', option?.value ?? '', {
                        shouldDirty: true,
                        shouldValidate: true,
                      });
                    }}
                  />
                  <FieldError errors={[form.formState.errors.assigneeId]} />
                </Field>
                <Select
                  value={priority}
                  disabled={mutation.isPending}
                  onValueChange={(value) =>
                    value && form.setValue('priority', value, { shouldDirty: true })
                  }
                >
                  <SelectTrigger aria-label="优先级">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {priorityValues.map((value) => (
                      <SelectItem key={value} value={value}>
                        <PriorityBadge priority={value} />
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={method}
                  disabled={mutation.isPending}
                  onValueChange={(value) =>
                    value && form.setValue('method', value, { shouldDirty: true })
                  }
                >
                  <SelectTrigger aria-label="测试方式">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="manual">人工</SelectItem>
                    <SelectItem value="api">接口</SelectItem>
                    <SelectItem value="browser">浏览器</SelectItem>
                    <SelectItem value="script">脚本</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </DialogHeader>

            <ScrollArea className="min-h-0 flex-1" contentClassName="flex flex-col gap-4 p-4">
              {!testCase && (
                <Field className="gap-2">
                  <FieldLabel htmlFor="test-case-basis" className={detailSectionHeadingClassName}>
                    依据（选填）
                  </FieldLabel>
                  <Textarea
                    {...form.register('basisText')}
                    id="test-case-basis"
                    placeholder="填写资料位置和本用例采用的规则"
                    rows={1}
                    className={compactTextarea}
                    disabled={mutation.isPending}
                    aria-invalid={Boolean(form.formState.errors.basisText)}
                  />
                  <FieldError errors={[form.formState.errors.basisText]} />
                </Field>
              )}
              <Field className="gap-2">
                <FieldLabel
                  htmlFor="test-case-precondition"
                  className={detailSectionHeadingClassName}
                >
                  前置条件（选填）
                </FieldLabel>
                <Textarea
                  {...form.register('preconditionMd')}
                  id="test-case-precondition"
                  placeholder="填写执行所需的账号、设备或环境"
                  rows={1}
                  className={compactTextarea}
                  disabled={mutation.isPending}
                  aria-invalid={Boolean(form.formState.errors.preconditionMd)}
                />
                <FieldError errors={[form.formState.errors.preconditionMd]} />
              </Field>
              <section className="@container min-w-0">
                <h3 className={cn('mb-2', detailSectionHeadingClassName)}>步骤与预期</h3>
                <div className="overflow-hidden rounded-lg border">
                  <Table
                    role="table"
                    aria-label="步骤与预期"
                    className="table-fixed @max-md:block @md:[&_tr>*+*]:border-l"
                  >
                    <TableHeader role="rowgroup" className="bg-muted @max-md:sr-only">
                      <TableRow role="row" className="hover:bg-transparent">
                        <TableHead scope="col" className="w-14 text-center">
                          序号
                        </TableHead>
                        {stepColumns.map(({ name, label }) => (
                          <TableHead key={name} scope="col">
                            {label}
                          </TableHead>
                        ))}
                        <TableHead scope="col" className="w-12">
                          <span className="sr-only">步骤操作</span>
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody role="rowgroup" className="@max-md:block">
                      {steps.fields.map((step, index) => (
                        <TableRow
                          key={step.id}
                          role="row"
                          className="hover:bg-transparent @max-md:grid @max-md:grid-cols-[minmax(0,1fr)_auto]"
                        >
                          <TableCell
                            role="cell"
                            className="text-center text-muted-foreground tabular-nums @max-md:text-left"
                          >
                            <span className="@md:hidden">步骤 </span>
                            {index + 1}
                          </TableCell>
                          {stepColumns.map(({ name, label, inputLabel }) => {
                            const fieldName = `steps.${index}.${name}` as const;
                            const inputId = `test-case-step-${step.id}-${name}`;
                            const error = form.formState.errors.steps?.[index]?.[name];
                            return (
                              <TableCell
                                key={name}
                                role="cell"
                                className="min-w-0 align-top whitespace-normal @max-md:col-span-full @max-md:pt-0"
                              >
                                <span className="mb-1 block text-xs font-medium text-muted-foreground @md:sr-only">
                                  {label}
                                </span>
                                {testCase ? (
                                  <Controller
                                    control={form.control}
                                    name={fieldName}
                                    render={({ field }) => (
                                      <MarkdownEditor
                                        value={field.value}
                                        onChange={field.onChange}
                                        ariaLabel={`步骤 ${index + 1} ${inputLabel}`}
                                        placeholder={
                                          name === stepColumns[0].name
                                            ? '描述具体操作'
                                            : '说明应观察到的结果'
                                        }
                                        height={160}
                                        disabled={mutation.isPending}
                                      />
                                    )}
                                  />
                                ) : (
                                  <Textarea
                                    {...form.register(fieldName)}
                                    id={inputId}
                                    aria-label={`步骤 ${index + 1} ${inputLabel}`}
                                    placeholder={
                                      name === stepColumns[0].name
                                        ? '描述具体操作'
                                        : '说明应观察到的结果'
                                    }
                                    aria-invalid={Boolean(error)}
                                    aria-describedby={error ? `${inputId}-error` : undefined}
                                    className={compactTextarea}
                                    rows={1}
                                    disabled={mutation.isPending}
                                  />
                                )}
                                <FieldError
                                  id={`${inputId}-error`}
                                  className="mt-1"
                                  errors={[error]}
                                />
                              </TableCell>
                            );
                          })}
                          <TableCell
                            role="cell"
                            className="text-center @max-md:col-start-2 @max-md:row-start-1"
                          >
                            <Tooltip>
                              <TooltipTrigger
                                render={
                                  <Button
                                    type="button"
                                    size="icon-sm"
                                    variant="ghost"
                                    className="text-destructive hover:text-destructive"
                                    aria-label={`删除步骤 ${index + 1}`}
                                    disabled={mutation.isPending || steps.fields.length <= 1}
                                    onClick={() => steps.remove(index)}
                                  />
                                }
                              >
                                <Trash2 className="size-4" aria-hidden="true" />
                              </TooltipTrigger>
                              <TooltipContent>删除</TooltipContent>
                            </Tooltip>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  disabled={mutation.isPending || steps.fields.length >= maxSteps}
                  onClick={() => steps.append({ action: '', expected: '' })}
                >
                  <Plus data-icon="inline-start" className="text-theme-emphasis" />
                  添加步骤
                </Button>
              </section>
            </ScrollArea>

            <DialogFooter className="mx-0 mb-0 flex-row justify-end p-4">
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
                保存用例
              </Button>
            </DialogFooter>
            <FeedbackDialog
              type={form.formState.errors.root?.type === 'warning' ? 'warning' : 'error'}
              message={form.formState.errors.root?.message}
            />
            {confirmDiscard && (
              <FeedbackDialog
                type="confirm"
                title="放弃未保存的修改？"
                message="关闭后，本次填写的测试用例内容将丢失。"
                cancelLabel="继续编辑"
                confirmLabel="放弃并关闭"
                destructive
                onClose={() => setConfirmDiscard(false)}
                onConfirm={closeEditor}
              />
            )}
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
