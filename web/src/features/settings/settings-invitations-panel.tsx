import { copyText } from '@/lib/copy-text';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { TruncatedText } from '@/components/common/truncated-text';
import { DataTable } from '@/components/common/data-table';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, MailPlus, RefreshCw } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { detailSectionHeadingClassName } from '@/components/common/section-heading';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api/client';
import { createTenantInvitation, regenerateTenantInvitation, revokeTenantInvitation } from './api';
import { invitationEmailSchema } from './schemas';
import { invitationsQuery, invalidateInvitations } from './queries';
import type { InvitationCreated, InvitationListItem } from './schemas';

const PAGE_SIZE = 20;
const statusLabels: Record<string, string> = {
  pending: '待接受',
  used: '已使用',
  revoked: '已撤销',
  expired: '已过期',
};
const typeLabels: Record<string, string> = {
  owner: '负责人邀请',
  member: '成员邀请',
};
function expiresLabel(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}
function InviteLinkCard({ invitation }: { invitation: InvitationCreated }) {
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');
  async function copy(): Promise<void> {
    try {
      await copyText(invitation.invitationUrl);
      setCopied('done');
    } catch {
      setCopied('failed');
    }
  }
  return (
    <Card variant="section" className="border-dashed">
      <CardHeader>
        <CardTitle>邀请链接已生成</CardTitle>
        <CardDescription>
          链接绑定邮箱，只能领取一次，{expiresLabel(invitation.expiresAt)}{' '}
          前有效；请线下发送给本人，不要公开发布。
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <code className="block overflow-x-auto rounded-lg bg-muted px-3 py-2 text-xs break-all">
          {invitation.invitationUrl}
        </code>
        <div className="flex items-center gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => void copy()}>
            {copied === 'done' ? (
              <Check data-icon="inline-start" />
            ) : (
              <Copy data-icon="inline-start" />
            )}
            {copied === 'done' ? '已复制' : '复制链接'}
          </Button>
          {copied === 'failed' && (
            <FeedbackDialog
              title="复制失败"
              message="浏览器拒绝剪贴板访问，请手动选中复制。"
              onClose={() => setCopied('idle')}
            />
          )}
        </div>
      </CardContent>
    </Card>
  );
}
function InvitationActions({
  tenantId,
  invitation,
  onCreated,
  onRevoked,
}: {
  tenantId: string;
  invitation: InvitationListItem;
  onRevoked: (id: string) => void;
  onCreated: (created: InvitationCreated) => void;
}) {
  const queryClient = useQueryClient();
  const [message, setMessage] = useState<string | null>(null);
  const pending = invitation.status === 'pending';
  const revoke = useMutation({
    mutationFn: () => revokeTenantInvitation(tenantId, invitation.id),
    onSuccess: async () => {
      onRevoked(invitation.id);
      setMessage(null);
      await invalidateInvitations(queryClient, tenantId);
    },
    onError: (error: unknown) =>
      setMessage(error instanceof ApiError ? error.message : '撤销未完成，请稍后重试。'),
  });
  const regenerate = useMutation({
    mutationFn: () => regenerateTenantInvitation(tenantId, invitation.id),
    onSuccess: async (created) => {
      setMessage(null);
      onCreated(created);
      await invalidateInvitations(queryClient, tenantId);
    },
    onError: (error: unknown) =>
      setMessage(error instanceof ApiError ? error.message : '重建未完成，请稍后重试。'),
  });
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex items-center justify-end gap-1">
        {pending ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => revoke.mutate()}
            disabled={revoke.isPending}
          >
            撤销
          </Button>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => regenerate.mutate()}
            disabled={regenerate.isPending}
          >
            重新生成
          </Button>
        )}
      </div>
      {message && <FeedbackDialog message={message} onClose={() => setMessage(null)} />}
    </div>
  );
}
export function InvitationsPanel({ tenantId }: { tenantId: string }) {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [created, setCreated] = useState<InvitationCreated | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const query = useQuery(invitationsQuery(tenantId, page * PAGE_SIZE, PAGE_SIZE));
  const create = useMutation({
    mutationFn: (value: string) => createTenantInvitation(tenantId, value),
    onSuccess: async (invitation) => {
      setCreated(invitation);
      setEmail('');
      setMessage(null);
      await invalidateInvitations(queryClient, tenantId);
    },
    onError: (error: unknown) =>
      setMessage(
        error instanceof ApiError
          ? error.code === 1105
            ? '该邮箱已经是本组织成员。'
            : error.message
          : '邀请创建未完成，请稍后重试。',
      ),
  });
  return (
    <div className="flex flex-col gap-5">
      <Card variant="section" className="pt-0">
        <CardHeader>
          <h2 className={detailSectionHeadingClassName}>邀请成员</h2>
          <CardDescription>
            邀请绑定邮箱且只能领取一次；接受后成为普通成员，组织负责人需通过 Owner 转让变更。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              const parsed = invitationEmailSchema.safeParse({ email });
              if (!parsed.success) {
                setFieldError(parsed.error.issues[0]?.message ?? '邮箱无效');
                return;
              }
              setFieldError(null);
              setMessage(null);
              create.mutate(parsed.data.email);
            }}
          >
            <FieldGroup>
              <Field data-invalid={Boolean(fieldError)}>
                <FieldLabel htmlFor="invite-email">被邀请人邮箱</FieldLabel>
                <Input
                  id="invite-email"
                  type="email"
                  placeholder="name@example.com"
                  value={email}
                  aria-invalid={Boolean(fieldError)}
                  onChange={(event) => setEmail(event.target.value)}
                />
                <FieldError>{fieldError}</FieldError>
              </Field>
            </FieldGroup>
            {message && (
              <FeedbackDialog
                eventKey={message}
                message={message}
                onClose={() => setMessage(null)}
              />
            )}
            <div>
              <Button type="submit" disabled={create.isPending}>
                <MailPlus data-icon="inline-start" />
                {create.isPending ? '正在生成…' : '生成邀请链接'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
      {created && <InviteLinkCard key={created.id} invitation={created} />}
      {query.isError ? (
        <>
          <FeedbackDialog
            title="邀请列表加载失败"
            eventKey={query.error}
            message={
              <>
                <p>{query.error instanceof ApiError ? query.error.message : '请稍后重试。'}</p>
              </>
            }
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void query.refetch()}
            >
              <RefreshCw data-icon="inline-start" />
              重新加载
            </Button>
          </div>
        </>
      ) : (
        <>
          <DataTable
            label="组织邀请"
            data={query.data?.items ?? []}
            isLoading={query.isPending}
            emptyState="还没有邀请记录。"
            getRowId={(item) => item.id}
            resetKey={JSON.stringify([tenantId, page])}
            fitContent
            showFooter={false}
            growColumnId="email"
            columns={[
              {
                id: 'email',
                header: '邮箱',
                size: 320,
                cell: ({ row }) => <TruncatedText text={row.original.email} />,
              },
              {
                id: 'type',
                header: '类型',
                size: 140,
                cell: ({ row }) => typeLabels[row.original.type] ?? row.original.type,
              },
              {
                id: 'status',
                header: '状态',
                size: 100,
                cell: ({ row }) => (
                  <Badge variant="secondary">
                    {statusLabels[row.original.status] ?? row.original.status}
                  </Badge>
                ),
              },
              {
                id: 'expiresAt',
                header: '到期时间',
                size: 186,
                cell: ({ row }) => (
                  <time
                    dateTime={row.original.expiresAt}
                    className="whitespace-nowrap tabular-nums"
                  >
                    {expiresLabel(row.original.expiresAt)}
                  </time>
                ),
              },
              {
                id: 'actions',
                header: '操作',
                size: 200,
                cell: ({ row }) => (
                  <InvitationActions
                    tenantId={tenantId}
                    invitation={row.original}
                    onCreated={setCreated}
                    onRevoked={(id) =>
                      setCreated((current) => (current?.id === id ? null : current))
                    }
                  />
                ),
              },
            ]}
          />
          {query.data && query.data.total > 0 && (
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span aria-live="polite">
                共 {query.data.total} 条邀请 · 第 {page + 1} /{' '}
                {Math.max(1, Math.ceil(query.data.total / PAGE_SIZE))} 页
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
                  disabled={(page + 1) * PAGE_SIZE >= query.data.total}
                  onClick={() => setPage((value) => value + 1)}
                >
                  下一页
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
