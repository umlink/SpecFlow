import { TruncatedText } from '@/components/common/truncated-text';
import { DataTable } from '@/components/common/data-table';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Crown, RefreshCw, UserMinus, UserX, UserCheck } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectGroup,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { recoverSession, useSession } from '@/lib/auth/session';
import {
  changeMemberRole,
  disableMember,
  removeMember,
  restoreMember,
  transferTenantOwner,
} from './api';
import { invalidateMembers, membersQuery } from './queries';
import type { MemberRole } from './schemas';
import type { TenantMember } from '@/features/projects/schemas';

const PAGE_SIZE = 20;
const roleLabels: Record<string, string> = {
  owner: '负责人（Owner）',
  admin: '管理员',
  member: '成员',
};
const statusLabels: Record<string, string> = {
  active: '正常',
  disabled: '已停用',
  removed: '已移除',
};
type PendingAction = {
  member: TenantMember;
  action: 'disable' | 'remove';
};
function isHandoverRequired(error: unknown): boolean {
  return error instanceof ApiError && error.code === serverErrorCodes.ASSIGNMENT_HANDOVER_REQUIRED;
}
function actionError(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  if (error.code === serverErrorCodes.LEADER_TRANSFER_REQUIRED)
    return '该成员仍是项目负责人，请先在对应项目的设置中交接负责人。';
  if (error.code === serverErrorCodes.OWNER_TRANSFER_REQUIRED)
    return '组织负责人需先完成 Owner 转让，才能调整角色或状态。';
  return error.message;
}
function MemberCell({
  part,
  member,
  isSelf,
  canManage,
  canTransferOwner,
  onAction,
  onRoleChange,
  onTransfer,
  rolePending,
}: {
  part: 'member' | 'role' | 'status' | 'actions';
  member: TenantMember;
  isSelf: boolean;
  canManage: boolean;
  canTransferOwner: boolean;
  onAction: (pending: PendingAction) => void;
  onRoleChange: (member: TenantMember, role: Exclude<MemberRole, 'owner'>) => void;
  onTransfer: (member: TenantMember) => void;
  rolePending: boolean;
}) {
  const owner = member.role === 'owner';
  const active = member.status === 'active';
  return {
    member: (
      <div className="flex min-w-0 flex-col">
        <span className="flex items-center gap-2">
          <TruncatedText text={member.displayName} className="font-medium" />
          {isSelf && (
            <Badge variant="secondary" className="text-[11px]">
              你
            </Badge>
          )}
        </span>
        <span className="truncate text-xs text-muted-foreground">
          {member.email} · {member.username}
        </span>
      </div>
    ),
    role:
      owner || !canManage || isSelf ? (
        <span className="text-xs text-muted-foreground">
          {roleLabels[member.role] ?? member.role}
        </span>
      ) : (
        <Select
          value={member.role}
          onValueChange={(value) => {
            if (value === 'admin' || value === 'member') onRoleChange(member, value);
          }}
          disabled={rolePending}
        >
          <SelectTrigger className="w-40" aria-label={`调整 ${member.displayName} 的角色`}>
            <SelectValue>{roleLabels[member.role] ?? member.role}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="admin">管理员</SelectItem>
            <SelectItem value="member">成员</SelectItem>
          </SelectContent>
        </Select>
      ),
    status: (
      <Badge variant="secondary" data-status={member.status}>
        {statusLabels[member.status] ?? member.status}
      </Badge>
    ),
    actions: (
      <div className="flex items-center justify-end gap-1">
        {canManage && !owner && (
          <>
            {canTransferOwner && active && (
              <Button type="button" variant="ghost" size="sm" onClick={() => onTransfer(member)}>
                <Crown data-icon="inline-start" />
                设为负责人
              </Button>
            )}
            {active ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onAction({ member, action: 'disable' })}
              >
                <UserX data-icon="inline-start" />
                停用
              </Button>
            ) : member.status === 'disabled' ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onAction({ member, action: 'disable' })}
              >
                <UserCheck data-icon="inline-start" />
                恢复
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => onAction({ member, action: 'remove' })}
            >
              <UserMinus data-icon="inline-start" />
              移除
            </Button>
          </>
        )}
      </div>
    ),
  }[part];
}
export function MembersPanel({ tenantId }: { tenantId: string }) {
  const session = useSession();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [params, setParams] = useSearchParams();
  const role = params.get('memberRole');
  const status = params.get('memberStatus');
  const filters: Parameters<typeof membersQuery>[3] = {
    ...(role === 'owner' || role === 'admin' || role === 'member' ? { role } : {}),
    ...(status === 'active' || status === 'disabled' || status === 'removed' ? { status } : {}),
  };
  const filter = (key: string, value: string) => {
    setPage(0);
    setParams((old) => {
      const next = new URLSearchParams(old);
      if (value === 'all') next.delete(key);
      else next.set(key, value);
      return next;
    });
  };
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [handoverNeeded, setHandoverNeeded] = useState(false);
  const [transferring, setTransferring] = useState<TenantMember | null>(null);
  const query = useQuery(membersQuery(tenantId, page * PAGE_SIZE, PAGE_SIZE, filters));
  const myTenant = session.tenants.find((tenant) => tenant.id === tenantId);
  const myRole = myTenant?.role;
  const canManage = myRole === 'owner' || myRole === 'admin';
  /** Only the current owner may hand the organisation over, using its lock version. */
  const canTransferOwner = myRole === 'owner' && typeof myTenant?.version === 'number';
  const refresh = async () => {
    await invalidateMembers(queryClient, tenantId);
  };
  const roleMutation = useMutation({
    mutationFn: (input: { member: TenantMember; role: Exclude<MemberRole, 'owner'> }) =>
      changeMemberRole(tenantId, input.member.userId, input.role),
    onSuccess: async () => {
      setMessage(null);
      await refresh();
    },
    onError: (error: unknown) => setMessage(actionError(error) ?? '角色调整未完成，请稍后重试。'),
  });
  const transferMutation = useMutation({
    mutationFn: (input: { member: TenantMember; version: number }) =>
      transferTenantOwner(tenantId, input.member.userId, input.version),
    onSuccess: async () => {
      setTransferring(null);
      setMessage(null);
      await refresh();
      // The current account is now an admin, so the session must be re-read
      // before the page decides what it may still offer.
      await recoverSession();
    },
    onError: (error: unknown) => {
      setMessage(actionError(error) ?? '负责人转让未完成，请稍后重试。');
      if (error instanceof ApiError && error.code === serverErrorCodes.VERSION_CONFLICT) {
        void recoverSession();
      }
    },
  });
  const stateMutation = useMutation({
    mutationFn: (input: PendingAction & { confirmUnassign?: boolean }) => {
      if (input.action === 'remove')
        return removeMember(tenantId, input.member.userId, input.confirmUnassign);
      const disabled = input.member.status === 'disabled';
      return disabled
        ? restoreMember(tenantId, input.member.userId, input.confirmUnassign)
        : disableMember(tenantId, input.member.userId, input.confirmUnassign);
    },
    onSuccess: async () => {
      setPending(null);
      setHandoverNeeded(false);
      setMessage(null);
      await refresh();
    },
    onError: (error: unknown) => {
      if (isHandoverRequired(error)) setHandoverNeeded(true);
      else setMessage(actionError(error) ?? '操作未完成，请稍后重试。');
    },
  });
  if (query.isPending)
    return (
      <div role="status" aria-label="正在加载成员" className="flex flex-col gap-2">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-14 w-full rounded-lg" />
        ))}
        <span className="sr-only">正在加载成员</span>
      </div>
    );
  if (query.isError)
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <AlertTitle>成员列表加载失败</AlertTitle>
        <AlertDescription>
          <p>{query.error instanceof ApiError ? query.error.message : '请稍后重试。'}</p>
          <Button type="button" variant="secondary" size="sm" onClick={() => void query.refetch()}>
            <RefreshCw data-icon="inline-start" />
            重新加载
          </Button>
        </AlertDescription>
      </Alert>
    );
  const members = query.data.items;
  const pages = Math.max(1, Math.ceil(query.data.total / PAGE_SIZE));
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        停用只收回该组织的访问权，不影响其账号与其他组织；恢复成员资格不会自动恢复之前的项目权限。
        组织负责人需先通过 Owner 转让变更，不能直接改角色或停用。
      </p>
      <div className="flex flex-wrap gap-3">
        <Select
          value={role ?? 'all'}
          onValueChange={(value) => {
            if (value) filter('memberRole', value);
          }}
          items={[
            { value: 'all', label: '全部角色' },
            ...Object.entries(roleLabels).map(([value, label]) => ({ value, label })),
          ]}
        >
          <SelectTrigger aria-label="成员角色筛选" className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="all">全部角色</SelectItem>
              {Object.entries(roleLabels).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <Select
          value={status ?? 'all'}
          onValueChange={(value) => {
            if (value) filter('memberStatus', value);
          }}
          items={[
            { value: 'all', label: '全部状态' },
            ...Object.entries(statusLabels).map(([value, label]) => ({ value, label })),
          ]}
        >
          <SelectTrigger aria-label="成员状态筛选" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="all">全部状态</SelectItem>
              {Object.entries(statusLabels).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      {message && (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>操作未完成</AlertTitle>
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}
      {members.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">暂无成员</p>
      ) : (
        <>
          <DataTable
            label="组织成员"
            columns={[
              {
                id: 'member',
                header: '成员',
                size: 280,
                cell: ({ row }) => {
                  const member = row.original;
                  return (
                    <MemberCell
                      part="member"
                      key={member.id}
                      member={member}
                      isSelf={member.userId === session.user?.id}
                      canManage={canManage}
                      canTransferOwner={canTransferOwner}
                      onTransfer={(target) => {
                        setMessage(null);
                        setTransferring(target);
                      }}
                      onAction={(next) => {
                        setMessage(null);
                        setHandoverNeeded(false);
                        if (next.action === 'disable' && next.member.status === 'disabled') {
                          stateMutation.mutate(next);
                          return;
                        }
                        setPending(next);
                      }}
                      onRoleChange={(target, role) => roleMutation.mutate({ member: target, role })}
                      rolePending={roleMutation.isPending}
                    />
                  );
                },
              },
              {
                id: 'role',
                header: '角色',
                size: 170,
                cell: ({ row }) => {
                  const member = row.original;
                  return (
                    <MemberCell
                      part="role"
                      key={member.id}
                      member={member}
                      isSelf={member.userId === session.user?.id}
                      canManage={canManage}
                      canTransferOwner={canTransferOwner}
                      onTransfer={(target) => {
                        setMessage(null);
                        setTransferring(target);
                      }}
                      onAction={(next) => {
                        setMessage(null);
                        setHandoverNeeded(false);
                        if (next.action === 'disable' && next.member.status === 'disabled') {
                          stateMutation.mutate(next);
                          return;
                        }
                        setPending(next);
                      }}
                      onRoleChange={(target, role) => roleMutation.mutate({ member: target, role })}
                      rolePending={roleMutation.isPending}
                    />
                  );
                },
              },
              {
                id: 'status',
                header: '状态',
                size: 100,
                cell: ({ row }) => {
                  const member = row.original;
                  return (
                    <MemberCell
                      part="status"
                      key={member.id}
                      member={member}
                      isSelf={member.userId === session.user?.id}
                      canManage={canManage}
                      canTransferOwner={canTransferOwner}
                      onTransfer={(target) => {
                        setMessage(null);
                        setTransferring(target);
                      }}
                      onAction={(next) => {
                        setMessage(null);
                        setHandoverNeeded(false);
                        if (next.action === 'disable' && next.member.status === 'disabled') {
                          stateMutation.mutate(next);
                          return;
                        }
                        setPending(next);
                      }}
                      onRoleChange={(target, role) => roleMutation.mutate({ member: target, role })}
                      rolePending={roleMutation.isPending}
                    />
                  );
                },
              },
              {
                id: 'actions',
                header: '操作',
                size: 260,
                cell: ({ row }) => {
                  const member = row.original;
                  return (
                    <MemberCell
                      part="actions"
                      key={member.id}
                      member={member}
                      isSelf={member.userId === session.user?.id}
                      canManage={canManage}
                      canTransferOwner={canTransferOwner}
                      onTransfer={(target) => {
                        setMessage(null);
                        setTransferring(target);
                      }}
                      onAction={(next) => {
                        setMessage(null);
                        setHandoverNeeded(false);
                        if (next.action === 'disable' && next.member.status === 'disabled') {
                          stateMutation.mutate(next);
                          return;
                        }
                        setPending(next);
                      }}
                      onRoleChange={(target, role) => roleMutation.mutate({ member: target, role })}
                      rolePending={roleMutation.isPending}
                    />
                  );
                },
              },
            ]}
            data={members}
            getRowId={(member) => member.id}
            resetKey={JSON.stringify([tenantId, page, filters])}
            maxVisibleRows={10}
            showFooter={false}
            rowHeight={56}
            growColumnId="member"
          />
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span aria-live="polite">
              共 {query.data.total} 人 · 第 {page + 1} / {pages} 页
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
        </>
      )}
      <Dialog
        open={transferring !== null}
        onOpenChange={(open) => {
          if (!open && !transferMutation.isPending) setTransferring(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>将负责人转让给 {transferring?.displayName}？</DialogTitle>
            <DialogDescription>
              转让后对方成为组织负责人，你变为管理员。负责人唯一，且只能由新的负责人再转回；组织内的项目负责人归属不受影响。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={transferMutation.isPending}
              onClick={() => setTransferring(null)}
            >
              取消
            </Button>
            <Button
              type="button"
              disabled={transferMutation.isPending}
              onClick={() => {
                if (!transferring || typeof myTenant?.version !== 'number') return;
                transferMutation.mutate({ member: transferring, version: myTenant.version });
              }}
            >
              {transferMutation.isPending ? '转让中…' : '确认转让'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPending(null);
            setHandoverNeeded(false);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {pending?.action === 'remove' ? '移除该成员？' : '停用该成员？'}
            </DialogTitle>
            <DialogDescription>
              {pending?.action === 'remove'
                ? `移除后 ${pending.member.displayName} 立即失去该组织的全部访问权，历史工时与作者信息保留。`
                : `停用后 ${pending?.member.displayName ?? ''} 立即失去该组织访问权，可随时恢复；恢复不会自动恢复项目权限。`}
            </DialogDescription>
          </DialogHeader>
          {handoverNeeded && (
            <Alert>
              <AlertCircle />
              <AlertTitle>该成员在项目中仍有未完成任务或需求</AlertTitle>
              <AlertDescription>
                继续将把这些事项改为未分配（不改状态、不删记录）。也可以先到对应项目处理交接后再操作。
              </AlertDescription>
            </Alert>
          )}
          {message && (
            <Alert variant="destructive">
              <AlertDescription>{message}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setPending(null);
                setHandoverNeeded(false);
              }}
              disabled={stateMutation.isPending}
            >
              取消
            </Button>
            <Button
              type="button"
              variant={handoverNeeded ? 'destructive' : 'default'}
              disabled={stateMutation.isPending}
              onClick={() => {
                if (!pending) return;
                stateMutation.mutate({ ...pending, confirmUnassign: handoverNeeded });
              }}
            >
              {stateMutation.isPending
                ? '处理中…'
                : handoverNeeded
                  ? '解除分配并继续'
                  : pending?.action === 'remove'
                    ? '确认移除'
                    : '确认停用'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
