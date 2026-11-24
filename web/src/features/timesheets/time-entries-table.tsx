import { FeedbackDialog } from '@/components/common/error-dialog';
import { DataTable } from '@/components/common/data-table';
import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { TruncatedText } from '@/components/common/truncated-text';
import { ApiError } from '@/lib/api/client';
import { clientErrorCodes } from '@/lib/api/error-codes';
import { useSession } from '@/lib/auth/session';
import { deleteTimeEntry } from './api';
import { canEditEntry, displayHours } from './calendar';
import { entriesQuery, invalidateTime, taskEntriesAllQuery } from './queries';
import { TimeEntryDialog } from './time-entry-dialog';
import { TimeError, TimeLoading } from './time-feedback';
import type { DateRange, TimeEntry, TimePolicy } from './schemas';

/**
 * 工时逐条明细。查询、游标分页、编辑与删除都在这里维护；
 * 外层卡片、说明和新建入口由调用方决定。
 */
export function TimeEntriesTable({
  tenantId,
  projectId,
  policy,
  range,
  taskId,
  userId,
  mode = 'paged',
  fitContent = false,
  showEmptyCreate = false,
}: {
  tenantId: string;
  projectId: string;
  policy: TimePolicy;
  range: DateRange;
  taskId?: string | null;
  userId?: string;
  /** `all` loads every page for a fixed scope and hides the pager (task detail). */
  mode?: 'paged' | 'all';
  /** 项目工时页的明细页签占用剩余高度，超出后在表格内滚动。 */
  fitContent?: boolean;
  /** 空态提供记录入口；带卡片外壳的面板不再重复展示。 */
  showEmptyCreate?: boolean;
}) {
  const session = useSession();
  const queryClient = useQueryClient();
  const [cursor, setCursor] = useState<string | undefined>();
  const [previous, setPrevious] = useState<(string | undefined)[]>([]);
  const [deleting, setDeleting] = useState<TimeEntry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resultUnknown, setResultUnknown] = useState(false);
  const [busy, setBusy] = useState(false);
  const deleteRequest = useRef<{ key: string; entryId: string } | null>(null);
  const lock = useRef(false);
  const taskDetail = mode === 'all';
  const filter = {
    ...range,
    userId,
    ...(taskId === null ? { nonTask: 'true' as const } : taskId ? { taskId } : {}),
  };
  const query = useQuery({
    ...entriesQuery(tenantId, projectId, { ...filter, cursor, limit: 20 }),
    enabled: mode === 'paged',
  });
  const all = useInfiniteQuery({
    ...taskEntriesAllQuery(tenantId, projectId, filter),
    enabled: mode === 'all',
  });
  const { hasNextPage, isFetchingNextPage, fetchNextPage, isError } = all;
  useEffect(() => {
    if (mode === 'all' && hasNextPage && !isFetchingNextPage && !isError) void fetchNextPage();
  }, [mode, hasNextPage, isFetchingNextPage, fetchNextPage, isError]);
  const entries =
    mode === 'all'
      ? (all.data?.pages.flatMap((page) => page.items) ?? [])
      : (query.data?.items ?? []);
  const pending = mode === 'all' ? all.isPending : query.isPending;
  const failed = mode === 'all' ? all.isError : query.isError;
  const failure = mode === 'all' ? all.error : query.error;
  const retry = () => (mode === 'all' ? void all.refetch() : void query.refetch());
  async function remove(): Promise<void> {
    if (!deleting || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    setResultUnknown(false);
    const key =
      deleteRequest.current?.entryId === deleting.id
        ? deleteRequest.current.key
        : crypto.randomUUID();
    deleteRequest.current = { key, entryId: deleting.id };
    try {
      await deleteTimeEntry(tenantId, projectId, deleting.id, deleting.version, key);
      setDeleting(null);
      deleteRequest.current = null;
      await invalidateTime(queryClient, tenantId, projectId);
    } catch (cause) {
      setResultUnknown(
        !(cause instanceof ApiError) || cause.code === clientErrorCodes.NETWORK_ERROR,
      );
      if (cause instanceof ApiError && cause.code !== clientErrorCodes.NETWORK_ERROR)
        deleteRequest.current = null;
      setError(
        cause instanceof ApiError ? cause.message : '删除结果尚未确定，请刷新核对或用原请求重试。',
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  if (pending && !taskDetail) return <TimeLoading />;
  const accessLost = failure instanceof ApiError && [401, 403, 404].includes(failure.status ?? 0);
  if (failed && (!entries.length || accessLost)) return <TimeError error={failure} retry={retry} />;
  if (!entries.length && !taskDetail)
    return (
      <Empty className="min-h-52 flex-none rounded-xl border bg-card">
        <EmptyHeader>
          <EmptyTitle>暂无工时记录</EmptyTitle>
          <EmptyDescription>
            可记录任务投入或项目级非任务投入，记录后会出现在这里。
          </EmptyDescription>
        </EmptyHeader>
        {showEmptyCreate && (
          <TimeEntryDialog
            tenantId={tenantId}
            projectId={projectId}
            policy={policy}
            fixedTask={taskId}
            recordUserId={policy.canManage ? userId : undefined}
            date={range.endDate > policy.today ? policy.today : range.endDate}
          />
        )}
      </Empty>
    );
  return (
    <>
      {failed && (
        <TimeError
          error={failure}
          retry={
            mode === 'all'
              ? () => void (all.isFetchNextPageError ? all.fetchNextPage() : all.refetch())
              : retry
          }
        />
      )}
      <DataTable
        label="工时记录"
        showHeading={false}
        showFooter={mode === 'paged'}
        footer={
          <>
            <p aria-live="polite">共 {query.data?.total ?? 0} 条</p>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={!previous.length}
                onClick={() => {
                  setCursor(previous.at(-1));
                  setPrevious(previous.slice(0, -1));
                }}
              >
                上一页
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={!query.data?.pageInfo.hasMore}
                onClick={() => {
                  setPrevious([...previous, cursor]);
                  setCursor(query.data?.pageInfo.nextCursor ?? undefined);
                }}
              >
                下一页
              </Button>
            </div>
          </>
        }
        columns={[
          {
            id: 'date',
            header: '日期',
            size: 112,
            cell: ({ row }) => <>{row.original.workDate}</>,
          },
          {
            id: 'user',
            header: '记录人',
            size: 130,
            cell: ({ row }) => <>{row.original.user.displayName}</>,
          },
          {
            id: 'hours',
            header: '实际投入',
            size: 100,
            cell: ({ row }) => <>{displayHours(row.original.hours)}h</>,
          },
          {
            id: 'note',
            header: '工作内容',
            size: 360,
            cell: ({ row }) => {
              const entry = row.original;
              const editable = canEditEntry(entry, policy, session.user?.id);
              return (
                <div className="w-full min-w-0">
                  {entry.note ? (
                    <TruncatedText text={entry.note} className="w-full text-sm" />
                  ) : (
                    <p className="text-sm text-muted-foreground">—</p>
                  )}
                  {!editable && (
                    <span className="mt-1 block text-xs whitespace-normal text-muted-foreground">
                      {policy.projectArchived ? '项目归档，只读' : '仅本人窗口内或管理者可维护'}
                    </span>
                  )}
                </div>
              );
            },
          },
          {
            id: 'actions',
            header: '操作',
            size: taskDetail ? 88 : 128,
            cell: ({ row }) => {
              const entry = row.original;
              const editable = canEditEntry(entry, policy, session.user?.id);
              const startDelete = () => {
                setDeleting(entry);
                setError(null);
              };
              const edit = (
                <TimeEntryDialog
                  tenantId={tenantId}
                  projectId={projectId}
                  policy={policy}
                  entry={entry}
                  fixedTask={taskId}
                  disabled={!editable}
                  triggerVariant={taskDetail ? 'icon' : 'link'}
                />
              );
              if (taskDetail)
                return (
                  <div className="flex items-center gap-1">
                    {edit}
                    <Tooltip>
                      <TooltipTrigger render={<span className="inline-flex" />}>
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                          aria-label="删除工时"
                          disabled={!editable}
                          onClick={startDelete}
                        >
                          <Trash2 />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>删除工时</TooltipContent>
                    </Tooltip>
                  </div>
                );
              return (
                <div className="pointer-events-none flex shrink-0 items-center gap-3 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100">
                  {edit}
                  <Button
                    size="sm"
                    variant="link"
                    className="h-auto px-0 text-destructive"
                    disabled={!editable}
                    onClick={startDelete}
                  >
                    删除
                  </Button>
                </div>
              );
            },
          },
        ]}
        data={entries}
        isLoading={pending}
        emptyState="暂无工时记录"
        getRowId={(entry) => String(entry.id) + ':' + entry.version}
        resetKey={JSON.stringify([tenantId, projectId, taskId, userId, range])}
        storageKey="aiflow:time-entries:columns"
        growColumnId="note"
        fitContent={fitContent}
        maxVisibleRows={fitContent ? undefined : 8}
        rowHeight={taskDetail ? 44 : 56}
        bordered
      />
      <Dialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setDeleting(null);
            deleteRequest.current = null;
            setError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除这条工时记录？</DialogTitle>
            <DialogDescription>
              将移除 {deleting?.workDate} 的 {deleting?.hours}
              h，更新当前合计，不改写历史关闭快照。
            </DialogDescription>
          </DialogHeader>
          {error && (
            <FeedbackDialog
              type={resultUnknown ? 'warning' : 'error'}
              title={resultUnknown ? '删除结果尚未确认' : '删除未完成'}
              eventKey={error}
              message={error}
              onClose={() => setError(null)}
            />
          )}
          <DialogFooter>
            <Button variant="secondary" disabled={busy} onClick={() => setDeleting(null)}>
              取消
            </Button>
            <Button variant="destructive" disabled={busy} onClick={() => void remove()}>
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
