import { copyText } from '@/lib/copy-text';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { detailSectionHeadingClassName } from '@/components/common/section-heading';
import { detailTitleClassName } from '@/components/common/title-input';
import { useState } from 'react';
import { useParams } from 'react-router';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Copy, KeyRound, Trash2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardDescription } from '@/components/ui/card';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel, FieldError } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Spinner } from '@/components/ui/spinner';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, retryReadFailure } from '@/lib/api/client';
import { useSession } from '@/lib/auth/session';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { DeveloperClientSetup } from './developer-client-setup';
import { isSpecflowOrigin, specflowConfigJson } from './specflow-setup';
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
  if (!isSpecflowOrigin(window.location.origin)) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className={detailTitleClassName}>SpecFlow Skill 接入</h1>
        <Alert>
          <AlertTitle>平台地址无效</AlertTitle>
          <AlertDescription>请使用 HTTP 或 HTTPS 地址打开平台。</AlertDescription>
        </Alert>
      </div>
    );
  }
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
  const [offset, setOffset] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null);
  const form = useForm<z.infer<typeof tokenNameSchema>>({
    resolver: zodResolver(tokenNameSchema),
    defaultValues: { name: '' },
  });
  const query = useQuery({
    queryKey: [...developerTokensKey(tenantId), offset],
    queryFn: ({ signal }) => listDeveloperTokens(tenantId, offset, signal),
    retry: retryReadFailure,
  });
  const failure = (error: unknown) => {
    setMessage(error instanceof ApiError ? error.message : '操作未完成，请稍后重试。');
  };
  const create = useMutation({
    mutationFn: (values: z.infer<typeof tokenNameSchema>) =>
      createDeveloperToken(tenantId, values.name),
    onSuccess: async () => {
      form.reset();
      setMessage(null);
      await cache.invalidateQueries({ queryKey: developerTokensKey(tenantId) });
    },
    onError: failure,
  });
  const revoke = useMutation({
    mutationFn: (id: string) => revokeDeveloperToken(tenantId, id),
    onSuccess: async () => {
      setOffset(0);
      setMessage(null);
      await cache.invalidateQueries({ queryKey: developerTokensKey(tenantId) });
      setDeleting(null);
    },
    onError: failure,
  });
  const busy = create.isPending || revoke.isPending;
  async function copy(value: string) {
    try {
      await copyText(value);
      setMessage(null);
    } catch {
      setMessage('复制失败，请手动复制。');
    }
  }
  return (
    <div className="flex w-full min-w-0 flex-col gap-6">
      <UnsavedNavigation dirty={busy} description="Token 请求正在处理中，请等待操作完成。" />
      <header className="flex flex-col gap-2">
        <h1 className={detailTitleClassName}>SpecFlow Skill 接入</h1>
        <p className="text-sm text-muted-foreground">{tenantName}</p>
      </header>
      {message && !deleting && (
        <FeedbackDialog title="操作未完成" message={message} onClose={() => setMessage(null)} />
      )}
      <Card variant="section" className="border-0">
        <CardHeader>
          <h2 className={detailSectionHeadingClassName}>访问 Token</h2>
          <CardDescription>
            每人在当前组织最多一个有效 Token，有效期 30 天；删除或到期后可重新创建。 复制下方 JSON
            配置，在助手中输入 $specflow 登录，按提示安全提供配置。
          </CardDescription>
        </CardHeader>
        <CardContent className="flex min-w-0 flex-col gap-4">
          {query.isPending ? (
            <Skeleton className="h-24" />
          ) : query.isError ? (
            <>
              <FeedbackDialog
                title="令牌列表加载失败"
                eventKey={query.error}
                message="请稍后重试。"
              />
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => void query.refetch()}>
                  重试
                </Button>
              </div>
            </>
          ) : (
            <>
              {!query.data.enabled && (
                <Alert>
                  <AlertTitle>组织尚未开启接入</AlertTitle>
                  <AlertDescription>
                    请组织 Owner 或 Admin 在系统设置开启“允许 SpecFlow 接入”。
                  </AlertDescription>
                </Alert>
              )}
              {query.data.items.map((item) => (
                <div
                  key={item.id}
                  className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-lg border p-4"
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <span className="font-medium">{item.name}</span>
                    {item.token !== null ? (
                      <Textarea
                        aria-label={`SpecFlow 配置 JSON（${item.name}）`}
                        readOnly
                        spellCheck={false}
                        rows={4}
                        value={specflowConfigJson(window.location.origin, item.token)}
                        className="min-h-28 resize-none font-mono text-xs"
                        onFocus={(event) => event.currentTarget.select()}
                      />
                    ) : (
                      <code className="break-all text-xs">{item.prefix}…</code>
                    )}
                    <span className="text-xs text-muted-foreground">
                      到期 {new Date(item.expiresAt).toLocaleDateString()}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {item.token !== null && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => {
                          if (item.token !== null)
                            void copy(specflowConfigJson(window.location.origin, item.token));
                        }}
                      >
                        <Copy data-icon="inline-start" />
                        复制配置
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      disabled={busy}
                      onClick={() => {
                        setMessage(null);
                        setDeleting({ id: item.id, name: item.name });
                      }}
                    >
                      <Trash2 data-icon="inline-start" />
                      删除
                    </Button>
                  </div>
                </div>
              ))}
              {query.data.total === 0 && (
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
                        disabled={busy || !query.data.enabled}
                        aria-invalid={Boolean(form.formState.errors.name)}
                        {...form.register('name')}
                      />
                      <FieldError>{form.formState.errors.name?.message}</FieldError>
                    </Field>
                    <Button type="submit" className="w-fit" disabled={busy || !query.data.enabled}>
                      {create.isPending ? <Spinner /> : <KeyRound data-icon="inline-start" />}
                      创建组织令牌
                    </Button>
                  </FieldGroup>
                </form>
              )}
              {query.data.total > query.data.limit && (
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    disabled={busy || offset === 0}
                    onClick={() => setOffset(Math.max(0, offset - query.data.limit))}
                  >
                    上一页
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={busy || offset + query.data.limit >= query.data.total}
                    onClick={() => setOffset(offset + query.data.limit)}
                  >
                    下一页
                  </Button>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
      <Card variant="section" className="border-0">
        <CardHeader>
          <h2 className={detailSectionHeadingClassName}>安装与登录</h2>
        </CardHeader>
        <CardContent className="min-w-0">
          <DeveloperClientSetup tenantId={tenantId} />
        </CardContent>
      </Card>
      <Dialog
        open={Boolean(deleting)}
        onOpenChange={(open) => {
          if (!open && !revoke.isPending) {
            setDeleting(null);
            setMessage(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除 Token？</DialogTitle>
            <DialogDescription>
              删除“{deleting?.name}”后，使用它的助手和已兑换会话将立即失效，需要重新创建 Token
              并登录。
            </DialogDescription>
          </DialogHeader>
          {message && <FeedbackDialog message={message} onClose={() => setMessage(null)} />}
          <DialogFooter>
            <Button
              variant="secondary"
              disabled={revoke.isPending}
              onClick={() => {
                setDeleting(null);
                setMessage(null);
              }}
            >
              取消
            </Button>
            <Button
              variant="destructive"
              disabled={revoke.isPending}
              onClick={() => {
                if (deleting) revoke.mutate(deleting.id);
              }}
            >
              {revoke.isPending && <Spinner />}确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
