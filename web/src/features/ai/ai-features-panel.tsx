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
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api/client';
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
  const [draftVersion, setDraftVersion] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: (values: {
      promptSave?: boolean;
      sourceVersion?: number;
      enabled: boolean;
      providerId: string | null;
      model: string | null;
      temperature: number | null;
      maxOutputTokens: number;
      promptTemplate: string | null;
    }) => {
      const current = config.data;
      if (!current) throw new Error('请等待能力配置加载后再保存。');
      const { promptSave, sourceVersion, ...fields } = values;
      return updateAiFeature(
        tenantId,
        { ...current, version: sourceVersion ?? current.version },
        { ...fields, promptTemplate: promptSave ? fields.promptTemplate : current.promptTemplate },
      );
    },
    onSuccess: async (_result, submitted) => {
      await invalidateAi(queryClient, tenantId);
      setMessage(null);
      if (submitted.promptSave) {
        setSaved(true);
        setPending(false);
        setPromptEdit(null);
        setDraftVersion(null);
      }
    },
    onError: (error: unknown) => {
      setSaved(false);
      setMessage(error instanceof ApiError ? error.message : '保存未完成，请稍后重试。');
    },
  });
  useEffect(() => {
    onDirtyChange(feature, pending || save.isPending);
  }, [feature, pending, save.isPending, onDirtyChange]);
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
              onChange={(event) =>
                save.mutate({
                  enabled: event.target.checked,
                  providerId: value.providerId,
                  model: value.model,
                  temperature: value.temperature,
                  maxOutputTokens: value.maxOutputTokens,
                  promptTemplate: value.promptTemplate,
                })
              }
              disabled={save.isPending || pending}
              aria-label={`启用${aiFeatureLabels[feature]}`}
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor={`${feature}-provider`}>提供商</FieldLabel>
              <Select
                value={value.providerId ?? 'none'}
                disabled={save.isPending || pending}
                onValueChange={(next) =>
                  save.mutate({
                    enabled: value.enabled,
                    providerId: !next || next === 'none' ? null : String(next),
                    model: value.model,
                    temperature: value.temperature,
                    maxOutputTokens: value.maxOutputTokens,
                    promptTemplate: value.promptTemplate,
                  })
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
                defaultValue={value.model ?? ''}
                onBlur={(event) => {
                  const next = event.target.value.trim();
                  if (next === (value.model ?? '')) return;
                  save.mutate({
                    enabled: value.enabled,
                    providerId: value.providerId,
                    model: next || null,
                    temperature: value.temperature,
                    maxOutputTokens: value.maxOutputTokens,
                    promptTemplate: value.promptTemplate,
                  });
                }}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${feature}-tokens`}>最大输出 token</FieldLabel>
              <Input
                id={`${feature}-tokens`}
                disabled={save.isPending || pending}
                type="number"
                min={1}
                defaultValue={value.maxOutputTokens}
                onBlur={(event) => {
                  const next = Number(event.target.value);
                  if (!Number.isFinite(next) || next === value.maxOutputTokens) return;
                  save.mutate({
                    enabled: value.enabled,
                    providerId: value.providerId,
                    model: value.model,
                    temperature: value.temperature,
                    maxOutputTokens: next,
                    promptTemplate: value.promptTemplate,
                  });
                }}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${feature}-temperature`}>温度（可空）</FieldLabel>
              <Input
                id={`${feature}-temperature`}
                disabled={save.isPending || pending}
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
                  save.mutate({
                    enabled: value.enabled,
                    providerId: value.providerId,
                    model: value.model,
                    temperature: next,
                    maxOutputTokens: value.maxOutputTokens,
                    promptTemplate: value.promptTemplate,
                  });
                }}
              />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor={`${feature}-prompt`}>业务提示词</FieldLabel>
            <Textarea
              id={`${feature}-prompt`}
              rows={8}
              disabled={save.isPending}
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
        {message && (
          <Alert variant="destructive">
            <AlertDescription>{message}</AlertDescription>
          </Alert>
        )}
        {saved && !message && (
          <Alert>
            <AlertTitle>已保存</AlertTitle>
            <AlertDescription>仅影响之后的调用，历史结果不重写。</AlertDescription>
          </Alert>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={!pending || save.isPending || Boolean(invalidPrompt)}
            onClick={() => {
              setSaved(false);
              setMessage(null);
              save.mutate({
                promptSave: true,
                sourceVersion: draftVersion ?? value.version,
                enabled: value.enabled,
                providerId: value.providerId,
                model: value.model,
                temperature: value.temperature,
                maxOutputTokens: value.maxOutputTokens,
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
            variant="outline"
            disabled={save.isPending}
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
                setMessage(null);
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
        description="提示词草稿尚未保存，离开将丢失本次编辑；虚拟预览不会保存草稿。"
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
