import { FeedbackDialog } from '@/components/common/error-dialog';
import { DataTable } from '@/components/common/data-table';
import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { RefreshCw, RotateCcw } from 'lucide-react';
import { QuerySubmitButton } from '@/components/common/query-submit-button';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { auditFiltersSchema } from '@/features/audit/schemas';
import type { AuditFilters } from '@/features/audit/schemas';
import { platformAuditQuery } from './queries';

const emptyFilters: AuditFilters = { action: '', startAt: '', endAt: '' };
function toIso(value: string): string {
  if (!value) return '';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString();
}
function timeLabel(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(value));
}

export function PlatformAuditPanel() {
  const [draft, setDraft] = useState<AuditFilters>(emptyFilters);
  const [filters, setFilters] = useState<AuditFilters>(emptyFilters);
  const [error, setError] = useState<string | null>(null);
  const query = useInfiniteQuery(platformAuditQuery(filters));
  const querying = query.isFetching && !query.isFetchingNextPage;
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
  const accessLost =
    query.error instanceof ApiError && [401, 403, 404].includes(query.error.status ?? 0);
  const total = query.data?.pages[0]?.total ?? rows.length;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        平台侧审计只记录组织生命周期、负责人邀请、账号恢复与平台配置，不包含任何组织内的业务内容；组织内的审计日志由各组织的
        Owner 与 Admin 查看。
      </p>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (querying) return;
          const parsed = auditFiltersSchema.safeParse(draft);
          if (!parsed.success) {
            setError(parsed.error.issues[0]?.message ?? '筛选条件无效');
            return;
          }
          setError(null);
          setFilters({
            action: parsed.data.action.trim(),
            startAt: toIso(parsed.data.startAt),
            endAt: toIso(parsed.data.endAt),
          });
        }}
      >
        <div className="flex flex-wrap items-end gap-3">
          <Field className="w-56">
            <FieldLabel htmlFor="platform-audit-action">动作</FieldLabel>
            <Input
              id="platform-audit-action"
              placeholder="例如 tenant.create"
              value={draft.action}
              onChange={(event) =>
                setDraft((previous) => ({ ...previous, action: event.target.value }))
              }
            />
          </Field>
          <Field className="w-56">
            <FieldLabel htmlFor="platform-audit-start">开始时间</FieldLabel>
            <Input
              id="platform-audit-start"
              type="datetime-local"
              value={draft.startAt}
              onChange={(event) =>
                setDraft((previous) => ({ ...previous, startAt: event.target.value }))
              }
            />
          </Field>
          <Field className="w-56">
            <FieldLabel htmlFor="platform-audit-end">结束时间</FieldLabel>
            <Input
              id="platform-audit-end"
              type="datetime-local"
              value={draft.endAt}
              onChange={(event) =>
                setDraft((previous) => ({ ...previous, endAt: event.target.value }))
              }
            />
          </Field>
          <div className="flex gap-2 pb-0.5">
            <QuerySubmitButton pending={querying} />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setDraft(emptyFilters);
                setFilters(emptyFilters);
                setError(null);
              }}
            >
              <RotateCcw data-icon="inline-start" aria-hidden="true" />
              重置
            </Button>
          </div>
        </div>
      </form>
      <FeedbackDialog title="筛选条件无效" message={error} onClose={() => setError(null)} />
      {query.isFetchNextPageError && !accessLost && (
        <FeedbackDialog
          title="更多审计日志加载失败"
          eventKey={query.error}
          message="已保留当前记录，请点击加载更多重试。"
        />
      )}
      {query.isPending ? (
        <div role="status" aria-label="正在加载平台审计" className="flex flex-col gap-2">
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="h-12 w-full rounded-lg" />
          ))}
        </div>
      ) : query.isError && (!query.isFetchNextPageError || accessLost) ? (
        <>
          <FeedbackDialog
            title="无法加载审计日志"
            eventKey={query.error}
            message={<>{query.error instanceof ApiError ? query.error.message : '请稍后重试。'}</>}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void query.refetch()}
            >
              <RefreshCw data-icon="inline-start" />
              重试
            </Button>
          </div>
        </>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">没有符合条件的审计记录。</p>
      ) : (
        <DataTable
          showFooter={false}
          label="平台审计日志"
          showHeading={false}
          fitContent
          columns={[
            {
              id: 'c0',
              header: '时间',
              size: 172,
              cell: ({ row }) => {
                const item = row.original;
                return (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {timeLabel(item.createdAt)}
                  </span>
                );
              },
            },
            {
              id: 'c1',
              header: '动作与对象',
              size: 300,
              cell: ({ row }) => {
                const item = row.original;
                return (
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-mono text-xs">{item.action}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {item.objectType}
                      {item.objectId ? ` · ${item.objectId.slice(0, 8)}…` : ''}
                    </span>
                  </span>
                );
              },
            },
            {
              id: 'c2',
              header: '结果',
              size: 100,
              cell: ({ row }) => {
                const item = row.original;
                return (
                  <Badge
                    variant="secondary"
                    className={
                      item.result === 'success'
                        ? 'bg-[var(--status-done-bg)] text-[var(--status-done)]'
                        : 'bg-[var(--status-danger-bg)] text-[var(--status-danger)]'
                    }
                  >
                    {item.result === 'success' ? '成功' : '失败'}
                  </Badge>
                );
              },
            },
            {
              id: 'c3',
              header: '操作者',
              size: 180,
              cell: ({ row }) => {
                const item = row.original;
                return (
                  <span className="truncate text-xs text-muted-foreground">
                    {item.actorId ? (item.actorName ?? `${item.actorId.slice(0, 8)}…`) : '系统'}
                  </span>
                );
              },
            },
          ]}
          data={rows}
          getRowId={(item) => String(item.id)}
          resetKey={JSON.stringify(filters)}
          bordered
          growColumnId="c1"
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span aria-live="polite">
          共 {total} 条 · 已加载 {rows.length} 条
        </span>
        {query.hasNextPage && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {query.isFetchingNextPage ? '正在加载…' : '加载更多'}
          </Button>
        )}
      </div>
    </div>
  );
}
