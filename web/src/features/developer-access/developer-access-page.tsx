import { useState } from 'react';
import { useParams } from 'react-router';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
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
    mutationFn: (values: z.infer<typeof tokenNameSchema>) =>
      createDeveloperToken(tenantId, values.name, values.allowTestExecution),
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
      void cache.invalidateQueries({ queryKey: developerTokensKey(tenantId) });
    },
    onError: failure,
  });
  const busy = create.isPending || revoke.isPending;
  // Connection instructions contain paths and commands, never the token itself.
  const usableTokens = query.data?.items.filter(
    (item) => !item.revokedAt && new Date(item.expiresAt).getTime() > query.dataUpdatedAt,
  );
  const activeToken = usableTokens?.find((item) => item.token)?.token ?? null;
  const hasLegacyToken = usableTokens?.some((item) => item.token === null) ?? false;
  const connectionInfo =
    '平台地址：' +
    window.location.origin +
    '\n安装全部 specflow* 目录，在项目目录执行 specflow-init / specflow-login。\n输入授权 Token 后保存到 .specflow/accessToken.txt，自动加入 .gitignore；登录不扫描工程，Token 不回显。';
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
        <h1 className="text-[18px] leading-8 font-semibold tracking-tight">
          SpecFlow Skill 接入教程
        </h1>
        <p className="text-sm text-muted-foreground">
          {tenantName} · 个人组织令牌。可读取项目上下文、更新本人任务；完成任务须先明确确认。
        </p>
      </header>
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      <Card id="developer-client-setup">
        <CardHeader>
          <CardTitle>安装与客户端教程</CardTitle>
        </CardHeader>
        <CardContent className="min-w-0">
          <DeveloperClientSetup tenantId={tenantId} />
        </CardContent>
      </Card>
      <Card variant="section">
        <CardHeader>
          <CardTitle>个人组织令牌</CardTitle>
        </CardHeader>
        <CardContent className="flex min-w-0 flex-col gap-6">
          <Alert>
            <KeyRound />
            <AlertTitle>一个组织令牌，多个有权项目</AlertTitle>
            <AlertDescription>
              令牌30天后到期；项目由 SpecFlow
              查询并选择，每次调用仍验证你的项目成员资格。项目资料会交给你使用的编码助手处理。
            </AlertDescription>
          </Alert>
          {query.isPending ? (
            <Skeleton className="h-24" />
          ) : query.isError ? (
            <Alert variant="destructive">
              <AlertTitle>令牌列表加载失败</AlertTitle>
              <AlertDescription>
                <Button
                  variant="secondary"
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
                    请组织 Owner 或 Admin 在系统设置开启“允许 SpecFlow 接入”；已有令牌仍可撤销。
                  </AlertDescription>
                </Alert>
              )}
              <form
                onSubmit={(event) => {
                  void form.handleSubmit((values) => create.mutate(values))(event);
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
                    <Controller
                      control={form.control}
                      name="allowTestExecution"
                      render={({ field }) => (
                        <Checkbox
                          id="allow-test-execution"
                          name={field.name}
                          ref={field.ref}
                          checked={field.value}
                          onCheckedChange={field.onChange}
                          onBlur={field.onBlur}
                          disabled
                          title="MCP 已禁用，SpecFlow 暂不提供 AI 测试批次回写"
                        />
                      )}
                    />
                    <FieldLabel htmlFor="allow-test-execution">
                      AI 测试批次回写（当前停用）
                    </FieldLabel>
                  </Field>
                  <Button type="submit" disabled={busy || !query.data.enabled}>
                    {create.isPending ? <Spinner /> : <KeyRound data-icon="inline-start" />}
                    创建组织令牌
                  </Button>
                </FieldGroup>
              </form>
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
                        {item.token ? (
                          <span className="break-all font-mono text-xs">{item.token}</span>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {item.prefix}… · 明文不可回读，建议重建
                          </span>
                        )}
                        <span className="text-xs text-muted-foreground">
                          到期 {new Date(item.expiresAt).toLocaleDateString()} · 最近使用：
                          {item.lastUsedAt
                            ? new Date(item.lastUsedAt).toLocaleString()
                            : '尚未使用'}
                        </span>
                        {item.allowTestExecution && (
                          <Badge variant="secondary">历史 AI 测试权限（当前停用）</Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {item.token !== null && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void copy(item.token ?? '')}
                          >
                            <Copy data-icon="inline-start" />
                            复制
                          </Button>
                        )}
                        <Badge variant="secondary">
                          {item.revokedAt
                            ? '已撤销'
                            : new Date(item.expiresAt).getTime() <= query.dataUpdatedAt
                              ? '已到期'
                              : '有效'}
                        </Badge>
                        <Button
                          size="sm"
                          variant="secondary"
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
                    variant="secondary"
                    disabled={offset === 0 || busy}
                    onClick={() => setOffset(Math.max(0, offset - 20))}
                  >
                    上一页
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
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
      <Card variant="section">
        <CardHeader>
          <CardTitle>SpecFlow REST 登录</CardTitle>
        </CardHeader>
        <CardContent className="min-w-0">
          <FieldGroup>
            <Alert>
              <AlertTitle>MCP 服务已禁用</AlertTitle>
              <AlertDescription>
                当前仅支持 SpecFlow REST Skill。无需编辑 MCP 配置；安装完整 Skill 文档包
                的全部同级目录后，在项目目录使用 specflow-init / specflow-login 输入组织令牌。 Token
                保存在 .specflow/accessToken.txt，自动加入 .gitignore，输入与登录不回显令牌。
              </AlertDescription>
            </Alert>
            {!activeToken && (
              <Alert>
                <AlertTitle>
                  {hasLegacyToken ? '已有令牌，但明文不可回读' : '还没有可用令牌'}
                </AlertTitle>
                <AlertDescription>
                  请在上方创建或复制有效令牌，再使用 specflow-login 输入并保存到当前项目。
                </AlertDescription>
              </Alert>
            )}
            <Field>
              <FieldLabel htmlFor="specflow-login">SpecFlow 接入信息</FieldLabel>
              <Textarea id="specflow-login" readOnly rows={3} value={connectionInfo} />
              <Button
                variant="secondary"
                className="w-fit"
                onClick={() => void copy(connectionInfo)}
              >
                <Copy data-icon="inline-start" />
                复制接入信息
              </Button>
            </Field>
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
