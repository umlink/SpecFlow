import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { ApiError } from '@/lib/api/client';
import { updateAiSettings } from './api';
import { aiFeatureLabels, aiFeatures } from './schemas';
import { aiSettingsQuery, invalidateAi } from './queries';
import type { AiSettings } from './schemas';

function Toggle({
  id,
  checked,
  onChange,
  label,
  description,
}: {
  id: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  description: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <div className="flex flex-col gap-0.5">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        <span className="text-xs text-muted-foreground">{description}</span>
      </div>
      <input
        id={id}
        type="checkbox"
        className="mt-1 size-4 shrink-0 accent-[var(--primary)]"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        aria-label={label}
      />
    </div>
  );
}
export function AiOverviewPanel({
  tenantId,
  availability,
}: {
  tenantId: string;
  availability: { feature: string; available: boolean; reason: string | null }[];
}) {
  const queryClient = useQueryClient();
  const query = useQuery(aiSettingsQuery(tenantId));
  const [draft, setDraft] = useState<AiSettings | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: (values: AiSettings) =>
      updateAiSettings(tenantId, values, {
        aiEnabled: values.aiEnabled,
        allowTimeAggregationExternal: values.allowTimeAggregationExternal,
        aiMonthlyQuota: values.aiMonthlyQuota,
      }),
    onSuccess: async (next) => {
      queryClient.setQueryData(aiSettingsQuery(tenantId).queryKey, next);
      setDraft(next);
      setSaved(true);
      setMessage(null);
      await invalidateAi(queryClient, tenantId);
    },
    onError: (error: unknown) => {
      setSaved(false);
      setMessage(error instanceof ApiError ? error.message : '保存未完成，请稍后重试。');
    },
  });
  if (query.isPending)
    return (
      <div role="status" aria-label="正在加载 AI 设置" className="flex flex-col gap-3">
        <Skeleton className="h-40 w-full rounded-xl" />
        <Skeleton className="h-32 w-full rounded-xl" />
      </div>
    );
  if (query.isError)
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <AlertTitle>AI 设置加载失败</AlertTitle>
        <AlertDescription>
          {query.error instanceof ApiError ? query.error.message : '请稍后重试。'}
        </AlertDescription>
      </Alert>
    );
  const current = draft ?? query.data;
  const dirty =
    current.aiEnabled !== query.data.aiEnabled ||
    current.allowTimeAggregationExternal !== query.data.allowTimeAggregationExternal ||
    current.aiMonthlyQuota !== query.data.aiMonthlyQuota;
  return (
    <div className="flex flex-col gap-4">
      <Card variant="section">
        <CardHeader>
          <CardTitle>总开关与外发范围</CardTitle>
          <CardDescription>
            关闭 AI 不影响手工操作、规则风险与历史报告；重新开启后新请求才可用。
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col divide-y">
          <Toggle
            id="ai-enabled"
            label="启用 AI 能力"
            description="关闭后需求拆解、周报生成与风险建议均不可用。"
            checked={current.aiEnabled}
            onChange={(value) => setDraft({ ...current, aiEnabled: value })}
          />
          <Toggle
            id="ai-time-external"
            label="允许工时聚合外发"
            description="开启后模型可读取项目区间与累计工时聚合（不含个人明细与备注）；关闭时工时类建议不可用。"
            checked={current.allowTimeAggregationExternal}
            onChange={(value) => setDraft({ ...current, allowTimeAggregationExternal: value })}
          />
          <FieldGroup className="py-3">
            <Field className="max-w-xs">
              <FieldLabel htmlFor="ai-quota">月度 token 上限</FieldLabel>
              <Input
                id="ai-quota"
                type="number"
                min={0}
                value={current.aiMonthlyQuota}
                onChange={(event) =>
                  setDraft({ ...current, aiMonthlyQuota: Number(event.target.value) })
                }
              />
              <p className="text-xs text-muted-foreground">
                0 表示禁止新调用；在途请求可能超额，不作为金额硬封顶。
              </p>
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>
      <Card variant="section">
        <CardHeader>
          <CardTitle>AI 能力可用状态</CardTitle>
          <CardDescription>由开关、能力配置、提供商状态与配额共同决定。</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {aiFeatures.map((feature) => {
            const entry = availability.find((item) => item.feature === feature);
            return (
              <div key={feature} className="flex items-center justify-between gap-3 text-sm">
                <span>{aiFeatureLabels[feature]}</span>
                <span className="flex items-center gap-2">
                  <Badge variant="secondary">{entry?.available ? '可用' : '不可用'}</Badge>
                  {!entry?.available && entry?.reason && (
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {entry.reason}
                    </span>
                  )}
                </span>
              </div>
            );
          })}
        </CardContent>
      </Card>
      {message && (
        <Alert variant="destructive">
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}
      {saved && !message && (
        <Alert>
          <AlertTitle>AI 设置已保存</AlertTitle>
          <AlertDescription>新的开关与配额对之后的请求生效。</AlertDescription>
        </Alert>
      )}
      <div className="flex gap-2">
        <Button
          type="button"
          disabled={!dirty || save.isPending}
          onClick={() => {
            setSaved(false);
            setMessage(null);
            save.mutate(current);
          }}
        >
          {save.isPending && <Spinner />}
          保存
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={!dirty || save.isPending}
          onClick={() => {
            setDraft(null);
            setMessage(null);
            setSaved(false);
          }}
        >
          放弃修改
        </Button>
      </div>
    </div>
  );
}
