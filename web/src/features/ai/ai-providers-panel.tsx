import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Plug, Trash2 } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { ApiError } from '@/lib/api/client';
import { createAiProvider, deleteAiProvider, testAiConnection, updateAiProvider } from './api';
import { aiFeatureLabels, providerFormSchema } from './schemas';
import { aiProvidersQuery, invalidateAi } from './queries';
import type { AiProvider, ProviderForm } from './schemas';

const emptyForm: ProviderForm = {
  name: '',
  baseUrl: '',
  apiKey: '',
  timeoutSeconds: 60,
  enabled: true,
};
function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}
function CreateProviderDialog({
  tenantId,
  open,
  onOpenChange,
}: {
  tenantId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<ProviderForm>(emptyForm);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: (values: ProviderForm) => createAiProvider(tenantId, values),
    onSuccess: async () => {
      setForm(emptyForm);
      onOpenChange(false);
      await invalidateAi(queryClient, tenantId);
    },
    onError: (error: unknown) => setMessage(errorText(error, '创建未完成，请稍后重试。')),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>添加 AI 提供商</DialogTitle>
          <DialogDescription>
            Base URL 必须与应用允许的出网地址一致；API Key 只保存在服务端并加密存储。
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const parsed = providerFormSchema.safeParse(form);
            if (!parsed.success) {
              setFieldError(parsed.error.issues[0]?.message ?? '请检查填写内容');
              return;
            }
            setFieldError(null);
            setMessage(null);
            create.mutate(parsed.data);
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="provider-name">名称</FieldLabel>
              <Input
                id="provider-name"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
              />
            </Field>
            <Field data-invalid={Boolean(fieldError)}>
              <FieldLabel htmlFor="provider-base-url">Base URL</FieldLabel>
              <Input
                id="provider-base-url"
                placeholder="https://api.example.com/v1"
                value={form.baseUrl}
                onChange={(event) => setForm({ ...form, baseUrl: event.target.value })}
              />
              <FieldError>{fieldError}</FieldError>
            </Field>
            <Field>
              <FieldLabel htmlFor="provider-key">API Key</FieldLabel>
              <Input
                id="provider-key"
                type="password"
                autoComplete="off"
                value={form.apiKey}
                onChange={(event) => setForm({ ...form, apiKey: event.target.value })}
              />
              <p className="text-xs text-muted-foreground">
                创建时必须填写；之后留空表示保留原值。
              </p>
            </Field>
            <Field className="max-w-[12rem]">
              <FieldLabel htmlFor="provider-timeout">超时（秒）</FieldLabel>
              <Input
                id="provider-timeout"
                type="number"
                min={1}
                max={60}
                value={form.timeoutSeconds}
                onChange={(event) =>
                  setForm({ ...form, timeoutSeconds: Number(event.target.value) })
                }
              />
            </Field>
          </FieldGroup>
          {message && (
            <Alert variant="destructive">
              <AlertDescription>{message}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
              disabled={create.isPending}
            >
              取消
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending && <Spinner />}
              保存提供商
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
function TestConnectionDialog({
  tenantId,
  provider,
  open,
  onOpenChange,
}: {
  tenantId: string;
  provider: AiProvider;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [model, setModel] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const test = useMutation({
    mutationFn: () =>
      testAiConnection(tenantId, {
        providerId: provider.id,
        version: provider.version,
        model: model.trim(),
        timeoutSeconds: provider.timeoutSeconds,
      }),
    onSuccess: async (value) => {
      setResult(
        value.status === 'success'
          ? `连接成功${value.latencyMs === null ? '' : `，延迟 ${value.latencyMs} ms`}`
          : `连接失败${value.errorCode ? `（${value.errorCode}）` : ''}`,
      );
      await invalidateAi(queryClient, tenantId);
    },
    onError: (error: unknown) => setResult(errorText(error, '测试未完成，请稍后重试。')),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>测试连接</DialogTitle>
          <DialogDescription>
            使用该提供商当前配置的地址与密钥，指定一个模型发起一次最小请求；测试也计入用量。
          </DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="test-model">模型标识</FieldLabel>
          <Input
            id="test-model"
            value={model}
            placeholder="例如 gpt-4o-mini"
            onChange={(event) => setModel(event.target.value)}
          />
        </Field>
        {result && (
          <Alert variant={result.startsWith('连接成功') ? 'default' : 'destructive'}>
            <AlertDescription>{result}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            关闭
          </Button>
          <Button
            type="button"
            disabled={!model.trim() || test.isPending}
            onClick={() => test.mutate()}
          >
            {test.isPending && <Spinner />}
            开始测试
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
export function AiProvidersPanel({ tenantId }: { tenantId: string }) {
  const queryClient = useQueryClient();
  const query = useQuery(aiProvidersQuery(tenantId));
  const [createOpen, setCreateOpen] = useState(false);
  const [testing, setTesting] = useState<AiProvider | null>(null);
  const [removing, setRemoving] = useState<AiProvider | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const toggle = useMutation({
    mutationFn: (provider: AiProvider) =>
      updateAiProvider(tenantId, provider, { enabled: !provider.enabled }),
    onSuccess: async () => {
      setMessage(null);
      await invalidateAi(queryClient, tenantId);
    },
    onError: (error: unknown) => setMessage(errorText(error, '操作未完成，请稍后重试。')),
  });
  const remove = useMutation({
    mutationFn: (provider: AiProvider) => deleteAiProvider(tenantId, provider.id, provider.version),
    onSuccess: async () => {
      setRemoving(null);
      await invalidateAi(queryClient, tenantId);
    },
    onError: (error: unknown) => {
      setRemoving(null);
      setMessage(errorText(error, '删除未完成，请先解除能力绑定。'));
    },
  });
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          提供商保存模型服务地址与密钥；停用前需要先解除能力绑定，删除不可用于仍被绑定的提供商。
        </p>
        <Button type="button" onClick={() => setCreateOpen(true)}>
          添加提供商
        </Button>
      </div>
      {message && (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}
      {query.isPending ? (
        <Skeleton className="h-32 w-full rounded-xl" />
      ) : query.isError ? (
        <Alert variant="destructive">
          <AlertTitle>提供商列表加载失败</AlertTitle>
          <AlertDescription>
            {query.error instanceof ApiError ? query.error.message : '请稍后重试。'}
          </AlertDescription>
        </Alert>
      ) : query.data.items.length === 0 ? (
        <Card variant="section">
          <CardHeader>
            <CardTitle>还没有提供商</CardTitle>
            <CardDescription>
              添加一个模型服务后，才能在「能力」页签里为各项能力选择模型。
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        query.data.items.map((provider) => (
          <Card key={provider.id}>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2">
                {provider.name}
                <Badge variant="secondary">{provider.enabled ? '已启用' : '已停用'}</Badge>
                {provider.hasApiKey ? (
                  <Badge variant="secondary">已配置密钥</Badge>
                ) : (
                  <Badge variant="secondary">缺少密钥</Badge>
                )}
                {provider.insecureConnection && <Badge variant="secondary">非加密连接</Badge>}
              </CardTitle>
              <CardDescription className="break-all">{provider.baseUrl}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>超时 {provider.timeoutSeconds} 秒</span>
              <span>·</span>
              <span>
                {provider.affectedFeatures.length
                  ? `被用于 ${provider.affectedFeatures
                      .map((feature) => aiFeatureLabels[feature])
                      .join('、')}`
                  : '未被任何能力使用'}
              </span>
              <div className="ml-auto flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setTesting(provider)}
                >
                  <Plug data-icon="inline-start" />
                  测试连接
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={toggle.isPending}
                  onClick={() => toggle.mutate(provider)}
                >
                  {provider.enabled ? '停用' : '启用'}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => setRemoving(provider)}
                >
                  <Trash2 data-icon="inline-start" />
                  删除
                </Button>
              </div>
            </CardContent>
          </Card>
        ))
      )}
      <CreateProviderDialog tenantId={tenantId} open={createOpen} onOpenChange={setCreateOpen} />
      {testing && (
        <TestConnectionDialog
          tenantId={tenantId}
          provider={testing}
          open
          onOpenChange={() => setTesting(null)}
        />
      )}
      <Dialog open={removing !== null} onOpenChange={() => setRemoving(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>删除该提供商？</DialogTitle>
            <DialogDescription>
              仍被能力绑定时服务端会拒绝删除，请先在「能力」页签改绑其他提供商。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setRemoving(null)}>
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => removing && remove.mutate(removing)}
            >
              {remove.isPending ? '正在删除…' : '确认删除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
