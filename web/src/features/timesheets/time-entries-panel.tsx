import { DataTable, DataTableValue } from '@/components/common/data-table';
import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from '@/components/ui/empty';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ApiError } from '@/lib/api/client';
import { clientErrorCodes } from '@/lib/api/error-codes';
import { useSession } from '@/lib/auth/session';
import { deleteTimeEntry } from './api';
import { canEditEntry, displayHours } from './calendar';
import { entriesQuery, invalidateTime, taskEntriesAllQuery } from './queries';
import { TimeEntryDialog } from './time-entry-dialog';
import { TimeError, TimeLoading } from './time-feedback';
import type { DateRange, TimeEntry, TimePolicy } from './schemas';

export function TimeEntriesPanel({
  tenantId,
  projectId,
  policy,
  range,
  taskId,
  userId,
  mode = 'paged',
}: {
  tenantId: string;
  projectId: string;
  policy: TimePolicy;
  range: DateRange;
  taskId?: string | null;
  userId?: string;
  /** `all` loads every page for a fixed scope and hides the pager (task detail). */
  mode?: 'paged' | 'all';
}) {
  const session = useSession(),
    queryClient = useQueryClient();
  const [cursor, setCursor] = useState<string | undefined>();
  const [previous, setPrevious] = useState<(string | undefined)[]>([]);
  const [deleting, setDeleting] = useState<TimeEntry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const deleteRequest = useRef<{ key: string; entryId: string } | null>(null);
  const lock = useRef(false);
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
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = all;
  useEffect(() => {
    if (mode === 'all' && hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [mode, hasNextPage, isFetchingNextPage, fetchNextPage]);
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
  return (
    <Card>
      <CardHeader className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <CardTitle>工时明细</CardTitle>
          {mode === 'paged' && (
            <CardDescription>
              {`${range.startDate} 至 ${range.endDate} · ${userId ? '本人/所选成员明细' : '项目授权明细'}`}
            </CardDescription>
          )}
        </div>
        <TimeEntryDialog
          tenantId={tenantId}
          projectId={projectId}
          policy={policy}
          fixedTask={taskId}
          recordUserId={policy.canManage ? userId : undefined}
          date={range.endDate > policy.today ? policy.today : range.endDate}
        />
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {policy.projectArchived && (
          <Alert>
            <AlertTitle>项目已归档</AlertTitle>
            <AlertDescription>已有记录可查看，恢复项目后才可维护。</AlertDescription>
          </Alert>
        )}
        {pending ? (
          <TimeLoading />
        ) : failed ? (
          <TimeError error={failure} retry={retry} />
        ) : (
          <>
            {entries.length ? (
              mode === 'all' ? (
                <Table aria-label="工时记录" className="table-fixed">
                  <TableHeader className="bg-muted/50">
                    <TableRow>
                      <TableHead className="w-28">日期</TableHead>
                      <TableHead className="w-28">记录人</TableHead>
                      <TableHead className="w-20">实际投入</TableHead>
                      <TableHead>工作内容</TableHead>
                      <TableHead className="w-24">操作</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {entries.map((entry) => {
                      const editable = canEditEntry(entry, policy, session.user?.id);
                      return (
                        <TableRow key={`${entry.id}:${entry.version}`} className="group">
                          <TableCell className="py-3 text-xs tabular-nums">
                            {entry.workDate}
                          </TableCell>
                          <TableCell className="whitespace-normal break-words">
                            {entry.user.displayName}
                          </TableCell>
                          <TableCell className="font-medium tabular-nums">
                            {displayHours(entry.hours)}h
                          </TableCell>
                          <TableCell className="min-w-0">
                            {entry.note ? (
                              <Tooltip>
                                <TooltipTrigger
                                  render={
                                    <button
                                      type="button"
                                      className="block w-full truncate text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    />
                                  }
                                >
                                  {entry.note}
                                </TooltipTrigger>
                                <TooltipContent className="max-h-64 max-w-md overflow-y-auto whitespace-pre-wrap break-words">
                                  {entry.note}
                                </TooltipContent>
                              </Tooltip>
                            ) : (
                              <p className="text-sm text-muted-foreground">—</p>
                            )}
                            {!editable && (
                              <span className="mt-1 block whitespace-normal text-xs text-muted-foreground">
                                {policy.projectArchived
                                  ? '项目归档，只读'
                                  : '仅本人窗口内或管理者可维护'}
                              </span>
                            )}
                          </TableCell>
                          <TableCell>
                            <div className="pointer-events-none flex shrink-0 items-center gap-3 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100">
                              <TimeEntryDialog
                                tenantId={tenantId}
                                projectId={projectId}
                                policy={policy}
                                entry={entry}
                                fixedTask={taskId}
                                disabled={!editable}
                                triggerVariant="link"
                              />
                              <Button
                                size="sm"
                                variant="link"
                                className="h-auto px-0 text-destructive"
                                disabled={!editable}
                                onClick={() => {
                                  setDeleting(entry);
                                  setError(null);
                                }}
                              >
                                删除
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              ) : (
                <div className="overflow-x-auto">
                  <DataTable
                    label="工时记录"
                    showHeading={mode === 'paged'}
                    columns={[
                      {
                        id: 'date',
                        enableHiding: false,
                        header: '日期',
                        size: 110,
                        accessorFn: (row) => row.cells[0],
                        cell: DataTableValue,
                      },
                      {
                        id: 'user',
                        header: '记录人',
                        size: 150,
                        accessorFn: (row) => row.cells[1],
                        cell: DataTableValue,
                      },
                      {
                        id: 'hours',
                        header: '实际投入',
                        size: 110,
                        accessorFn: (row) => row.cells[2],
                        cell: DataTableValue,
                      },
                      {
                        id: 'note',
                        header: '说明',
                        size: 170,
                        accessorFn: (row) => row.cells[3],
                        cell: DataTableValue,
                      },
                      {
                        id: 'actions',
                        header: '操作',
                        size: 150,
                        accessorFn: (row) => row.cells[4],
                        cell: DataTableValue,
                      },
                    ]}
                    data={entries.map((entry) => {
                      const editable = canEditEntry(entry, policy, session.user?.id);
                      return {
                        id: String(`${entry.id}:${entry.version}`),
                        cells: [
                          <div className="min-w-0 whitespace-normal break-words">
                            {entry.workDate}
                          </div>,
                          <div className="min-w-0 whitespace-normal break-words">
                            <div>{entry.user.displayName}</div>
                            <div className="text-xs text-muted-foreground">
                              {entry.taskId ? '任务工时' : '非任务工时'}
                            </div>
                          </div>,
                          <div className="min-w-0 whitespace-normal break-words">
                            {displayHours(entry.hours)}h
                          </div>,
                          <div className="min-w-0 whitespace-normal break-words">
                            {entry.note ?? '—'}
                          </div>,
                          <div className="min-w-0 whitespace-normal break-words">
                            <div className="flex gap-2">
                              <TimeEntryDialog
                                tenantId={tenantId}
                                projectId={projectId}
                                policy={policy}
                                entry={entry}
                                fixedTask={taskId}
                                disabled={!editable}
                              />
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={!editable}
                                onClick={() => {
                                  setDeleting(entry);
                                  setError(null);
                                }}
                              >
                                删除
                              </Button>
                            </div>
                            {!editable && (
                              <span className="text-xs text-muted-foreground">
                                {policy.projectArchived
                                  ? '项目归档，只读'
                                  : '仅本人窗口内或管理者可维护'}
                              </span>
                            )}
                          </div>,
                        ],
                      };
                    })}
                    getRowId={(row) => row.id}
                    resetKey="工时记录"
                    storageKey="krflow:table:time-entries-panel.tsx:0"
                    growColumnId="note"
                    bordered
                    rowHeight={76}
                    className="h-80 flex-none"
                  />
                </div>
              )
            ) : (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>暂无工时记录</EmptyTitle>
                  <EmptyDescription>可记录任务投入或项目级非任务投入。</EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
            {mode === 'paged' && (
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-muted-foreground">共 {query.data?.total ?? 0} 条</span>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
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
                    variant="outline"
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
              </div>
            )}
          </>
        )}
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
              <Alert variant="destructive">
                <AlertTitle>删除未完成</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <Button variant="outline" disabled={busy} onClick={() => setDeleting(null)}>
                取消
              </Button>
              <Button variant="destructive" disabled={busy} onClick={() => void remove()}>
                确认删除
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
