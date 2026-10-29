import { useState } from 'react';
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
}: {
  tenantId: string;
  feature: AiFeature;
  providers: AiProvider[];
}) {
  const queryClient = useQueryClient();
  const config = useQuery(aiFeatureQuery(tenantId, feature));
  const template = useQuery(aiTemplateQuery(tenantId, feature));
  /** Edits stay local until saved; the effective template is the fallback value. */
  const [promptEdit, setPromptEdit] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: (values: {
      enabled: boolean;
      providerId: string | null;
      model: string | null;
      temperature: number | null;
      maxOutputTokens: number;
      promptTemplate: string | null;
    }) => updateAiFeature(tenantId, config.data!, values),
    onSuccess: async () => {
      setSaved(true);
      setMessage(null);
      setPending(false);
      await invalidateAi(queryClient, tenantId);
    },
    onError: (error: unknown) => {
      setPending(false);
      setSaved(false);
      setMessage(error instanceof ApiError ? error.message : '保存未完成，请稍后重试。');
    },
  });
  if (config.isPending || template.isPending)
    return <Skeleton className="h-64 w-full rounded-xl" />;
  if (config.isError || template.isError)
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
  return (
    <Card>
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
                  promptTemplate: prompt || null,
                })
              }
              disabled={save.isPending}
              aria-label={`启用${aiFeatureLabels[feature]}`}
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor={`${feature}-provider`}>提供商</FieldLabel>
              <Select
                value={value.providerId ?? 'none'}
                onValueChange={(next) =>
                  save.mutate({
                    enabled: value.enabled,
                    providerId: !next || next === 'none' ? null : String(next),
                    model: value.model,
                    temperature: value.temperature,
                    maxOutputTokens: value.maxOutputTokens,
                    promptTemplate: prompt || null,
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
                    promptTemplate: prompt || null,
                  });
                }}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${feature}-tokens`}>最大输出 token</FieldLabel>
              <Input
                id={`${feature}-tokens`}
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
                    promptTemplate: prompt || null,
                  });
                }}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${feature}-temperature`}>温度（可空）</FieldLabel>
              <Input
                id={`${feature}-temperature`}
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
                    promptTemplate: prompt || null,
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
              value={prompt}
              onChange={(event) => {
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
        <div className="flex gap-2">
          <Button
            type="button"
            disabled={!pending || save.isPending}
            onClick={() => {
              setSaved(false);
              setMessage(null);
              save.mutate({
                enabled: value.enabled,
                providerId: value.providerId,
                model: value.model,
                temperature: value.temperature,
                maxOutputTokens: value.maxOutputTokens,
                promptTemplate: prompt.trim() || null,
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
              setPending(true);
              setSaved(false);
              setPromptEdit(detail.builtInTemplate);
            }}
          >
            <RotateCcw data-icon="inline-start" />
            恢复默认
          </Button>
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
  return (
    <div className="flex flex-col gap-4">
      {aiFeatures.map((feature) => (
        <FeatureCard key={feature} tenantId={tenantId} feature={feature} providers={providers} />
      ))}
    </div>
  );
}
