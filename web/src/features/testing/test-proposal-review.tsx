import { isPriority } from '@/lib/work-item-definitions';
import { priorityValues } from '@/lib/work-item-definitions';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from '@/components/common/option-dropdown';
import { businessModulesQuery } from '@/features/requirements/business-modules-api';
import { testCaseQuery } from './queries';
import { caseDraftSchema } from './schemas';
import type { GenerationProposal, TestCase } from './schemas';

const editorSchema = caseDraftSchema;
type Draft = z.infer<typeof caseDraftSchema>;
type Values = z.infer<typeof editorSchema>;

function CasePreview({
  testCase,
}: {
  testCase: TestCase | Draft | NonNullable<GenerationProposal['beforeCase']>;
}) {
  const version = 'version' in testCase ? ` · v${testCase.version}` : '';
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p>
        {testCase.title} · {testCase.priority} · {testCase.method}
        {version}
      </p>
      {(['preconditionMd', 'applicabilityMd'] as const).map((key) => (
        <section key={key}>
          {
            {
              preconditionMd: '前置条件',
              applicabilityMd: '适用范围',
            }[key]
          }
          <MarkdownPreview source={testCase[key] || '未填写'} />
        </section>
      ))}
      <ol className="flex flex-col gap-3">
        {testCase.steps.map((step, index) => (
          <li key={step.stepId}>
            <p>步骤 {index + 1}</p>
            <MarkdownPreview source={step.action} />
            <p className="text-muted-foreground">预期</p>
            <MarkdownPreview source={step.expected} />
          </li>
        ))}
      </ol>
    </div>
  );
}

function DraftEditor({
  draft,
  onSave,
  onDirty,
  tenantId,
  projectId,
  requirementId,
}: {
  tenantId: string;
  projectId: string;
  requirementId: string;
  draft: Draft;
  onSave: (draft: Draft) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const form = useForm<Values>({
    resolver: zodResolver(editorSchema),
    defaultValues: {
      ...draft,
    },
  });
  const modules = useQuery(businessModulesQuery(tenantId, projectId, requirementId));
  const businessModuleId = useWatch({ control: form.control, name: 'businessModuleId' });
  const steps = useFieldArray({ control: form.control, name: 'steps' });
  const priority = useWatch({ control: form.control, name: 'priority' });
  const method = useWatch({ control: form.control, name: 'method' });
  const dirty = form.formState.isDirty;
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  return (
    <form
      onSubmit={(event) => {
        void form.handleSubmit((values) => {
          const parsed = caseDraftSchema.safeParse(values);
          if (!parsed.success) {
            form.setError('root', { message: '请检查用例字段、步骤和预期结果。' });
            return;
          }
          onSave(parsed.data);
          form.reset(values);
        })(event);
      }}
      className="flex flex-col gap-4"
    >
      <FieldGroup>
        <Field>
          <FieldLabel>业务模块</FieldLabel>
          <Select
            value={businessModuleId}
            disabled={modules.isPending || modules.isError}
            onValueChange={(value) => {
              if (value)
                form.setValue('businessModuleId', value, {
                  shouldDirty: true,
                  shouldValidate: true,
                });
            }}
          >
            <SelectTrigger aria-label="建议业务模块">
              <SelectValue placeholder="选择业务模块" />
            </SelectTrigger>
            <SelectContent>
              {modules.data?.items.map((module) => (
                <SelectItem key={module.id} value={module.id}>
                  {module.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldError>{form.formState.errors.businessModuleId?.message}</FieldError>
        </Field>
        <Field data-invalid={Boolean(form.formState.errors.title)}>
          <FieldLabel>用例名称</FieldLabel>
          <Input aria-label="用例名称" {...form.register('title')} />
          <FieldError>{form.formState.errors.title?.message}</FieldError>
        </Field>
        <Field>
          <FieldLabel>优先级</FieldLabel>
          <Select
            value={priority}
            onValueChange={(value) => {
              if (isPriority(value)) {
                form.setValue('priority', value, { shouldDirty: true });
              }
            }}
            items={priorityValues.map((value) => ({ value, label: value }))}
          >
            <SelectTrigger aria-label="建议优先级">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {priorityValues.map((value) => (
                  <SelectItem key={value} value={value}>
                    {value}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel>测试方式</FieldLabel>
          <Select
            value={method}
            onValueChange={(value) => {
              if (value) form.setValue('method', value, { shouldDirty: true });
            }}
            items={[
              { value: 'manual', label: '人工' },
              { value: 'api', label: '接口' },
              { value: 'browser', label: '浏览器' },
              { value: 'script', label: '脚本' },
            ]}
          >
            <SelectTrigger aria-label="建议测试方式">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="manual">人工</SelectItem>
                <SelectItem value="api">接口</SelectItem>
                <SelectItem value="browser">浏览器</SelectItem>
                <SelectItem value="script">脚本</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
        {(['preconditionMd', 'applicabilityMd'] as const).map((key) => (
          <Field key={key}>
            <FieldLabel>
              {
                {
                  preconditionMd: '前置条件',
                  applicabilityMd: '适用范围',
                }[key]
              }
            </FieldLabel>
            <Controller
              control={form.control}
              name={key}
              render={({ field }) => (
                <MarkdownEditor
                  value={field.value ?? ''}
                  onChange={field.onChange}
                  ariaLabel={`建议${key}`}
                  height={160}
                />
              )}
            />
          </Field>
        ))}
        {steps.fields.map((step, index) => (
          <FieldGroup key={step.id} className="rounded-lg border p-3">
            <Field>
              <FieldLabel>步骤 {index + 1}</FieldLabel>
              <Controller
                control={form.control}
                name={`steps.${index}.action`}
                render={({ field }) => (
                  <MarkdownEditor
                    value={field.value ?? ''}
                    onChange={field.onChange}
                    ariaLabel={`建议步骤 ${index + 1}`}
                    height={160}
                  />
                )}
              />
              <FieldError>{form.formState.errors.steps?.[index]?.action?.message}</FieldError>
            </Field>
            <Field>
              <FieldLabel>预期结果 {index + 1}</FieldLabel>
              <Controller
                control={form.control}
                name={`steps.${index}.expected`}
                render={({ field }) => (
                  <MarkdownEditor
                    value={field.value ?? ''}
                    onChange={field.onChange}
                    ariaLabel={`建议预期 ${index + 1}`}
                    height={160}
                  />
                )}
              />
              <FieldError>{form.formState.errors.steps?.[index]?.expected?.message}</FieldError>
            </Field>
            <Button
              type="button"
              variant="ghost"
              disabled={steps.fields.length === 1}
              onClick={() => steps.remove(index)}
            >
              移除此步骤
            </Button>
          </FieldGroup>
        ))}
        <Button
          type="button"
          variant="secondary"
          disabled={steps.fields.length >= 30}
          onClick={() => steps.append({ action: '', expected: '' })}
        >
          添加步骤
        </Button>
      </FieldGroup>
      <FieldError>{form.formState.errors.root?.message}</FieldError>
      <Button type="submit" size="sm">
        保留编辑草稿
      </Button>
      <p className="text-xs text-muted-foreground">
        此操作仅保留当前草稿，正式用例在确认选中建议后才更新。
      </p>
    </form>
  );
}

export function TestProposalReview({
  tenantId,
  projectId,
  requirementId,
  proposal,
  draft,
  onDraftChange,
  onDirtyChange,
}: {
  tenantId: string;
  projectId: string;
  requirementId: string;
  proposal: GenerationProposal;
  draft: Draft | null;
  onDraftChange: (draft: Draft) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [opened, setOpened] = useState(false);
  const old = useQuery({
    ...testCaseQuery(tenantId, projectId, proposal.targetCaseId ?? ''),
    enabled: expanded && Boolean(proposal.targetCaseId) && !proposal.beforeCase,
  });
  return (
    <div className="mt-3 flex flex-col gap-3">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        aria-expanded={expanded}
        onClick={() => {
          setOpened(true);
          setExpanded((value) => !value);
        }}
      >
        {expanded ? '收起用例内容' : '查看完整内容与修改对照'}
      </Button>
      {opened && (
        <div className={expanded ? 'grid min-w-0 gap-6 lg:grid-cols-2' : 'hidden'}>
          <section className="min-w-0 rounded-lg border p-4">
            <h4 className="mb-3 font-medium">当前正式用例</h4>
            {!proposal.targetCaseId ? (
              <p className="text-sm text-muted-foreground">新增用例，无旧内容。</p>
            ) : proposal.beforeCase ? (
              <CasePreview testCase={proposal.beforeCase} />
            ) : old.isPending ? (
              <p>正在读取正式用例…</p>
            ) : old.data ? (
              <>
                <CasePreview testCase={old.data} />
              </>
            ) : (
              <p role="alert">正式用例读取失败，请重试。</p>
            )}
          </section>
          <section className="min-w-0 rounded-lg border p-4">
            <h4 className="mb-3 font-medium">建议用例草稿</h4>
            {draft ? (
              <DraftEditor
                tenantId={tenantId}
                projectId={projectId}
                requirementId={requirementId}
                draft={draft}
                onSave={onDraftChange}
                onDirty={onDirtyChange}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                本建议只变更生命周期；请核对左侧原用例和建议理由。
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
