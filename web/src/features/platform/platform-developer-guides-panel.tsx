import { FeedbackDialog } from '@/components/common/error-dialog';
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Field, FieldLabel, FieldError } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { ApiError } from '@/lib/api/client';
import {
  guideFormSchema,
  platformGuidesQuery,
  platformGuideQuery,
  platformGuidesKey,
  savePlatformGuide,
} from '@/features/developer-access/guides-api';
import type { GuideDetail, GuideForm } from '@/features/developer-access/guides-api';
import {
  guideContext,
  renderGuideTemplate,
  renderGuideDocument,
} from '@/features/developer-access/guide-template';

function GuideEditor({
  guide,
  onBack,
  onSaved,
}: {
  guide?: GuideDetail;
  onBack: () => void;
  onSaved: (guide: GuideDetail) => void;
}) {
  const cache = useQueryClient();
  const [message, setMessage] = useState<string | null>(null);
  const form = useForm<GuideForm>({
    resolver: zodResolver(guideFormSchema),
    defaultValues: guide ?? {
      type: '',
      name: '',
      markdown: '',
      enabled: true,
      sortOrder: 0,
    },
  });
  const documents = useWatch({ control: form.control, name: 'documents' });
  const markdown = useWatch({ control: form.control, name: 'markdown' });
  const save = useMutation({
    mutationFn: (values: GuideForm) => savePlatformGuide(guide?.id ?? null, values),
    onSuccess: (saved) => {
      cache.setQueryData(platformGuideQuery(saved.id).queryKey, saved);
      void cache.invalidateQueries({ queryKey: platformGuidesKey });
      form.reset(saved);
      setMessage(null);
      onSaved(saved);
    },
    onError: (error: unknown) =>
      setMessage(error instanceof ApiError ? error.message : '保存失败，请重试；输入已保留。'),
  });
  return (
    <Card variant="section">
      <CardHeader>
        <CardTitle>{guide ? '编辑接入教程' : '新增接入教程'}</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="flex min-w-0 flex-col gap-5"
          onSubmit={(event) => {
            void form.handleSubmit((values) => save.mutate(values))(event);
          }}
        >
          <UnsavedNavigation
            dirty={form.formState.isDirty || save.isPending}
            description="教程仍有未保存修改，离开将丢失本次输入。"
          />
          {message && <FeedbackDialog message={message} onClose={() => setMessage(null)} />}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="guide-type">类型标识</FieldLabel>
              <Input id="guide-type" placeholder="例如：trae" {...form.register('type')} />
              <FieldError>{form.formState.errors.type?.message}</FieldError>
            </Field>
            <Field>
              <FieldLabel htmlFor="guide-name">显示名称</FieldLabel>
              <Input
                id="guide-name"
                placeholder="例如 使用 SpecFlow Skill"
                {...form.register('name')}
              />
              <FieldError>{form.formState.errors.name?.message}</FieldError>
            </Field>
            <Field>
              <FieldLabel htmlFor="guide-order">排序（越小越靠前）</FieldLabel>
              <Input
                id="guide-order"
                placeholder="例如 10"
                type="number"
                {...form.register('sortOrder', { valueAsNumber: true })}
              />
              <FieldError>{form.formState.errors.sortOrder?.message}</FieldError>
            </Field>
            <Field orientation="horizontal">
              <Controller
                control={form.control}
                name="enabled"
                render={({ field }) => (
                  <Checkbox
                    id="guide-enabled"
                    checked={field.value}
                    onCheckedChange={field.onChange}
                    onBlur={field.onBlur}
                    inputRef={field.ref}
                  />
                )}
              />
              <FieldLabel htmlFor="guide-enabled">启用教程</FieldLabel>
            </Field>
          </div>
          <p className="text-sm text-muted-foreground">
            可用变量：{'{{platformUrl}}'}、{'{{skillDownloadUrl}}'}、{'{{tenantId}}'}、{'{{token}}'}
            。 MCP 与专用脚本接入已停用，旧变量仅显示停用说明；旧教程请改为完整文档包和通用 HTTP
            接入。
            {'{{token}}'}{' '}
            在接入教程中仅显示占位说明，实际令牌通过安全凭据输入配置，正文不要填写真实令牌。保存会更新当前内容，不保留版本历史。
          </p>
          <Field>
            <FieldLabel>Markdown 正文</FieldLabel>
            <MarkdownEditor
              document={documents?.markdown}
              ariaLabel="接入教程 Markdown 正文"
              value={markdown}
              onChange={(next, document) => {
                form.setValue('markdown', next, { shouldDirty: true, shouldValidate: true });
                form.setValue(
                  'documents',
                  { ...form.getValues('documents'), markdown: document },
                  { shouldDirty: true },
                );
              }}
              disabled={save.isPending}
              height={400}
            />
            <FieldError>{form.formState.errors.markdown?.message}</FieldError>
          </Field>
          <section className="min-w-0 rounded-lg border p-4" aria-label="接入教程展示预览">
            <h3 className="mb-3 text-sm font-semibold">展示预览</h3>
            <p className="mb-3 text-xs text-muted-foreground">
              使用当前网站地址与虚拟组织 ID 展开变量，不读取任何组织业务数据。
            </p>
            <MarkdownPreview
              document={renderGuideDocument(
                documents?.markdown,
                guideContext('00000000-0000-4000-8000-000000000001'),
              )}
              source={renderGuideTemplate(
                markdown,
                guideContext('00000000-0000-4000-8000-000000000001'),
              )}
            />
          </section>
          {guide && (
            <p className="text-xs text-muted-foreground">
              更新时间：{new Date(guide.updatedAt).toLocaleString()}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={save.isPending || !form.formState.isDirty}>
              {save.isPending ? '正在保存…' : '保存教程'}
            </Button>
            <Button type="button" variant="secondary" disabled={save.isPending} onClick={onBack}>
              {form.formState.isDirty ? '放弃编辑并返回' : '返回教程列表'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function EditGuide({
  id,
  onBack,
  onSaved,
}: {
  id: string | null;
  onBack: () => void;
  onSaved: (guide: GuideDetail) => void;
}) {
  const query = useQuery(platformGuideQuery(id));
  if (id && query.isPending) return <p role="status">正在加载教程…</p>;
  if (id && query.isError)
    return (
      <>
        {' '}
        <FeedbackDialog title="教程读取失败" message="请重新加载教程。" eventKey={query.error} />
        <Button variant="secondary" onClick={() => void query.refetch()}>
          重试
        </Button>
        <Button variant="ghost" onClick={onBack}>
          返回教程列表
        </Button>
      </>
    );
  return (
    <GuideEditor
      key={id ?? 'new'}
      guide={id ? query.data : undefined}
      onBack={onBack}
      onSaved={onSaved}
    />
  );
}

export function PlatformDeveloperGuidesPanel() {
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<{ id: string | null } | null>(null);
  const query = useQuery(platformGuidesQuery(page));
  if (editing)
    return (
      <EditGuide
        id={editing.id}
        onBack={() => setEditing(null)}
        onSaved={(guide) => setEditing({ id: guide.id })}
      />
    );
  return (
    <Card variant="section">
      <CardHeader className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>SpecFlow Skill 接入教程</CardTitle>
          <p className="mt-2 text-sm text-muted-foreground">
            统一维护公共教程，组织成员仅能读取已启用内容。
          </p>
        </div>
        <Button onClick={() => setEditing({ id: null })}>新增教程</Button>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-4">
        {query.isPending ? (
          <p role="status">正在加载教程列表…</p>
        ) : query.isError ? (
          <>
            {' '}
            <FeedbackDialog
              title="教程列表加载失败"
              message="请重新加载教程列表。"
              eventKey={query.error}
            />
            <Button variant="secondary" onClick={() => void query.refetch()}>
              重试
            </Button>
          </>
        ) : (
          <>
            {query.data.items.length === 0 && (
              <p className="text-sm text-muted-foreground">
                暂无接入教程，点击“新增教程”开始维护。
              </p>
            )}
            {query.data.items.map((guide) => (
              <div
                key={guide.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
              >
                <div className="min-w-0">
                  <p className="font-medium break-all">
                    {guide.name}{' '}
                    <Badge variant="secondary">{guide.enabled ? '启用' : '停用'}</Badge>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {guide.type} · 排序 {guide.sortOrder} · 更新于{' '}
                    {new Date(guide.updatedAt).toLocaleString()}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  aria-label={`编辑 ${guide.name}`}
                  onClick={() => setEditing({ id: guide.id })}
                >
                  编辑
                </Button>
              </div>
            ))}
            <div className="flex items-center justify-end gap-2">
              <span className="text-xs text-muted-foreground">共 {query.data.total} 项</span>
              <Button variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>
                上一页
              </Button>
              <Button
                variant="secondary"
                disabled={(page + 1) * 20 >= query.data.total}
                onClick={() => setPage(page + 1)}
              >
                下一页
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
