import { FeedbackDialog } from '@/components/common/error-dialog';
import { TruncatedText } from '@/components/common/truncated-text';
import { DataTable } from '@/components/common/data-table';
import { DatePicker } from '@/components/common/date-picker';
import { taskLinkInPlace } from '@/lib/task-navigation';
import { defectLinkInPlace } from '@/lib/defect-navigation';
import { useLocation } from 'react-router';
import { useState } from 'react';
import { Link } from 'react-router';
import { useInfiniteQuery } from '@tanstack/react-query';
import { RefreshCw, RotateCcw } from 'lucide-react';
import { QuerySubmitButton } from '@/components/common/query-submit-button';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api/client';
import { useSession } from '@/lib/auth/session';
import { auditLogsQuery } from './queries';
import { auditFiltersSchema } from './schemas';
import type { AuditFilters } from './schemas';
import { auditObjectPath } from './audit-object-path';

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
function AuditDateField({
  id,
  label,
  value,
  defaultTime,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  defaultTime: string;
  onChange: (value: string) => void;
}) {
  const [date, time = defaultTime] = value.split('T');
  return (
    <Field className="w-full max-w-64">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="flex items-center gap-2">
        <DatePicker
          id={id}
          ariaLabel={label}
          className="h-7 min-w-0 flex-1 text-xs"
          value={date || null}
          onChange={(next) => onChange(next ? `${next}T${time || defaultTime}` : '')}
        />
        <Input
          type="time"
          aria-label={`${label}时分`}
          className="w-24 shrink-0"
          value={date ? time : ''}
          disabled={!date}
          onChange={(event) => onChange(`${date}T${event.target.value || defaultTime}`)}
        />
      </div>
    </Field>
  );
}
export function AuditPanel({ tenantId }: { tenantId: string }) {
  const location = useLocation();
  const session = useSession();
  const [draft, setDraft] = useState<AuditFilters>(emptyFilters);
  const [filters, setFilters] = useState<AuditFilters>(emptyFilters);
  const [error, setError] = useState<string | null>(null);
  const query = useInfiniteQuery(auditLogsQuery(tenantId, filters));
  const querying = query.isFetching && !query.isFetchingNextPage;
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
  const accessLost =
    query.error instanceof ApiError && [401, 403, 404].includes(query.error.status ?? 0);
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        记录登录、成员与角色变化、项目归档恢复、需求任务删除取消、迭代关闭、工时变更、AI
        配置与附件删除等关键操作； 平台侧日志仅平台管理员可见，本页只展示当前组织。默认保留 180 天。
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
            <FieldLabel htmlFor="audit-action">动作</FieldLabel>
            <Input
              id="audit-action"
              placeholder="例如 member.role"
              value={draft.action}
              onChange={(event) =>
                setDraft((previous) => ({ ...previous, action: event.target.value }))
              }
            />
          </Field>
          <AuditDateField
            id="audit-start"
            label="开始时间"
            defaultTime="00:00"
            value={draft.startAt}
            onChange={(startAt) => setDraft((previous) => ({ ...previous, startAt }))}
          />
          <AuditDateField
            id="audit-end"
            label="结束时间"
            defaultTime="23:59"
            value={draft.endAt}
            onChange={(endAt) => setDraft((previous) => ({ ...previous, endAt }))}
          />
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
      {query.isError && (!query.isFetchNextPageError || accessLost) ? (
        <>
          <FeedbackDialog
            title="审计日志加载失败"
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
      ) : rows.length || query.isPending ? (
        <div className="flex min-w-0 flex-col gap-3">
          <DataTable
            label="审计日志"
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
                header: '动作',
                size: 270,
                cell: ({ row }) => {
                  const item = row.original;
                  return <TruncatedText text={item.action} className="font-mono text-xs" />;
                },
              },
              {
                id: 'c2',
                header: '对象',
                size: 200,
                cell: ({ row }) => {
                  const item = row.original;
                  return (
                    <span className="truncate text-xs text-muted-foreground">
                      {auditObjectPath(tenantId, item) ? (
                        <Link
                          to={defectLinkInPlace(
                            taskLinkInPlace(
                              auditObjectPath(tenantId, item) ?? '',
                              location.pathname + location.search + location.hash,
                            ),
                            location.pathname + location.search + location.hash,
                          )}
                          className="underline underline-offset-2"
                        >
                          {item.objectType} · {item.objectId?.slice(0, 8)}…
                        </Link>
                      ) : (
                        <>
                          {item.objectType}
                          {item.objectId ? ` · ${item.objectId.slice(0, 8)}…` : ''}
                        </>
                      )}
                    </span>
                  );
                },
              },
              {
                id: 'c3',
                header: '结果',
                size: 90,
                cell: ({ row }) => {
                  const item = row.original;
                  return (
                    <Badge variant="secondary">{item.result === 'success' ? '成功' : '失败'}</Badge>
                  );
                },
              },
              {
                id: 'c4',
                header: '操作者',
                size: 160,
                cell: ({ row }) => {
                  const item = row.original;
                  return (
                    <span className="truncate text-xs text-muted-foreground">
                      {!item.actorId
                        ? '系统'
                        : item.actorId === session.user?.id
                          ? `${session.user.displayName}（你）`
                          : (item.actorName ?? `${item.actorId.slice(0, 8)}…`)}
                    </span>
                  );
                },
              },
            ]}
            data={rows}
            isLoading={query.isPending}
            isRefreshing={query.isRefetching}
            getRowId={(item) => String(item.id)}
            resetKey={JSON.stringify(filters)}
            bordered
            growColumnId="c1"
            totalCount={query.data?.pages[0]?.total}
            hasMore={query.hasNextPage}
            isLoadingMore={query.isFetchingNextPage}
            loadMoreError={query.isFetchNextPageError ? query.error : null}
            onLoadMore={() => void query.fetchNextPage({ cancelRefetch: false })}
          />
        </div>
      ) : (
        <p className="py-8 text-center text-sm text-muted-foreground">没有符合条件的审计记录。</p>
      )}
    </div>
  );
}
