import { ConflictReview } from '@/components/business/conflict-review';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { featureSaveError } from './feature-save-error';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { AiTemplatePreview } from './ai-template-preview';
import { useCallback, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, RotateCcw } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { updateAiFeature } from './api';
import { aiFeatureLabels, aiFeatures } from './schemas';
import { aiFeatureQuery, aiTemplateQuery, invalidateAi } from './queries';
import type { AiFeature, AiProvider } from './schemas';

function FeatureCard({
  tenantId,
  feature,
  providers,
  onDirtyChange,
}: {
  tenantId: string;
  feature: AiFeature;
  providers: AiProvider[];
  onDirtyChange: (feature: AiFeature, dirty: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const config = useQuery(aiFeatureQuery(tenantId, feature));
  const template = useQuery(aiTemplateQuery(tenantId, feature));
  /** Edits stay local until saved; the effective template is the fallback value. */
  const [promptEdit, setPromptEdit] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [modelEdit, setModelEdit] = useState<{
    model: string;
    contextTokens: string;
    maxOutputTokens: string;
    version: number;
  } | null>(null);
  const [draftVersion, setDraftVersion] = useState<number | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: (
      values: { promptSave?: boolean; modelSave?: boolean; sourceVersion?: number } & Parameters<
        typeof updateAiFeature
      >[2],
    ) => {
      const current = config.data;
      if (!current) throw new Error('请等待能力配置加载后再保存。');
      const { sourceVersion, promptSave, modelSave, ...fields } = values;
      void promptSave;
      void modelSave;
      return updateAiFeature(
        tenantId,
        { ...current, version: sourceVersion ?? current.version },
        fields,
      );
    },
    onSuccess: async (_result, submitted) => {
      await invalidateAi(queryClient, tenantId);
      setFailure(null);
      setSaved(true);
      if (submitted.modelSave) setModelEdit(null);
      if (submitted.promptSave) {
        setPending(false);
        setPromptEdit(null);
        setDraftVersion(null);
      }
    },
    onError: (error: unknown) => {
      setSaved(false);
      setFailure(error);
    },
  });
  useEffect(() => {
    onDirtyChange(feature, pending || modelEdit !== null || save.isPending);
  }, [feature, pending, modelEdit, save.isPending, onDirtyChange]);
  useEffect(() => () => onDirtyChange(feature, false), [feature, onDirtyChange]);
  if (config.isPending || template.isPending)
    return <Skeleton className="h-64 w-full rounded-xl" />;
  if (!config.data || !template.data)
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <AlertTitle>{aiFeatureLabels[feature]}配置加载失败</AlertTitle>
        <AlertDescription>请稍后重试，或检查当前访问资格。</AlertDescription>
      </Alert>
    );
  const value = config.data;
  const detail = template.data;
  const prompt = promptEdit ?? detail.effectiveTemplate;
  const modelDraft = modelEdit ?? {
    model: value.model ?? '',
    contextTokens: value.contextTokens === null ? '' : String(value.contextTokens),
    maxOutputTokens: String(value.maxOutputTokens),
    version: value.version,
  };
  const contextTokens = Number(modelDraft.contextTokens);
  const maxOutputTokens = Number(modelDraft.maxOutputTokens);
  const invalidBudget =
    !Number.isInteger(contextTokens) || contextTokens < 1 || contextTokens > 10000000
      ? '上下文限制须为 1–10000000 的整数，请按当前模型填写。'
      : !Number.isInteger(maxOutputTokens) || maxOutputTokens < 1 || maxOutputTokens > 1000000
        ? '最大输出须为 1–1000000 的整数。'
        : maxOutputTokens >= contextTokens
          ? '最大输出须小于上下文限制，并为输入保留空间。'
          : null;
  const editModel = (fields: Partial<typeof modelDraft>) => {
    setModelEdit({ ...modelDraft, ...fields });
    setSaved(false);
  };
  const invalidPrompt = !prompt.trim()
    ? '提示词不能为空。'
    : prompt.length > 20000
      ? '提示词不能超过 20000 个字符。'
      : null;
  return (
    <Card role="region" aria-label={`${aiFeatureLabels[feature]}配置`}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {aiFeatureLabels[feature]}
          <Badge variant="secondary">{value.enabled ? '已启用' : '已停用'}</Badge>
          {detail.isCustom && <Badge variant="secondary">自定义提示词</Badge>}
        </CardTitle>
        <CardDescription>
          业务提示词可调整建议策略，但不能改变数据范围、固定输出协议或让 AI 自动执行动作。
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <FieldGroup>
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>启用该能力</span>
            <input
              type="checkbox"
              className="size-4 accent-[var(--primary)]"
              checked={value.enabled}
              onChange={(event) => save.mutate({ enabled: event.target.checked })}
              disabled={save.isPending || pending || modelEdit !== null}
              aria-label={`启用${aiFeatureLabels[feature]}`}
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor={`${feature}-provider`}>提供商</FieldLabel>
              <Select
                value={value.providerId ?? 'none'}
                disabled={save.isPending || pending || modelEdit !== null}
                onValueChange={(next) =>
                  save.mutate({ providerId: !next || next === 'none' ? null : String(next) })
                }
              >
                <SelectTrigger id={`${feature}-provider`} className="w-full">
                  <SelectValue>
                    {value.providerId
                      ? (providers.find((item) => item.id === value.providerId)?.name ??
                        '已绑定提供商')
                      : '未绑定'}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">未绑定</SelectItem>
                  {providers.map((provider) => (
                    <SelectItem key={provider.id} value={provider.id}>
                      {provider.name}
                      {provider.enabled ? '' : '（已停用）'}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${feature}-model`}>模型标识</FieldLabel>
              <Input
                id={`${feature}-model`}
                disabled={save.isPending || pending}
                value={modelDraft.model}
                maxLength={120}
                onChange={(event) => editModel({ model: event.target.value })}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${feature}-context`}>
                上下文限制（token，含输入与输出）
              </FieldLabel>
              <Input
                id={`${feature}-context`}
                disabled={save.isPending || pending}
                type="number"
                min={1}
                max={10000000}
                value={modelDraft.contextTokens}
                placeholder="按当前模型填写"
                onChange={(event) => editModel({ contextTokens: event.target.value })}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${feature}-tokens`}>最大输出 token</FieldLabel>
              <Input
                id={`${feature}-tokens`}
                disabled={save.isPending || pending}
                type="number"
                min={1}
                max={1000000}
                value={modelDraft.maxOutputTokens}
                onChange={(event) => editModel({ maxOutputTokens: event.target.value })}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${feature}-temperature`}>温度（可空）</FieldLabel>
              <Input
                id={`${feature}-temperature`}
                disabled={save.isPending || pending || modelEdit !== null}
                type="number"
                step="0.01"
                min={0}
                max={2}
                defaultValue={value.temperature ?? ''}
                onBlur={(event) => {
                  const raw = event.target.value.trim();
                  const next = raw === '' ? null : Number(raw);
                  if (next !== null && (!Number.isFinite(next) || next < 0 || next > 2)) return;
                  if (next === value.temperature) return;
                  save.mutate({ temperature: next });
                }}
              />
            </Field>
          </div>
          {value.contextTokens === null && !modelEdit && (
            <p className="text-xs text-muted-foreground">
              请补齐当前模型的上下文限制后再启用或调用。
            </p>
          )}
          {modelEdit && (
            <div className="flex flex-col gap-2">
              {invalidBudget && (
                <p role="status" className="text-xs text-destructive">
                  {invalidBudget}
                </p>
              )}
              <div className="flex gap-2">
                <Button
                  disabled={save.isPending || Boolean(invalidBudget)}
                  onClick={() =>
                    save.mutate({
                      modelSave: true,
                      sourceVersion: modelEdit.version,
                      model: modelEdit.model.trim() || null,
                      contextTokens,
                      maxOutputTokens,
                    })
                  }
                >
                  保存模型参数
                </Button>
                <Button
                  variant="secondary"
                  disabled={save.isPending}
                  onClick={() => {
                    setModelEdit(null);
                    setFailure(null);
                    void config.refetch();
                  }}
                >
                  放弃模型参数修改
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                模型、上下文和输出限制一并保存；更换模型时请核对两项限制。
              </p>
            </div>
          )}
          <Field>
            <FieldLabel htmlFor={`${feature}-prompt`}>业务提示词</FieldLabel>
            <Textarea
              id={`${feature}-prompt`}
              rows={8}
              disabled={save.isPending || modelEdit !== null}
              aria-invalid={Boolean(invalidPrompt)}
              value={prompt}
              onChange={(event) => {
                setDraftVersion((previous) => previous ?? value.version);
                setPending(true);
                setSaved(false);
                setPromptEdit(event.target.value);
              }}
            />
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>可用变量：</span>
              <span className="font-mono">{detail.variables.join('、') || '（无）'}</span>
            </div>
            <p className="text-xs text-muted-foreground">{detail.readOnlyConstraints}</p>
          </Field>
        </FieldGroup>
        {pending && (
          <p className="text-xs text-muted-foreground">
            提示词草稿待保存；虚拟预览不会保存。保存或放弃草稿后可继续调整模型参数。
          </p>
        )}
        {invalidPrompt && (
          <p role="status" className="text-xs text-destructive">
            {invalidPrompt}
          </p>
        )}
        {(config.isError || template.isError) && (
          <Alert variant="destructive">
            <AlertTitle>配置刷新失败</AlertTitle>
            <AlertDescription>当前输入已保留，请检查网络或访问资格后重试。</AlertDescription>
          </Alert>
        )}
        {!modelEdit &&
          failure instanceof ApiError &&
          failure.code === serverErrorCodes.VERSION_CONFLICT && (
            <ConflictReview
              draft={prompt}
              load={async () => {
                const [next, nextTemplate] = await Promise.all([
                  config.refetch(),
                  template.refetch(),
                ]);
                if (!next.data || next.isError || !nextTemplate.data || nextTemplate.isError)
                  throw new Error('Latest AI config unavailable');
                return {
                  version: next.data.version,
                  content: next.data.promptTemplate ?? nextTemplate.data.builtInTemplate,
                };
              }}
              onReviewed={(version) => {
                setDraftVersion(version);
                setFailure(null);
              }}
            />
          )}
        {failure !== null && (
          <Alert variant="destructive">
            <AlertDescription>{featureSaveError(failure)}</AlertDescription>
          </Alert>
        )}
        {saved && failure === null && (
          <Alert>
            <AlertTitle>已保存</AlertTitle>
            <AlertDescription>仅影响之后的调用，历史结果不重写。</AlertDescription>
          </Alert>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={!pending || modelEdit !== null || save.isPending || Boolean(invalidPrompt)}
            onClick={() => {
              setSaved(false);
              setFailure(null);
              save.mutate({
                promptSave: true,
                sourceVersion: draftVersion ?? value.version,
                promptTemplate:
                  prompt.trim() === detail.builtInTemplate.trim() ? null : prompt.trim(),
              });
            }}
          >
            {save.isPending && <Spinner />}
            保存提示词
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={save.isPending || modelEdit !== null}
            onClick={() => {
              setDraftVersion((previous) => previous ?? value.version);
              setPending(true);
              setSaved(false);
              setPromptEdit(detail.builtInTemplate);
            }}
          >
            <RotateCcw data-icon="inline-start" />
            恢复默认
          </Button>
          <AiTemplatePreview
            tenantId={tenantId}
            feature={feature}
            prompt={prompt}
            constraints={detail.readOnlyConstraints}
            disabled={save.isPending}
          />
          {pending && (
            <Button
              type="button"
              variant="ghost"
              disabled={save.isPending}
              onClick={() => {
                setPromptEdit(null);
                setDraftVersion(null);
                setPending(false);
                setFailure(null);
                setSaved(false);
              }}
            >
              放弃提示词草稿
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
export function AiFeaturesPanel({
  tenantId,
  providers,
}: {
  tenantId: string;
  providers: AiProvider[];
}) {
  const [dirty, setDirty] = useState<ReadonlySet<AiFeature>>(new Set());
  const onDirtyChange = useCallback((feature: AiFeature, changed: boolean) => {
    setDirty((previous) => {
      if (previous.has(feature) === changed) return previous;
      const next = new Set(previous);
      if (changed) next.add(feature);
      else next.delete(feature);
      return next;
    });
  }, []);
  return (
    <div className="flex flex-col gap-4">
      <UnsavedNavigation
        dirty={dirty.size > 0}
        description="AI 配置草稿尚未保存，离开将丢失本次编辑；虚拟预览不会保存草稿。"
      />
      {aiFeatures.map((feature) => (
        <FeatureCard
          key={`${tenantId}:${feature}`}
          tenantId={tenantId}
          feature={feature}
          providers={providers}
          onDirtyChange={onDirtyChange}
        />
      ))}
    </div>
  );
}
