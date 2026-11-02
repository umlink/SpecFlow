import { useState } from 'react';
import { useParams } from 'react-router';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Copy, KeyRound } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Field, FieldGroup, FieldLabel, FieldError } from '@/components/ui/field';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Spinner } from '@/components/ui/spinner';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, retryReadFailure } from '@/lib/api/client';
import { useSession } from '@/lib/auth/session';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { DeveloperClientSetup } from './developer-client-setup';
import {
  createDeveloperToken,
  listDeveloperTokens,
  revokeDeveloperToken,
  developerTokensKey,
  tokenNameSchema,
} from './api';

export function DeveloperAccessPage() {
  const { tenantId = '' } = useParams();
  const session = useSession();
  const tenant = session.tenants.find((item) => item.id === tenantId);
  return (
    <DeveloperAccessContent
      key={tenantId}
      tenantId={tenantId}
      tenantName={tenant?.name ?? '当前组织'}
    />
  );
}

function DeveloperAccessContent({
  tenantId,
  tenantName,
}: {
  tenantId: string;
  tenantName: string;
}) {
  const cache = useQueryClient();
  const [offset, setOffset] = useState(0),
    [secret, setSecret] = useState<string | null>(null),
    [message, setMessage] = useState<string | null>(null);
  const form = useForm<z.infer<typeof tokenNameSchema>>({
    resolver: zodResolver(tokenNameSchema),
    defaultValues: { name: '', allowTestExecution: false },
  });
  const query = useQuery({
    queryKey: [...developerTokensKey(tenantId), offset],
    queryFn: ({ signal }) => listDeveloperTokens(tenantId, offset, signal),
    retry: retryReadFailure,
  });
  const failure = (error: unknown) =>
    setMessage(error instanceof ApiError ? error.message : '操作未完成，请稍后重试。');
  const create = useMutation({
    mutationFn: async (name: string) => {
      // Keep the one-time secret out of query and mutation caches.
      const result = await createDeveloperToken(
        tenantId,
        name,
        form.getValues('allowTestExecution'),
      );
      setSecret(result.token);
    },
    onSuccess: () => {
      form.reset();
      setMessage(null);
      void cache.invalidateQueries({ queryKey: developerTokensKey(tenantId) });
    },
    onError: failure,
  });
  const revoke = useMutation({
    mutationFn: (id: string) => revokeDeveloperToken(tenantId, id),
    onSuccess: () => {
      setMessage(null);
      setSecret(null);
      void cache.invalidateQueries({ queryKey: developerTokensKey(tenantId) });
    },
    onError: failure,
  });
  const busy = create.isPending || revoke.isPending;
  const binding = JSON.stringify(
    {
      serverUrl: window.location.origin + '/api/mcp',
      tenantId,
      projectId: '替换为当前仓库的项目ID',
      tokenEnv: 'AIFLOW_TOKEN',
    },
    null,
    2,
  );
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setMessage('已复制。');
    } catch {
      setMessage('复制失败，请手动复制。');
    }
  }
  return (
    <div className="flex min-w-0 w-full max-w-4xl flex-col gap-6">
      <UnsavedNavigation
        dirty={busy}
        description="令牌请求仍在处理中，离开后新令牌的明文可能无法查看。请等待操作完成。"
      />
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">编码助手接入</h1>
        <p className="text-sm text-muted-foreground">
          {tenantName} · 个人组织令牌。可读取项目上下文、更新本人任务；完成任务须先明确确认。
        </p>
      </header>
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      <Card>
        <CardHeader>
          <CardTitle>个人组织令牌</CardTitle>
        </CardHeader>
        <CardContent className="flex min-w-0 flex-col gap-6">
          <Alert>
            <KeyRound />
            <AlertTitle>一个组织令牌，多个有权项目</AlertTitle>
            <AlertDescription>
              令牌30天后到期；仓库配置指定当前项目，每次调用仍验证你的项目成员资格。项目资料会交给你使用的编码助手处理。
            </AlertDescription>
          </Alert>
          {query.isPending ? (
            <Skeleton className="h-24" />
          ) : query.isError ? (
            <Alert variant="destructive">
              <AlertTitle>令牌列表加载失败</AlertTitle>
              <AlertDescription>
                <Button
                  variant="outline"
                  onClick={() => {
                    void query.refetch();
                  }}
                >
                  重试
                </Button>
              </AlertDescription>
            </Alert>
          ) : (
            <>
              {!query.data.enabled && (
                <Alert>
                  <AlertTitle>组织尚未开启接入</AlertTitle>
                  <AlertDescription>
                    请组织 Owner 或 Admin 在系统设置开启“允许编码助手接入”；已有令牌仍可撤销。
                  </AlertDescription>
                </Alert>
              )}
              <form
                onSubmit={(event) => {
                  void form.handleSubmit((v) => create.mutate(v.name))(event);
                }}
              >
                <FieldGroup>
                  <Field data-invalid={Boolean(form.formState.errors.name)}>
                    <FieldLabel htmlFor="developer-token-name">令牌名称</FieldLabel>
                    <Input
                      id="developer-token-name"
                      placeholder="例如：我的开发电脑"
                      aria-invalid={Boolean(form.formState.errors.name)}
                      {...form.register('name')}
                    />
                    <FieldError>{form.formState.errors.name?.message}</FieldError>
                  </Field>
                  <Field orientation="horizontal">
                    <Checkbox id="allow-test-execution" {...form.register('allowTestExecution')} />
                    <FieldLabel htmlFor="allow-test-execution">允许 AI 测试批次回写</FieldLabel>
                  </Field>
                  <Button type="submit" disabled={busy || !query.data.enabled}>
                    {create.isPending ? <Spinner /> : <KeyRound data-icon="inline-start" />}
                    创建组织令牌
                  </Button>
                </FieldGroup>
              </form>
              {secret && (
                <FieldGroup>
                  <Alert>
                    <AlertTitle>请立即保存，离开或刷新页面后无法再次查看</AlertTitle>
                    <AlertDescription>
                      保存在个人环境变量 AIFLOW_TOKEN 中，不要写入仓库、聊天或日志。
                    </AlertDescription>
                  </Alert>
                  <Field>
                    <FieldLabel htmlFor="developer-token-secret">新令牌（仅此一次）</FieldLabel>
                    <Textarea id="developer-token-secret" readOnly value={secret} />
                  </Field>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      onClick={() => {
                        void copy(secret);
                      }}
                    >
                      <Copy data-icon="inline-start" />
                      复制令牌
                    </Button>
                    <Button variant="ghost" onClick={() => setSecret(null)}>
                      隐藏令牌
                    </Button>
                  </div>
                </FieldGroup>
              )}
              <div className="flex flex-col gap-3">
                <h3 className="font-medium">我的令牌 · {query.data.total}</h3>
                {query.data.items.length === 0 ? (
                  <p className="text-sm text-muted-foreground">暂无令牌。</p>
                ) : (
                  query.data.items.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
                    >
                      <div className="flex min-w-0 flex-col gap-1">
                        <span className="break-all font-medium">{item.name}</span>
                        <span className="text-xs text-muted-foreground">
                          {item.prefix}… · 到期 {new Date(item.expiresAt).toLocaleDateString()}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          最近使用：
                          {item.lastUsedAt
                            ? new Date(item.lastUsedAt).toLocaleString()
                            : '尚未使用'}
                        </span>
                        {item.allowTestExecution && <Badge variant="outline">含 AI 测试权限</Badge>}
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="secondary">
                          {item.revokedAt
                            ? '已撤销'
                            : new Date(item.expiresAt).getTime() <= query.dataUpdatedAt
                              ? '已到期'
                              : '有效'}
                        </Badge>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy || Boolean(item.revokedAt)}
                          onClick={() => revoke.mutate(item.id)}
                        >
                          撤销
                        </Button>
                      </div>
                    </div>
                  ))
                )}
                <div className="flex justify-end gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={offset === 0 || busy}
                    onClick={() => setOffset(Math.max(0, offset - 20))}
                  >
                    上一页
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={offset + 20 >= query.data.total || busy}
                    onClick={() => setOffset(offset + 20)}
                  >
                    下一页
                  </Button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>
      <Card id="developer-client-setup">
        <CardHeader>
          <CardTitle>客户端配置与 Skill</CardTitle>
        </CardHeader>
        <CardContent className="min-w-0">
          <DeveloperClientSetup tenantId={tenantId} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>仓库绑定</CardTitle>
        </CardHeader>
        <CardContent className="min-w-0">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="developer-repo-binding">
                仓库 .aiflow.json（不含密钥）
              </FieldLabel>
              <Textarea id="developer-repo-binding" readOnly rows={5} value={binding} />
            </Field>
            <Button variant="outline" className="w-fit" onClick={() => void copy(binding)}>
              <Copy data-icon="inline-start" />
              复制仓库绑定
            </Button>
            <p className="text-xs text-muted-foreground">
              在目标代码仓库根目录保存此绑定，并替换项目ID。绑定不授予项目权限；启动 Skill
              后先核对组织和项目，再按需读取任务与 PRD。
            </p>
            <a
              className="w-fit text-sm underline underline-offset-4"
              href="#developer-client-setup"
            >
              返回客户端教程
            </a>
          </FieldGroup>
        </CardContent>
      </Card>
    </div>
  );
}
