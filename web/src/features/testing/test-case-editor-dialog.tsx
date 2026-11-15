import { prioritySchema, priorityValues } from '@/lib/work-item-definitions';
import { ScrollArea } from '@/components/ui/scroll-area';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { useEffect, useRef, useState } from 'react';
import type { SearchSelectOption } from '@/components/common/remote-search-select';
import { Textarea } from '@/components/ui/textarea';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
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
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';
import { Spinner } from '@/components/ui/spinner';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { ApiError } from '@/lib/api/client';
import { useSession } from '@/lib/auth/session';
import { TestCaseAssigneeSelect } from './test-case-assignee-select';
import { TestCaseModuleSelect } from './test-case-module-select';
import { clientErrorCodes } from '@/lib/api/error-codes';
import { requirementOptionsQuery } from '@/features/requirements';
import {
  createTestCase,
  updateTestCase,
  type TestCaseCreateBody,
  type TestCasePatchBody,
} from './api';
import { testingScope } from './queries';
import type { TestCase } from './schemas';

const formSchema = z.object({
  businessModuleId: z.uuid('请选择业务模块'),
  assigneeId: z.uuid('请选择责任人'),
  requirementId: z.string().uuid('请选择关联需求'),
  title: z.string().trim().min(1, '请输入用例名称').max(200, '用例名称不能超过 200 个字符'),
  priority: prioritySchema,
  method: z.enum(['api', 'browser', 'script', 'manual']),
  preconditionMd: z.string().max(10000).optional(),
  steps: z
    .array(
      z.object({
        stepId: z.string().optional(),
        action: z.string().trim().min(1, '请输入操作'),
        expected: z.string().trim().min(4, '预期至少 4 个字符'),
      }),
    )
    .min(1)
    .max(30),
  applicabilityMd: z.string().max(10000).optional(),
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
    steps: testCase?.steps.length ? testCase.steps : [{ action: '', expected: '' }],
    applicabilityMd: testCase?.applicabilityMd ?? '',
  };
}

export function TestCaseEditorDialog({
  tenantId,
  projectId,
  requirementId: initialRequirementId,
  testCase,
  open,
  onOpenChange,
  additionalDirty = false,
}: {
  tenantId: string;
  projectId: string;
  requirementId?: string;
  testCase?: TestCase;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  additionalDirty?: boolean;
}) {
  const session = useSession();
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
  const requirements = useQuery(requirementOptionsQuery(tenantId, projectId, open && !testCase));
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
          applicabilityMd: values.applicabilityMd || null,
        };
        return updateTestCase(
          tenantId,
          projectId,
          testCase.id,
          body,
          keyRef.current ?? (keyRef.current = crypto.randomUUID()),
        );
      }
      const activeRequirementId = selectedRequirementId || initialRequirementId;
      if (!activeRequirementId) throw new Error('请选择关联需求。');
      const body: TestCaseCreateBody = {
        businessModuleId: values.businessModuleId,
        assigneeId: values.assigneeId,
        title: values.title,
        priority: values.priority,
        method: values.method,
        preconditionMd: values.preconditionMd || null,
        steps: values.steps,
        applicabilityMd: values.applicabilityMd || null,
      };
      return createTestCase(
        tenantId,
        projectId,
        activeRequirementId,
        body,
        keyRef.current ?? (keyRef.current = crypto.randomUUID()),
      );
    },
    onSuccess: async () => {
      keyRef.current = null;
      form.reset(defaultValues(testCase));
      setModuleOption(null);
      setAssigneeOption(null);
      await queryClient.invalidateQueries({ queryKey: testingScope(tenantId, projectId) });
      onOpenChange(false);
    },
  });
  function changeOpen(next: boolean) {
    if (mutation.isPending) return;
    if (!next) {
      if (form.formState.isDirty && !window.confirm('放弃尚未保存的测试用例修改？')) return;
      form.reset(defaultValues(testCase));
      keyRef.current = null;
      setModuleOption(null);
      setAssigneeOption(null);
    }
    onOpenChange(next);
  }
  async function submit(values: FormValues): Promise<void> {
    form.clearErrors('root');
    try {
      await mutation.mutateAsync(values);
    } catch (error) {
      if (error instanceof ApiError && error.code !== clientErrorCodes.NETWORK_ERROR)
        keyRef.current = null;
      form.setError('root', {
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
      <Dialog open={open} onOpenChange={changeOpen}>
        <DialogContent
          scrollable={false}
          className="flex h-[85vh] max-h-[85vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(960px,90vw)]"
        >
          <DialogHeader className="shrink-0 gap-1 border-b p-4 pr-14">
            <DialogTitle className="sr-only">
              {testCase ? '编辑测试用例' : '新建测试用例'}
            </DialogTitle>
            <Input
              id="test-case-title"
              aria-label="用例名称"
              placeholder="用例名称"
              maxLength={200}
              autoComplete="off"
              disabled={mutation.isPending}
              className="h-8 border-transparent bg-transparent px-1 text-lg font-semibold shadow-none hover:bg-secondary/60 focus-visible:border-input"
              {...form.register('title')}
            />
            <FieldError errors={[form.formState.errors.title]} />
            <DialogDescription className="sr-only">
              保存前请确保每一步都有可判定的预期结果。旧执行结果不会因编辑而复活。
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
            onSubmit={(event) => {
              void form.handleSubmit(submit)(event);
            }}
            noValidate
          >
            <ScrollArea
              className="min-h-0 flex-1"
              scrollbarVisibility="scroll"
              contentClassName="p-4"
            >
              <FieldGroup>
                {!testCase && (
                  <Field data-invalid={Boolean(form.formState.errors.requirementId)}>
                    <FieldLabel>关联需求</FieldLabel>
                    <Select
                      value={selectedRequirementId}
                      onValueChange={(value) => {
                        if (!value) return;
                        form.setValue('requirementId', value, {
                          shouldValidate: true,
                          shouldDirty: true,
                        });
                        form.setValue('businessModuleId', '', { shouldDirty: true });
                        setModuleOption(null);
                      }}
                      disabled={mutation.isPending || requirements.isPending}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="选择需求" />
                      </SelectTrigger>
                      <SelectContent>
                        {(requirements.data?.items ?? [])
                          .filter((item) => item.status !== 'cancelled')
                          .map((item) => (
                            <SelectItem key={item.id} value={item.id}>
                              {item.code} · {item.title}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                    <FieldError errors={[form.formState.errors.requirementId]} />
                  </Field>
                )}
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field>
                    <FieldLabel>业务模块</FieldLabel>
                    <TestCaseModuleSelect
                      tenantId={tenantId}
                      projectId={projectId}
                      requirementId={selectedRequirementId}
                      disabled={mutation.isPending}
                      value={
                        businessModuleId
                          ? moduleOption?.value === businessModuleId
                            ? moduleOption
                            : {
                                value: businessModuleId,
                                label: testCase?.businessModule?.name ?? '所选业务模块',
                              }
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
                    <p className="text-xs text-muted-foreground">
                      选项来自关联需求；缺少模块时请先在需求详情中维护。
                    </p>
                  </Field>
                  <Field>
                    <FieldLabel>责任人</FieldLabel>
                    <TestCaseAssigneeSelect
                      tenantId={tenantId}
                      projectId={projectId}
                      disabled={mutation.isPending}
                      value={
                        assigneeId
                          ? assigneeOption?.value === assigneeId
                            ? assigneeOption
                            : {
                                value: assigneeId,
                                label:
                                  testCase?.assignee?.displayName ??
                                  session.user?.displayName ??
                                  '所选责任人',
                              }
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
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field>
                    <FieldLabel>优先级</FieldLabel>
                    <Select
                      value={priority}
                      onValueChange={(value) => {
                        if (value) form.setValue('priority', value);
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {priorityValues.map((value) => (
                          <SelectItem key={value} value={value}>
                            {value}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field>
                    <FieldLabel>测试方式</FieldLabel>
                    <Select
                      value={method}
                      onValueChange={(value) => {
                        if (value) form.setValue('method', value);
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {[
                          ['manual', '人工'],
                          ['api', '接口'],
                          ['browser', '浏览器'],
                          ['script', '脚本'],
                        ].map(([value, label]) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
                <Field>
                  <FieldLabel>前置条件</FieldLabel>
                  <Controller
                    control={form.control}
                    name="preconditionMd"
                    render={({ field }) => (
                      <Textarea
                        value={field.value ?? ''}
                        onChange={field.onChange}
                        aria-label="前置条件"
                        placeholder="可选，简要补充执行前需要满足的条件"
                        rows={3}
                        disabled={mutation.isPending}
                      />
                    )}
                  />
                </Field>
                <Field className="border-t pt-4">
                  <FieldLabel>操作步骤与预期</FieldLabel>
                  <div className="flex flex-col gap-3">
                    {steps.fields.map((field, index) => (
                      <div className="grid gap-2 border-b py-3 last:border-b-0" key={field.id}>
                        <Controller
                          control={form.control}
                          name={`steps.${index}.action`}
                          render={({ field }) => (
                            <MarkdownEditor
                              value={field.value ?? ''}
                              onChange={field.onChange}
                              ariaLabel={`步骤 ${index + 1} 操作`}
                              height={160}
                              disabled={mutation.isPending}
                            />
                          )}
                        />
                        <Controller
                          control={form.control}
                          name={`steps.${index}.expected`}
                          render={({ field }) => (
                            <MarkdownEditor
                              value={field.value ?? ''}
                              onChange={field.onChange}
                              ariaLabel={`步骤 ${index + 1} 预期`}
                              height={160}
                              disabled={mutation.isPending}
                            />
                          )}
                        />
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`删除步骤 ${index + 1}`}
                          disabled={steps.fields.length <= 1}
                          onClick={() => steps.remove(index)}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    ))}
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="w-fit"
                    onClick={() => steps.append({ action: '', expected: '' })}
                  >
                    <Plus data-icon="inline-start" />
                    添加步骤
                  </Button>
                  <FieldError
                    errors={steps.fields
                      .map((_, index) => form.formState.errors.steps?.[index]?.expected)
                      .filter(Boolean)}
                  />
                </Field>
                <Field className="border-t pt-4">
                  <FieldLabel>适用说明</FieldLabel>
                  <Controller
                    control={form.control}
                    name="applicabilityMd"
                    render={({ field }) => (
                      <MarkdownEditor
                        value={field.value ?? ''}
                        onChange={field.onChange}
                        ariaLabel="适用说明"
                        height={160}
                        disabled={mutation.isPending}
                      />
                    )}
                  />
                </Field>
                {form.formState.errors.root?.message && (
                  <p role="alert" className="text-sm text-destructive">
                    {form.formState.errors.root.message}
                  </p>
                )}
              </FieldGroup>
            </ScrollArea>
            <DialogFooter className="mx-0 mb-0 shrink-0 border-t p-4">
              <Button
                type="button"
                variant="secondary"
                disabled={mutation.isPending}
                onClick={() => changeOpen(false)}
              >
                取消
              </Button>
              <Button type="submit" disabled={mutation.isPending}>
                {mutation.isPending && <Spinner />}保存用例
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
