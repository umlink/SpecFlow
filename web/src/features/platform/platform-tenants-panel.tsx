import { TruncatedText } from '@/components/common/truncated-text';
import { DataTable } from '@/components/common/data-table';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Building2, Check, Copy, MailPlus, Plus, RefreshCw } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { serverErrorCodes } from '@/lib/api/error-codes';
import {
  createPlatformTenant,
  disablePlatformTenant,
  enablePlatformTenant,
  replaceOwnerInvitation,
} from './api';
import { invalidatePlatformTenants, platformTenantsQuery } from './queries';
import {
  createTenantSchema,
  ownerInvitationInputSchema,
  platformTenantStatusLabels,
} from './schemas';
import type { CreateTenantInput, OwnerInvitation, PlatformTenantListItem } from './schemas';

const PAGE_SIZE = 20;

function expiresLabel(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}
function statusTone(status: PlatformTenantListItem['status']): string {
  if (status === 'active') return 'bg-[var(--status-done-bg)] text-[var(--status-done)]';
  if (status === 'pending') return 'bg-[var(--status-progress-bg)] text-[var(--status-progress)]';
  return 'bg-[var(--status-blocked-bg)] text-[var(--status-blocked)]';
}
function actionError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === serverErrorCodes.VERSION_CONFLICT)
      return '该组织已被其他人修改，列表已刷新，请确认后重试。';
    if (error.code === serverErrorCodes.STATE_CONFLICT) return error.message;
    return error.message;
  }
  return '操作未完成，请稍后重试。';
}

function CopyLink({ label, url }: { label: string; url: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(url);
      setState('done');
    } catch {
      setState('failed');
    }
  }
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-dashed px-3 py-3">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <code className="block overflow-x-auto rounded-md bg-muted px-2 py-1.5 text-xs break-all">
        {url}
      </code>
      <div className="flex items-center gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={() => void copy()}>
          {state === 'done' ? (
            <Check data-icon="inline-start" />
          ) : (
            <Copy data-icon="inline-start" />
          )}
          {state === 'done' ? '已复制' : '复制链接'}
        </Button>
        {state === 'failed' && (
          <span className="text-xs text-destructive">复制失败，请手动选择上方链接。</span>
        )}
      </div>
    </div>
  );
}

function InviteDialog({
  tenant,
  onClose,
}: {
  tenant: PlatformTenantListItem;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [message, setMessage] = useState<string | null>(null);
  const [invitation, setInvitation] = useState<OwnerInvitation | null>(null);
  const form = useForm<{ ownerEmail: string }>({
    resolver: zodResolver(ownerInvitationInputSchema),
    defaultValues: { ownerEmail: '' },
  });
  const issue = useMutation({
    mutationFn: (values: { ownerEmail: string }) =>
      replaceOwnerInvitation(tenant.id, values.ownerEmail, tenant.version),
    onSuccess: async (created) => {
      setInvitation(created);
      await invalidatePlatformTenants(queryClient);
    },
    onError: (error: unknown) => setMessage(actionError(error)),
  });
  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>重签负责人邀请</DialogTitle>
          <DialogDescription>
            新链接会替换该组织此前的负责人邀请；旧链接立即失效。仅绑定邮箱的本人可领取一次。
          </DialogDescription>
        </DialogHeader>
        {invitation ? (
          <div className="flex flex-col gap-4">
            <CopyLink label="负责人邀请链接" url={invitation.invitationUrl} />
            <p className="text-xs text-muted-foreground">
              {expiresLabel(invitation.expiresAt)} 前有效。请线下发送给本人。
            </p>
            <DialogFooter>
              <Button type="button" onClick={onClose}>
                完成
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              void form.handleSubmit((values) => {
                setMessage(null);
                issue.mutate(values);
              })(event);
            }}
          >
            <FieldGroup>
              <Field data-invalid={Boolean(form.formState.errors.ownerEmail)}>
                <FieldLabel htmlFor="owner-email">负责人邮箱</FieldLabel>
                <Input
                  id="owner-email"
                  type="email"
                  autoComplete="off"
                  aria-invalid={Boolean(form.formState.errors.ownerEmail)}
                  {...form.register('ownerEmail')}
                />
                <p className="text-xs text-muted-foreground">
                  必须与即将领取身份的人一致；组织当前状态为
                  {platformTenantStatusLabels[tenant.status]}。
                </p>
                <FieldError>{form.formState.errors.ownerEmail?.message}</FieldError>
              </Field>
            </FieldGroup>
            {message && (
              <Alert variant="destructive">
                <AlertCircle />
                <AlertTitle>邀请未生成</AlertTitle>
                <AlertDescription>{message}</AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                disabled={issue.isPending}
                onClick={onClose}
              >
                取消
              </Button>
              <Button type="submit" disabled={issue.isPending}>
                {issue.isPending && <Spinner />}
                生成链接
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function CreateTenantDialog({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const [message, setMessage] = useState<string | null>(null);
  const [created, setCreated] = useState<{ invitationUrl: string; expiresAt: string } | null>(null);
  const form = useForm<CreateTenantInput>({
    resolver: zodResolver(createTenantSchema),
    defaultValues: { name: '', slug: '', ownerEmail: '' },
  });
  const create = useMutation({
    mutationFn: (values: CreateTenantInput) => createPlatformTenant(values),
    onSuccess: async (result) => {
      setCreated({
        invitationUrl: result.invitation.invitationUrl,
        expiresAt: result.invitation.expiresAt,
      });
      await invalidatePlatformTenants(queryClient);
    },
    onError: (error: unknown) => setMessage(actionError(error)),
  });
  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>创建组织</DialogTitle>
          <DialogDescription>
            组织会先进入「待领取」，负责人用邮箱领取后才可访问；平台管理员只能看到生命周期与用量元数据。
          </DialogDescription>
        </DialogHeader>
        {created ? (
          <div className="flex flex-col gap-4">
            <CopyLink label="负责人邀请链接" url={created.invitationUrl} />
            <p className="text-xs text-muted-foreground">
              {expiresLabel(created.expiresAt)} 前有效；仅绑定邮箱的本人可领取一次。
            </p>
            <DialogFooter>
              <Button type="button" onClick={onClose}>
                完成
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              void form.handleSubmit((values) => {
                setMessage(null);
                create.mutate(values);
              })(event);
            }}
          >
            <FieldGroup>
              <Field data-invalid={Boolean(form.formState.errors.name)}>
                <FieldLabel htmlFor="tenant-name">组织名称</FieldLabel>
                <Input
                  id="tenant-name"
                  aria-invalid={Boolean(form.formState.errors.name)}
                  {...form.register('name')}
                />
                <FieldError>{form.formState.errors.name?.message}</FieldError>
              </Field>
              <Field data-invalid={Boolean(form.formState.errors.slug)}>
                <FieldLabel htmlFor="tenant-slug">组织标识</FieldLabel>
                <Input
                  id="tenant-slug"
                  placeholder="例如 acme-team"
                  aria-invalid={Boolean(form.formState.errors.slug)}
                  {...form.register('slug')}
                />
                <p className="text-xs text-muted-foreground">
                  小写字母、数字与短横线，创建后不可修改。
                </p>
                <FieldError>{form.formState.errors.slug?.message}</FieldError>
              </Field>
              <Field data-invalid={Boolean(form.formState.errors.ownerEmail)}>
                <FieldLabel htmlFor="tenant-owner">负责人邮箱</FieldLabel>
                <Input
                  id="tenant-owner"
                  type="email"
                  autoComplete="off"
                  aria-invalid={Boolean(form.formState.errors.ownerEmail)}
                  {...form.register('ownerEmail')}
                />
                <FieldError>{form.formState.errors.ownerEmail?.message}</FieldError>
              </Field>
            </FieldGroup>
            {message && (
              <Alert variant="destructive">
                <AlertCircle />
                <AlertTitle>组织未创建</AlertTitle>
                <AlertDescription>{message}</AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                disabled={create.isPending}
                onClick={onClose}
              >
                取消
              </Button>
              <Button type="submit" disabled={create.isPending}>
                {create.isPending && <Spinner />}
                创建并生成邀请
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function PlatformTenantsPanel() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [creating, setCreating] = useState(false);
  const [inviting, setInviting] = useState<PlatformTenantListItem | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const query = useQuery(platformTenantsQuery(page, PAGE_SIZE));
  const lifecycle = useMutation({
    mutationFn: (input: { tenant: PlatformTenantListItem; enable: boolean }) =>
      input.enable
        ? enablePlatformTenant(input.tenant.id, input.tenant.version)
        : disablePlatformTenant(input.tenant.id, input.tenant.version),
    onSuccess: async () => {
      setMessage(null);
      await invalidatePlatformTenants(queryClient);
    },
    onError: async (error: unknown) => {
      setMessage(actionError(error));
      if (error instanceof ApiError && error.code === serverErrorCodes.VERSION_CONFLICT) {
        await invalidatePlatformTenants(queryClient);
      }
    },
  });
  const rows = query.data?.items ?? [];
  const total = query.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">
          平台管理员仅管理组织生命周期与用量元数据，不读取组织内的需求、任务与工时内容。停用会立即拦截该组织的在途请求，但不会禁用个人的跨组织账号。
        </p>
        <Button type="button" onClick={() => setCreating(true)}>
          <Plus data-icon="inline-start" />
          创建组织
        </Button>
      </div>
      {message && (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>操作未完成</AlertTitle>
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}
      {query.isPending ? (
        <div role="status" aria-label="正在加载组织" className="flex flex-col gap-2">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-14 w-full rounded-lg" />
          ))}
        </div>
      ) : query.isError ? (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>无法加载组织列表</AlertTitle>
          <AlertDescription>
            {query.error instanceof ApiError ? query.error.message : '请稍后重试。'}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void query.refetch()}
            >
              <RefreshCw data-icon="inline-start" />
              重试
            </Button>
          </AlertDescription>
        </Alert>
      ) : rows.length === 0 ? (
        <Card variant="section">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="size-4" />
              还没有组织
            </CardTitle>
            <CardDescription>创建第一个组织并生成负责人邀请链接，即可开始。</CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <DataTable
          label="组织列表"
          columns={[
            {
              id: 'c0',
              header: '组织',
              size: 260,
              cell: ({ row }) => {
                const tenant = row.original;
                return (
                  <div className="flex min-w-0 flex-col">
                    <TruncatedText text={tenant.name} className="font-medium" />
                    <TruncatedText text={tenant.slug} className="text-xs text-muted-foreground" />
                  </div>
                );
              },
            },
            {
              id: 'c1',
              header: '状态',
              size: 100,
              cell: ({ row }) => {
                const tenant = row.original;
                return (
                  <Badge className={statusTone(tenant.status)}>
                    {platformTenantStatusLabels[tenant.status]}
                  </Badge>
                );
              },
            },
            {
              id: 'c2',
              header: '负责人',
              size: 160,
              cell: ({ row }) => {
                const tenant = row.original;
                return (
                  <span className="truncate text-xs text-muted-foreground">
                    {tenant.ownerUserId
                      ? tenant.activatedAt
                        ? '已领取'
                        : tenant.ownerUserId.slice(0, 8) + '…'
                      : '待指定'}
                  </span>
                );
              },
            },
            {
              id: 'c3',
              header: '本月用量',
              size: 130,
              cell: ({ row }) => {
                const tenant = row.original;
                return (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {tenant.usage.totalTokens} / {tenant.usage.month}
                  </span>
                );
              },
            },
            {
              id: 'c4',
              header: '操作',
              size: 200,
              cell: ({ row }) => {
                const tenant = row.original;
                return (
                  <div className="flex items-center justify-end gap-1">
                    {tenant.status === 'pending' ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => setInviting(tenant)}
                      >
                        <MailPlus data-icon="inline-start" />
                        重签邀请
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant={tenant.status === 'active' ? 'secondary' : 'default'}
                        disabled={lifecycle.isPending}
                        onClick={() =>
                          lifecycle.mutate({ tenant, enable: tenant.status === 'disabled' })
                        }
                      >
                        {tenant.status === 'active' ? '停用' : '启用'}
                      </Button>
                    )}
                  </div>
                );
              },
            },
          ]}
          data={rows}
          rowHeight={56}
          getRowId={(row) => row.id}
          resetKey={String(page)}
          bordered
          growColumnId="c0"
          showFooter={false}
          maxVisibleRows={8}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span aria-live="polite">
          共 {total} 个组织 · 第 {page + 1} / {pages} 页
        </span>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={page === 0}
            onClick={() => setPage((value) => Math.max(0, value - 1))}
          >
            上一页
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={page + 1 >= pages}
            onClick={() => setPage((value) => value + 1)}
          >
            下一页
          </Button>
        </div>
      </div>
      {creating && <CreateTenantDialog onClose={() => setCreating(false)} />}
      {inviting && <InviteDialog tenant={inviting} onClose={() => setInviting(null)} />}
    </div>
  );
}
