import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Copy, KeyRound } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Field, FieldGroup, FieldLabel, FieldError } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Spinner } from '@/components/ui/spinner';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, retryReadFailure } from '@/lib/api/client';
import {
  createDeveloperToken,
  listDeveloperTokens,
  revokeDeveloperToken,
  developerTokensKey,
  tokenNameSchema,
} from './api';

export function DeveloperAccessDialog({
  tenantId,
  tenantName,
  onClose,
}: {
  tenantId: string;
  tenantName: string;
  onClose: () => void;
}) {
  const cache = useQueryClient();
  const [offset, setOffset] = useState(0),
    [secret, setSecret] = useState<string | null>(null),
    [message, setMessage] = useState<string | null>(null);
  const form = useForm<z.infer<typeof tokenNameSchema>>({
    resolver: zodResolver(tokenNameSchema),
    defaultValues: { name: '' },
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
      const result = await createDeveloperToken(tenantId, name);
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
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setMessage('已复制。');
    } catch {
      setMessage('复制失败，请手动复制。');
    }
  }
  const configuration = `[mcp_servers.aiflow]\nurl = "${window.location.origin}/api/mcp"\nbearer_token_env_var = "AIFLOW_TOKEN"`;
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !busy) {
          setSecret(null);
          onClose();
        }
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>编码助手接入</DialogTitle>
          <DialogDescription>
            {tenantName} · 个人组织令牌。当前提供只读项目上下文，任务回写尚未开放。
          </DialogDescription>
        </DialogHeader>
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
                  请组织 Owner 或 Admin 在组织设置开启“允许编码助手接入”；已有令牌仍可撤销。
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
                <Button type="submit" disabled={busy || !query.data.enabled}>
                  {create.isPending ? <Spinner /> : <KeyRound data-icon="inline-start" />}
                  创建组织令牌
                </Button>
              </FieldGroup>
            </form>
            {secret && (
              <FieldGroup>
                <Alert>
                  <AlertTitle>请立即保存，关闭后无法再次查看</AlertTitle>
                  <AlertDescription>
                    保存在个人环境变量 AIFLOW_TOKEN 中，不要写入仓库、聊天或日志。
                  </AlertDescription>
                </Alert>
                <Field>
                  <FieldLabel htmlFor="developer-token-secret">新令牌（仅此一次）</FieldLabel>
                  <Textarea id="developer-token-secret" readOnly value={secret} />
                </Field>
                <Button
                  variant="outline"
                  onClick={() => {
                    void copy(secret);
                  }}
                >
                  <Copy data-icon="inline-start" />
                  复制令牌
                </Button>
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
                        {item.lastUsedAt ? new Date(item.lastUsedAt).toLocaleString() : '尚未使用'}
                      </span>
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
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="developer-mcp-config">Codex App / CLI 配置</FieldLabel>
            <Textarea id="developer-mcp-config" readOnly value={configuration} rows={4} />
          </Field>
          <Button
            variant="outline"
            onClick={() => {
              void copy(configuration);
            }}
          >
            <Copy data-icon="inline-start" />
            复制配置
          </Button>
          <p className="text-xs text-muted-foreground">
            在启动客户端的环境中设置 AIFLOW_TOKEN；客户端配置不保存令牌值。生产地址使用 HTTPS。
          </p>
          <Field>
            <FieldLabel htmlFor="developer-repo-binding">仓库 .aiflow.json（不含密钥）</FieldLabel>
            <Textarea
              id="developer-repo-binding"
              readOnly
              rows={5}
              value={JSON.stringify(
                {
                  serverUrl: window.location.origin + '/api/mcp',
                  tenantId,
                  projectId: '替换为当前仓库的项目ID',
                  tokenEnv: 'AIFLOW_TOKEN',
                },
                null,
                2,
              )}
            />
          </Field>
          <p className="text-xs text-muted-foreground">
            Claude Code 使用 HTTP MCP 和 Authorization: Bearer
            环境变量配置，详见仓库接入说明。先调用
            get_project_context，并核对组织和项目，再按需读取任务/PRD。
          </p>
        </FieldGroup>
        {message && (
          <p role="status" className="text-sm">
            {message}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
