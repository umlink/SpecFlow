import { FeedbackDialog } from '@/components/common/error-dialog';
import { projectMemberIdsQuery } from './queries';
import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, UserPlus } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { DataTable } from '@/components/common/data-table';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { ApiError } from '@/lib/api/client';
import { clientErrorCodes, serverErrorCodes } from '@/lib/api/error-codes';
import {
  addProjectMember,
  removeProjectMember,
  transferProjectLeader,
  updateProjectMemberRole,
} from './api';
import { joinedLabel, memberRoleLabels } from './format';
import { projectMembersQuery, invalidateProjectScope, projectAddCandidatesQuery } from './queries';
import type { ProjectMember } from './schemas';

const PAGE_SIZE = 20;
type PendingAction = { userId: string; displayName: string };
type RoleAction = PendingAction & { role: 'admin' | 'member'; version: number };
/** Same lifecycle as project creation: keep the key while the result is undetermined. */
function useIdempotencyKey(): { current: () => string; settled: () => void } {
  const ref = useRef<string | null>(null);
  return {
    current: () => (ref.current ??= crypto.randomUUID()),
    settled: () => {
      ref.current = null;
    },
  };
}
function ActionError({ message }: { message: string | null }) {
  if (!message) return null;
  return <FeedbackDialog title="操作未完成" eventKey={message} message={message} />;
}
function failureMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}
function AddMemberDialog({
  tenantId,
  projectId,
  existingUserIds,
  open,
  onOpenChange,
}: {
  tenantId: string;
  projectId: string;
  existingUserIds: string[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [keyword, setKeyword] = useState('');
  const [selected, setSelected] = useState<ProjectMember | null>(null);
  const [error, setError] = useState<string | null>(null);
  const idempotency = useIdempotencyKey();
  const queryClient = useQueryClient();
  const query = useQuery(projectAddCandidatesQuery(tenantId, projectId, open));
  const memberships = useQuery(projectMemberIdsQuery(tenantId, projectId, open));
  const mutation = useMutation({
    mutationFn: (userId: string) =>
      addProjectMember(tenantId, projectId, userId, idempotency.current()),
  });
  const joined = new Set([...existingUserIds, ...(memberships.data ?? [])]);
  const keywordValue = keyword.trim();
  const candidates = (memberships.isSuccess ? (query.data ?? []) : []).filter(
    (item) =>
      !joined.has(item.userId) && (!keywordValue || item.displayName.includes(keywordValue)),
  );
  function changeOpen(next: boolean): void {
    if (!next && mutation.isPending) return;
    onOpenChange(next);
    if (!next) {
      setKeyword('');
      setSelected(null);
      setError(null);
      idempotency.settled();
    }
  }
  async function submit(): Promise<void> {
    if (!selected || mutation.isPending) return;
    setError(null);
    try {
      await mutation.mutateAsync(selected.userId);
      idempotency.settled();
      await invalidateProjectScope(queryClient, tenantId, projectId);
      changeOpen(false);
    } catch (cause) {
      if (!(cause instanceof ApiError)) {
        setError('添加成员未完成，请重试。');
        return;
      }
      if (cause.code !== clientErrorCodes.NETWORK_ERROR) idempotency.settled();
      if (cause.code === serverErrorCodes.ALREADY_MEMBER) {
        setError('该成员已在项目中。');
        return;
      }
      setError(cause.message || '添加成员未完成，请重试。');
    }
  }
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>添加项目成员</DialogTitle>
          <DialogDescription>候选成员来自当前组织的在册成员。</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <Input
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="搜索姓名"
            aria-label="搜索候选成员"
          />
          {query.isPending || memberships.isPending ? (
            <p className="py-4 text-center text-sm text-muted-foreground">正在加载候选成员…</p>
          ) : query.isError || memberships.isError ? (
            <>
              <FeedbackDialog
                title="候选成员加载失败"
                eventKey={query.error ?? memberships.error}
                message={
                  query.error instanceof ApiError && query.error.status === 403
                    ? '当前账号无项目成员管理权限。'
                    : '请重新加载候选成员。'
                }
              />
              <Button
                variant="secondary"
                onClick={() => {
                  void query.refetch();
                  void memberships.refetch();
                }}
              >
                重新加载
              </Button>
            </>
          ) : candidates.length ? (
            <ul className="flex max-h-64 list-none flex-col divide-y divide-border overflow-y-auto p-0">
              {candidates.map((item) => (
                <li key={item.userId}>
                  <button
                    type="button"
                    aria-pressed={selected?.userId === item.userId}
                    className={`flex w-full items-center justify-between gap-3 px-2 py-2.5 text-left text-sm transition-colors ${
                      selected?.userId === item.userId ? 'bg-accent' : 'hover:bg-accent/60'
                    }`}
                    onClick={() => setSelected(item)}
                  >
                    <span className="truncate">{item.displayName}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {memberRoleLabels[item.role] ?? item.role}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-4 text-center text-sm text-muted-foreground">
              {keywordValue ? '没有匹配的候选成员。' : '当前组织成员均已加入项目。'}
            </p>
          )}
          <ActionError message={error} />
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={mutation.isPending}
              onClick={() => changeOpen(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              disabled={!selected || mutation.isPending}
              onClick={() => void submit()}
            >
              {mutation.isPending && <Spinner data-icon="inline-start" />}
              添加成员
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
function RemoveMemberDialog({
  tenantId,
  projectId,
  target,
  onOpenChange,
}: {
  tenantId: string;
  projectId: string;
  target: PendingAction | null;
  onOpenChange: (open: boolean) => void;
}) {
  const [unassignConflict, setUnassignConflict] = useState<ApiError | null>(null);
  const [unassignConfirmOpen, setUnassignConfirmOpen] = useState(false);
  const confirmUnassign = unassignConflict !== null;
  const [error, setError] = useState<string | null>(null);
  const idempotency = useIdempotencyKey();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (input: { userId: string; confirmUnassign: boolean }) =>
      removeProjectMember(
        tenantId,
        projectId,
        input.userId,
        input.confirmUnassign,
        idempotency.current(),
      ),
  });
  function changeOpen(next: boolean): void {
    if (!next && mutation.isPending) return;
    onOpenChange(next);
    if (!next) {
      setUnassignConflict(null);
      setUnassignConfirmOpen(false);
      setError(null);
      idempotency.settled();
    }
  }
  async function submit(nextConfirm: boolean): Promise<void> {
    if (!target || mutation.isPending) return;
    setError(null);
    try {
      await mutation.mutateAsync({ userId: target.userId, confirmUnassign: nextConfirm });
      setUnassignConfirmOpen(false);
      idempotency.settled();
      await invalidateProjectScope(queryClient, tenantId, projectId);
      changeOpen(false);
    } catch (cause) {
      setUnassignConfirmOpen(false);
      if (!(cause instanceof ApiError)) {
        setError('移除成员未完成，请重试。');
        return;
      }
      if (cause.code !== clientErrorCodes.NETWORK_ERROR) idempotency.settled();
      if (cause.code === serverErrorCodes.STATE_CONFLICT && !nextConfirm) {
        setUnassignConflict(cause);
        setUnassignConfirmOpen(true);
        return;
      }
      setError(failureMessage(cause, '移除成员未完成，请重试。'));
    }
  }
  return (
    <Dialog open={Boolean(target)} onOpenChange={changeOpen}>
      {target && (
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>移除项目成员</DialogTitle>
            <DialogDescription>
              确定将 {target.displayName} 移出项目？历史记录与工时保留，移除后无法再访问项目内容。
            </DialogDescription>
          </DialogHeader>
          {unassignConfirmOpen && (
            <FeedbackDialog
              type="confirm"
              title="该成员还有未完成的需求或任务"
              eventKey={unassignConflict}
              message="确认移除后，这些事项将改为未分配，可稍后重新指派。"
              destructive
              confirmLabel="确认未分配并移除"
              pending={mutation.isPending}
              onConfirm={() => void submit(true)}
              onClose={() => setUnassignConfirmOpen(false)}
            />
          )}
          <ActionError message={error} />
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={mutation.isPending}
              onClick={() => changeOpen(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              variant={confirmUnassign ? 'destructive' : 'outline'}
              disabled={mutation.isPending}
              onClick={() => {
                if (confirmUnassign) {
                  setError(null);
                  setUnassignConfirmOpen(true);
                  return;
                }
                void submit(false);
              }}
            >
              {mutation.isPending && <Spinner data-icon="inline-start" />}
              {confirmUnassign ? '确认未分配并移除' : '移除成员'}
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}
function MemberRoleDialog({
  tenantId,
  projectId,
  target,
  onOpenChange,
}: {
  tenantId: string;
  projectId: string;
  target: RoleAction;
  onOpenChange: (open: boolean) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const idempotency = useIdempotencyKey();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () =>
      updateProjectMemberRole(
        tenantId,
        projectId,
        target.userId,
        target.role,
        target.version,
        idempotency.current(),
      ),
  });
  const title = target.role === 'admin' ? '设为管理员' : '取消管理员';
  function changeOpen(open: boolean): void {
    if (!open && mutation.isPending) return;
    onOpenChange(open);
  }
  async function submit(): Promise<void> {
    if (mutation.isPending || stale) return;
    setError(null);
    try {
      await mutation.mutateAsync();
      idempotency.settled();
      await invalidateProjectScope(queryClient, tenantId, projectId);
      onOpenChange(false);
    } catch (cause) {
      if (!(cause instanceof ApiError) || cause.code !== clientErrorCodes.NETWORK_ERROR)
        idempotency.settled();
      const conflict =
        cause instanceof ApiError && cause.code === serverErrorCodes.VERSION_CONFLICT;
      setStale(conflict);
      setError(
        conflict
          ? '项目或成员角色已被更新，请刷新后重新选择。'
          : failureMessage(cause, '角色修改未完成，请重试。'),
      );
      if (cause instanceof ApiError && [401, 403, 404].includes(cause.status ?? 0))
        await invalidateProjectScope(queryClient, tenantId, projectId);
    }
  }
  return (
    <Dialog open onOpenChange={changeOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {target.role === 'admin'
              ? `将 ${target.displayName} 设为项目管理员？可维护项目设置、普通成员及项目业务，包括全部成员工时；不能任免管理员、交接负责人或归档恢复项目。`
              : `取消 ${target.displayName} 的管理员身份？该成员保留项目访问与普通成员权限。`}
          </DialogDescription>
        </DialogHeader>
        <ActionError message={error} />
        <DialogFooter>
          <Button
            variant="secondary"
            disabled={mutation.isPending}
            onClick={() => changeOpen(false)}
          >
            取消
          </Button>
          {stale ? (
            <Button
              onClick={() => {
                void invalidateProjectScope(queryClient, tenantId, projectId).then(() =>
                  onOpenChange(false),
                );
              }}
            >
              刷新成员列表
            </Button>
          ) : (
            <Button disabled={mutation.isPending} onClick={() => void submit()}>
              {mutation.isPending && <Spinner data-icon="inline-start" />}
              确认{title}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TransferLeaderDialog({
  tenantId,
  projectId,
  target,
  version,
  currentLeaderName,
  onOpenChange,
}: {
  tenantId: string;
  projectId: string;
  target: PendingAction | null;
  version: number;
  currentLeaderName: string;
  onOpenChange: (open: boolean) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const idempotency = useIdempotencyKey();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (input: { userId: string }) =>
      transferProjectLeader(tenantId, projectId, input.userId, version, idempotency.current()),
  });
  function changeOpen(next: boolean): void {
    if (!next && mutation.isPending) return;
    onOpenChange(next);
    if (!next) {
      setError(null);
      idempotency.settled();
    }
  }
  async function submit(): Promise<void> {
    if (!target || mutation.isPending) return;
    setError(null);
    try {
      await mutation.mutateAsync({ userId: target.userId });
      idempotency.settled();
      await invalidateProjectScope(queryClient, tenantId, projectId);
      changeOpen(false);
    } catch (cause) {
      if (!(cause instanceof ApiError)) {
        setError('负责人交接未完成，请重试。');
        return;
      }
      if (cause.code !== clientErrorCodes.NETWORK_ERROR) idempotency.settled();
      setError(failureMessage(cause, '负责人交接未完成，请重试。'));
    }
  }
  return (
    <Dialog open={Boolean(target)} onOpenChange={changeOpen}>
      {target && (
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>交接负责人</DialogTitle>
            <DialogDescription>
              将项目负责人交给 {target.displayName}？{currentLeaderName} 将成为普通成员。
            </DialogDescription>
          </DialogHeader>
          <ActionError message={error} />
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={mutation.isPending}
              onClick={() => changeOpen(false)}
            >
              取消
            </Button>
            <Button type="button" disabled={mutation.isPending} onClick={() => void submit()}>
              {mutation.isPending && <Spinner data-icon="inline-start" />}
              确认交接
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}
export function ProjectMembersCard({
  tenantId,
  projectId,
  leaderId,
  leaderName,
  version,
  canGovern,
}: {
  tenantId: string;
  projectId: string;
  leaderId: string;
  leaderName: string;
  version: number;
  canGovern: boolean;
}) {
  const [keyword, setKeyword] = useState('');
  const [applied, setApplied] = useState('');
  const [offset, setOffset] = useState(0);
  const [addOpen, setAddOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<PendingAction | null>(null);
  const [transferTarget, setTransferTarget] = useState<PendingAction | null>(null);
  const [roleTarget, setRoleTarget] = useState<RoleAction | null>(null);
  const query = useQuery(projectMembersQuery(tenantId, projectId, applied, offset, PAGE_SIZE));
  function search(next: string): void {
    setApplied(next);
    setOffset(0);
  }
  return (
    <Card variant="section" className="border-b-0">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle>项目成员</CardTitle>
            <CardDescription>
              成员可访问项目内容；移除前需先交接负责人或确认未完成事项。
            </CardDescription>
          </div>
          <Button type="button" size="sm" onClick={() => setAddOpen(true)}>
            <UserPlus data-icon="inline-start" />
            添加成员
          </Button>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <form
          className="flex gap-2"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            search(keyword.trim());
          }}
        >
          <Input
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="搜索项目成员"
            aria-label="搜索项目成员"
          />
          <Button type="submit" size="sm" disabled={query.isFetching}>
            <Search data-icon="inline-start" />
            搜索
          </Button>
        </form>
        {query.isPending ? (
          <p
            role="status"
            aria-label="正在加载项目成员"
            className="py-4 text-center text-sm text-muted-foreground"
          >
            正在加载项目成员…
          </p>
        ) : query.isError ? (
          <>
            <FeedbackDialog
              title="成员列表加载失败"
              eventKey={query.error}
              message="请重新加载项目成员。"
            />
            <Button variant="secondary" onClick={() => void query.refetch()}>
              重新加载
            </Button>
          </>
        ) : (
          <DataTable
            label="项目成员"
            showHeading={false}
            showFooter={false}
            data={query.data.items}
            getRowId={(item) => item.userId}
            resetKey={`${tenantId}:${projectId}:${applied}:${offset}`}
            storageKey="aiflow.project-members"
            maxVisibleRows={10}
            growColumnId="member"
            columns={[
              {
                id: 'member',
                header: '成员',
                size: 220,
                cell: ({ row }) => (
                  <span className="block truncate" title={row.original.displayName}>
                    {row.original.displayName}
                  </span>
                ),
              },
              {
                id: 'role',
                header: '角色',
                size: 140,
                cell: ({ row }) => (
                  <Badge variant="secondary">
                    {row.original.userId === leaderId || row.original.role === 'leader'
                      ? memberRoleLabels.leader
                      : (memberRoleLabels[row.original.role] ?? row.original.role)}
                  </Badge>
                ),
              },
              {
                id: 'joined',
                header: '加入时间',
                size: 160,
                cell: ({ row }) => (
                  <span className="text-muted-foreground">
                    {joinedLabel(row.original.joinedAt)}
                  </span>
                ),
              },
              {
                id: 'actions',
                header: '操作',
                size: canGovern ? 320 : 100,
                cell: ({ row }) =>
                  row.original.userId === leaderId || row.original.role === 'leader' ? null : (
                    <div className="flex gap-1">
                      {canGovern && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setTransferTarget({
                              userId: row.original.userId,
                              displayName: row.original.displayName,
                            })
                          }
                        >
                          设为负责人
                        </Button>
                      )}
                      {canGovern &&
                        (row.original.role === 'admin' || row.original.role === 'member') && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              setRoleTarget({
                                userId: row.original.userId,
                                displayName: row.original.displayName,
                                role: row.original.role === 'admin' ? 'member' : 'admin',
                                version,
                              })
                            }
                          >
                            {row.original.role === 'admin' ? '取消管理员' : '设为管理员'}
                          </Button>
                        )}
                      {(canGovern || row.original.role === 'member') && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                          onClick={() =>
                            setRemoveTarget({
                              userId: row.original.userId,
                              displayName: row.original.displayName,
                            })
                          }
                        >
                          移除
                        </Button>
                      )}
                    </div>
                  ),
              },
            ]}
          />
        )}
      </CardContent>
      {query.isSuccess && query.data.total > PAGE_SIZE && (
        <CardFooter className="justify-between gap-3 border-t-0">
          <span className="text-xs text-muted-foreground" aria-live="polite">
            第 {query.data.offset + 1}–{query.data.offset + query.data.items.length} 个 · 共{' '}
            {query.data.total} 名成员
          </span>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={offset === 0 || query.isFetching}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            >
              上一页
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={offset + query.data.items.length >= query.data.total || query.isFetching}
              onClick={() => setOffset(offset + PAGE_SIZE)}
            >
              下一页
            </Button>
          </div>
        </CardFooter>
      )}
      <AddMemberDialog
        tenantId={tenantId}
        projectId={projectId}
        existingUserIds={
          query.isSuccess
            ? [
                leaderId,
                ...query.data.items
                  .filter((item) => item.status === 'active')
                  .map((item) => item.userId),
              ]
            : [leaderId]
        }
        open={addOpen}
        onOpenChange={setAddOpen}
      />
      <RemoveMemberDialog
        tenantId={tenantId}
        projectId={projectId}
        target={removeTarget}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null);
        }}
      />
      {canGovern && roleTarget && (
        <MemberRoleDialog
          key={`${roleTarget.userId}:${roleTarget.role}:${roleTarget.version}`}
          tenantId={tenantId}
          projectId={projectId}
          target={roleTarget}
          onOpenChange={(open) => {
            if (!open) setRoleTarget(null);
          }}
        />
      )}
      {canGovern && (
        <TransferLeaderDialog
          tenantId={tenantId}
          projectId={projectId}
          target={transferTarget}
          version={version}
          currentLeaderName={leaderName}
          onOpenChange={(open) => {
            if (!open) setTransferTarget(null);
          }}
        />
      )}
    </Card>
  );
}
