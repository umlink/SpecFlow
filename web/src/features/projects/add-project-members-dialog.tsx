import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DataTable } from '@/components/common/data-table';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { TruncatedText } from '@/components/common/truncated-text';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ApiError, isReadAccessFailure, isWriteOutcomeUnknown } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { addProjectMember } from './api';
import { joinedLabel } from './format';
import {
  invalidateProjectScope,
  projectAddCandidatesQuery,
  projectMemberIdsQuery,
} from './queries';
import type { ProjectMember } from './schemas';

const PAGE_SIZE = 8;

type AddResult = {
  completed: string[];
  added: number;
  failures: { userId: string; name: string; message: string }[];
  outcomeUnknown: boolean;
  unattempted: number;
};

export function AddProjectMembersDialog({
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
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState(() => new Set<string>());
  const [completed, setCompleted] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<AddResult | null>(null);
  const requestKeys = useRef(new Map<string, string>());
  const queryClient = useQueryClient();
  const roster = useQuery(projectAddCandidatesQuery(tenantId, projectId, open));
  const memberships = useQuery(projectMemberIdsQuery(tenantId, projectId, open));
  const loadError = roster.error ?? memberships.error;
  const loading = roster.isPending || memberships.isPending;
  const joined = new Set([...existingUserIds, ...(memberships.data ?? []), ...completed]);
  const candidates =
    roster.isSuccess && memberships.isSuccess
      ? roster.data.filter((member) => !joined.has(member.userId))
      : [];
  const selection = candidates.filter((member) => selected.has(member.userId));
  const search = keyword.trim().toLocaleLowerCase();
  const matching = candidates.filter((member) =>
    member.displayName.toLocaleLowerCase().includes(search),
  );
  const lastPage = Math.max(0, Math.ceil(matching.length / PAGE_SIZE) - 1);
  const currentPage = Math.min(page, lastPage);
  const visible = matching.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const selectedOnPage = visible.filter((member) => selected.has(member.userId)).length;

  const mutation = useMutation({
    mutationFn: async (members: ProjectMember[]): Promise<AddResult> => {
      const result: AddResult = {
        completed: [],
        added: 0,
        failures: [],
        outcomeUnknown: false,
        unattempted: 0,
      };
      for (const [index, member] of members.entries()) {
        const userId = member.userId;
        const key = requestKeys.current.get(userId) ?? crypto.randomUUID();
        requestKeys.current.set(userId, key);
        try {
          await addProjectMember(tenantId, projectId, userId, key);
          result.added += 1;
        } catch (cause) {
          if (!(cause instanceof ApiError && cause.code === serverErrorCodes.ALREADY_MEMBER)) {
            const outcomeUnknown = isWriteOutcomeUnknown(cause);
            if (!outcomeUnknown) requestKeys.current.delete(userId);
            result.failures.push({
              userId,
              name: member.displayName,
              message: outcomeUnknown
                ? '结果待确认，可再次提交核对。'
                : (cause instanceof ApiError && cause.message) || '添加未完成。',
            });
            if (outcomeUnknown || isReadAccessFailure(cause)) {
              result.outcomeUnknown = outcomeUnknown;
              result.unattempted = members.length - index - 1;
              break;
            }
            continue;
          }
        }
        requestKeys.current.delete(userId);
        result.completed.push(userId);
      }
      return result;
    },
  });

  function updateSelection(userIds: string[], checked: boolean) {
    setSelected((previous) => {
      const next = new Set(previous);
      for (const userId of userIds) {
        if (checked) next.add(userId);
        else next.delete(userId);
      }
      return next;
    });
  }

  function close() {
    requestKeys.current.clear();
    setKeyword('');
    setPage(0);
    setSelected(new Set());
    setCompleted([]);
    setFeedback(null);
    onOpenChange(false);
  }

  async function submit() {
    if (mutation.isPending || !selection.length) return;
    setFeedback(null);
    const result = await mutation.mutateAsync(selection);
    if (result.completed.length) {
      setCompleted((previous) => [...previous, ...result.completed]);
      updateSelection(result.completed, false);
    }
    if (result.failures.length) setFeedback(result);
    else close();
    void invalidateProjectScope(queryClient, tenantId, projectId);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !mutation.isPending && close()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>添加项目成员</DialogTitle>
          <DialogDescription>可勾选多位组织成员，翻页或搜索时保留选择。</DialogDescription>
        </DialogHeader>
        <Input
          value={keyword}
          onChange={(event) => {
            setKeyword(event.target.value);
            setPage(0);
          }}
          placeholder="搜索姓名"
          aria-label="搜索候选成员"
          className="max-w-xs"
          disabled={mutation.isPending}
        />
        {loadError ? (
          <>
            <FeedbackDialog
              title="候选成员加载失败"
              eventKey={loadError}
              message={
                isReadAccessFailure(loadError)
                  ? '当前账号无法查看候选成员。'
                  : '请重新加载候选成员。'
              }
            />
            <Button
              type="button"
              variant="secondary"
              className="w-fit"
              onClick={() => {
                void roster.refetch();
                void memberships.refetch();
              }}
            >
              重新加载
            </Button>
          </>
        ) : (
          <DataTable
            label="候选成员"
            showHeading={false}
            showFooter={matching.length > PAGE_SIZE}
            isLoading={loading}
            data={visible}
            getRowId={(member) => member.userId}
            resetKey={`${tenantId}:${projectId}:${search}:${currentPage}`}
            maxVisibleRows={PAGE_SIZE}
            growColumnId="member"
            emptyState={search ? '没有匹配的候选成员。' : '当前组织暂无可添加成员。'}
            footer={
              <>
                <span aria-live="polite">共 {matching.length} 位候选成员</span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={currentPage === 0 || mutation.isPending}
                    onClick={() => setPage(currentPage - 1)}
                  >
                    上一页
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={currentPage === lastPage || mutation.isPending}
                    onClick={() => setPage(currentPage + 1)}
                  >
                    下一页
                  </Button>
                </div>
              </>
            }
            columns={[
              {
                id: 'select',
                size: 56,
                minSize: 56,
                maxSize: 56,
                enableResizing: false,
                header: () => (
                  <Checkbox
                    aria-label="选择本页候选成员"
                    checked={visible.length > 0 && selectedOnPage === visible.length}
                    indeterminate={selectedOnPage > 0 && selectedOnPage < visible.length}
                    disabled={!visible.length || mutation.isPending}
                    onCheckedChange={(checked) =>
                      updateSelection(
                        visible.map((member) => member.userId),
                        checked,
                      )
                    }
                  />
                ),
                cell: ({ row }) => (
                  <Checkbox
                    aria-label={`选择 ${row.original.displayName}`}
                    checked={selected.has(row.original.userId)}
                    disabled={mutation.isPending}
                    onCheckedChange={(checked) => updateSelection([row.original.userId], checked)}
                  />
                ),
              },
              {
                id: 'member',
                header: '姓名',
                cell: ({ row }) => <TruncatedText text={row.original.displayName} />,
              },
              {
                id: 'joined',
                header: '加入组织时间',
                size: 160,
                cell: ({ row }) => joinedLabel(row.original.joinedAt),
              },
            ]}
          />
        )}
        {feedback && (
          <FeedbackDialog
            eventKey={feedback}
            title="部分成员未完成添加"
            type={feedback.outcomeUnknown ? 'warning' : 'error'}
            message={
              <>
                <p>已添加 {feedback.added} 人。</p>
                {feedback.unattempted > 0 && <p>另有 {feedback.unattempted} 人尚未提交。</p>}
                <ul className="max-h-36 list-disc space-y-1 overflow-y-auto pl-4">
                  {feedback.failures.map((failure) => (
                    <li key={failure.userId}>
                      {failure.name}：{failure.message}
                    </li>
                  ))}
                </ul>
              </>
            }
          />
        )}
        <DialogFooter className="sm:items-center">
          <span aria-live="polite" className="text-xs text-muted-foreground sm:mr-auto">
            已选 {selection.length} 人
          </span>
          <Button type="button" variant="secondary" disabled={mutation.isPending} onClick={close}>
            取消
          </Button>
          <Button
            type="button"
            disabled={!selection.length}
            busy={mutation.isPending}
            busyLabel="添加中…"
            onClick={() => void submit()}
          >
            添加成员
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
