import { ScrollArea } from '@/components/ui/scroll-area';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { useEffect, useRef } from 'react';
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
import { clientErrorCodes } from '@/lib/api/error-codes';
import { requirementOptionsQuery } from '@/features/requirements';
import {
  createTestCase,
  updateTestCase,
  type TestCaseCreateBody,
  type TestCasePatchBody,
} from './api';
import { testBasisQuery, testingScope } from './queries';
import type { TestCase } from './schemas';

const formSchema = z.object({
  requirementId: z.string().uuid('请选择关联需求'),
  title: z.string().trim().min(1, '请输入标题').max(200, '标题不能超过 200 个字符'),
  objectiveMd: z.string().max(10000).optional(),
  priority: z.enum(['P0', 'P1', 'P2', 'P3']),
  method: z.enum(['api', 'browser', 'script', 'manual']),
  preconditionMd: z.string().max(10000).optional(),
  testDataMd: z.string().max(10000).optional(),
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
  sourceRefs: z.string().optional(),
  applicabilityMd: z.string().max(10000).optional(),
});
type FormValues = z.infer<typeof formSchema>;

function defaultValues(testCase?: TestCase): FormValues {
  return {
    requirementId: testCase?.requirementId ?? '',
    title: testCase?.title ?? '',
    objectiveMd: testCase?.objectiveMd ?? '',
    priority: testCase?.priority ?? 'P2',
    method: testCase?.method ?? 'manual',
    preconditionMd: testCase?.preconditionMd ?? '',
    testDataMd: testCase?.testDataMd ?? '',
    steps: testCase?.steps.length ? testCase.steps : [{ action: '', expected: '' }],
    sourceRefs: testCase?.sourceRefs.map((ref) => ref.id).join(', ') ?? '',
    applicabilityMd: testCase?.applicabilityMd ?? '',
  };
}

function sourceRefs(value: string): TestCaseCreateBody['sourceRefs'] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map((id) => ({ kind: 'basis_point' as const, id }));
}

export function TestCaseEditorDialog({
  tenantId,
  projectId,
  requirementId: initialRequirementId,
  basisId,
  testCase,
  open,
  onOpenChange,
  additionalDirty = false,
}: {
  tenantId: string;
  projectId: string;
  requirementId?: string;
  basisId: string | null;
  testCase?: TestCase;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  additionalDirty?: boolean;
}) {
  const queryClient = useQueryClient();
  const keyRef = useRef<string | null>(null);
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      ...defaultValues(testCase),
      requirementId: testCase?.requirementId ?? initialRequirementId ?? '',
    },
  });
  const selectedRequirementId = useWatch({ control: form.control, name: 'requirementId' });
  const requirements = useQuery(requirementOptionsQuery(tenantId, projectId, open && !testCase));
  const selectedBasisQuery = useQuery({
    ...testBasisQuery(tenantId, projectId, selectedRequirementId),
    enabled: open && Boolean(selectedRequirementId),
  });
  const steps = useFieldArray({ control: form.control, name: 'steps' });
  const priority = useWatch({ control: form.control, name: 'priority' });
  const method = useWatch({ control: form.control, name: 'method' });
  useEffect(() => {
    if (open && !form.formState.isDirty)
      form.reset({
        ...defaultValues(testCase),
        requirementId: testCase?.requirementId ?? initialRequirementId ?? '',
      });
  }, [form, open, testCase, initialRequirementId]);
  const mutation = useMutation({
    mutationFn: (values: FormValues) => {
      if (testCase) {
        const body: TestCasePatchBody = {
          version: testCase.version,
          testingRevision: testCase.testingRevision,
          title: values.title,
          objectiveMd: values.objectiveMd || null,
          priority: values.priority,
          method: values.method,
          preconditionMd: values.preconditionMd || null,
          testDataMd: values.testDataMd || null,
          steps: values.steps,
          sourceRefs: sourceRefs(values.sourceRefs ?? ''),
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
      const activeBasisId = testCase ? basisId : (selectedBasisQuery.data?.id ?? null);
      if (!activeRequirementId) throw new Error('请选择关联需求。');
      if (!activeBasisId) throw new Error('关联需求还没有确认测试依据（含 PRD 快照）。');
      const body: TestCaseCreateBody = {
        title: values.title,
        objectiveMd: values.objectiveMd || null,
        priority: values.priority,
        method: values.method,
        preconditionMd: values.preconditionMd || null,
        testDataMd: values.testDataMd || null,
        steps: values.steps,
        sourceRefs: sourceRefs(values.sourceRefs ?? ''),
        applicabilityMd: values.applicabilityMd || null,
        reviewedBasisId: activeBasisId,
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
      await queryClient.invalidateQueries({ queryKey: testingScope(tenantId, projectId) });
      onOpenChange(false);
    },
  });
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
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (mutation.isPending) return;
          if (!next && form.formState.isDirty && !window.confirm('放弃尚未保存的测试用例修改？'))
            return;
          onOpenChange(next);
        }}
      >
        <DialogContent className="flex h-[85dvh] max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
          <DialogHeader className="shrink-0 border-b p-4 pr-14">
            <DialogTitle>{testCase ? '编辑测试用例' : '新建测试用例'}</DialogTitle>
            <DialogDescription>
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
                    <FieldLabel>关联需求 / PRD</FieldLabel>
                    <Select
                      value={selectedRequirementId}
                      onValueChange={(value) =>
                        value && form.setValue('requirementId', value, { shouldValidate: true })
                      }
                      disabled={mutation.isPending || requirements.isPending}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="选择需求，使用该需求已确认的 PRD 依据" />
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
                    {selectedRequirementId && !selectedBasisQuery.data?.id && (
                      <p className="text-sm text-muted-foreground">
                        该需求尚未确认测试依据，请先在需求测试页确认 PRD 依据。
                      </p>
                    )}
                    {selectedBasisQuery.data?.id && (
                      <p className="text-sm text-muted-foreground">
                        已关联{' '}
                        {
                          selectedBasisQuery.data.sourceRevisions.sources.filter(
                            (source) => source.kind === 'document',
                          ).length
                        }{' '}
                        份 PRD 依据。
                      </p>
                    )}
                  </Field>
                )}
                <Field data-invalid={Boolean(form.formState.errors.title)}>
                  <FieldLabel htmlFor="test-case-title">标题</FieldLabel>
                  <Input
                    id="test-case-title"
                    disabled={mutation.isPending}
                    {...form.register('title')}
                  />
                  <FieldError errors={[form.formState.errors.title]} />
                </Field>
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
                        {['P0', 'P1', 'P2', 'P3'].map((value) => (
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
                  <FieldLabel>测试目的</FieldLabel>
                  <Controller
                    control={form.control}
                    name="objectiveMd"
                    render={({ field }) => (
                      <MarkdownEditor
                        value={field.value ?? ''}
                        onChange={field.onChange}
                        ariaLabel="测试目的"
                        height={160}
                        disabled={mutation.isPending}
                      />
                    )}
                  />
                </Field>
                <Field>
                  <FieldLabel>前置条件</FieldLabel>
                  <Controller
                    control={form.control}
                    name="preconditionMd"
                    render={({ field }) => (
                      <MarkdownEditor
                        value={field.value ?? ''}
                        onChange={field.onChange}
                        ariaLabel="前置条件"
                        height={160}
                        disabled={mutation.isPending}
                      />
                    )}
                  />
                </Field>
                <Field>
                  <FieldLabel>测试数据</FieldLabel>
                  <Controller
                    control={form.control}
                    name="testDataMd"
                    render={({ field }) => (
                      <MarkdownEditor
                        value={field.value ?? ''}
                        onChange={field.onChange}
                        ariaLabel="测试数据"
                        height={160}
                        disabled={mutation.isPending}
                      />
                    )}
                  />
                </Field>
                <Field>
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
                <Field>
                  <FieldLabel htmlFor="test-case-sources">依据点 ID（逗号分隔，可选）</FieldLabel>
                  <Input
                    id="test-case-sources"
                    placeholder="例如 P-001, P-002"
                    {...form.register('sourceRefs')}
                  />
                </Field>
                <Field>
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
                onClick={() => onOpenChange(false)}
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
