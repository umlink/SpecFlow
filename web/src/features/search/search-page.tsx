import { FeedbackDialog } from '@/components/common/error-dialog';
import { TruncatedText } from '@/components/common/truncated-text';
import { withDetailReturn } from '@/lib/detail-navigation';
import { useQuerySubmit, useUrlDraft } from '@/hooks/use-url-draft';
import { QuerySubmitButton } from '@/components/common/query-submit-button';
import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import { FileText, ListTodo, MessageSquare } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { useSession } from '@/lib/auth/session';
import { searchResultsQuery } from './queries';
import { hitPath } from './search-command';
import { searchTypeLabels, searchTypeSchema } from './schemas';
import { requirementStatusLabels, taskStatusLabels } from '@/lib/work-item-definitions';
import type { SearchResult, SearchType } from './schemas';

const PAGE_SIZE = 20;
const icons = {
  requirement: FileText,
  task: ListTodo,
  comment: MessageSquare,
} as const;
export function SearchPage() {
  const { tenantId = '' } = useParams();
  const session = useSession();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const sourcePath = location.pathname + location.search;
  const q = params.get('q') ?? '';
  const type = searchTypeSchema.safeParse(params.get('type') ?? undefined).data;
  const [draft, setDraft] = useUrlDraft(q);
  const query = useInfiniteQuery(searchResultsQuery(tenantId, q, type, PAGE_SIZE));
  const searchSubmit = useQuerySubmit();
  function update(next: Record<string, string | null>): void {
    setParams((previous) => {
      const values = new URLSearchParams(previous);
      for (const [key, value] of Object.entries(next)) {
        if (value) values.set(key, value);
        else values.delete(key);
      }
      return values;
    });
  }
  return (
    <div className="flex min-w-0 w-full flex-col gap-4">
      <header className="flex flex-col gap-2">
        <h1 className="text-[18px] leading-8 font-semibold tracking-tight">搜索</h1>
        <p className="text-sm text-muted-foreground">
          范围限当前组织中你有权访问的项目；支持按需求、任务与评论筛选题材，<kbd>Ctrl/Cmd + K</kbd>{' '}
          可随时唤起搜索。
        </p>
      </header>
      <form
        className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          const next = draft.trim();
          const options = searchResultsQuery(tenantId, next, type, PAGE_SIZE);
          const apply = next !== q ? () => update({ q: next || null }) : undefined;
          if (!options.enabled) {
            apply?.();
            return;
          }
          searchSubmit.submit(
            (client) => client.fetchInfiniteQuery({ ...options, staleTime: 0 }),
            apply,
          );
        }}
      >
        <Input
          maxLength={100}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="需求、任务或评论关键词"
          aria-label="搜索关键词"
          className="w-[min(100%,22rem)]"
        />
        <div className="flex items-center gap-3">
          <Select
            value={type ?? 'all'}
            onValueChange={(value) =>
              update({ type: !value || value === 'all' ? null : String(value) })
            }
          >
            <SelectTrigger type="button" aria-label="按内容类型筛选">
              <SelectValue>{type ? searchTypeLabels[type] : '全部类型'}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部类型</SelectItem>
              {(Object.keys(searchTypeLabels) as SearchType[]).map((option) => (
                <SelectItem key={option} value={option}>
                  {searchTypeLabels[option]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <QuerySubmitButton pending={searchSubmit.pending} label="搜索" />
        </div>
        {query.data?.pages[0] && (
          <span className="text-xs text-muted-foreground">
            共 {query.data.pages[0].total} 条 · {searchModeLabels[query.data.pages[0].mode]}
          </span>
        )}
        {q.trim() && q.trim().length <= 100 && query.isPending && (
          <Skeleton className="h-3 w-28" aria-hidden="true" />
        )}
      </form>
      <SearchResults q={q} query={query} tenantId={tenantId} sourcePath={sourcePath} />
      <p className="text-xs text-muted-foreground">
        当前身份：{session.user?.displayName ?? '未知'}。
      </p>
    </div>
  );
}

const searchModeLabels = {
  fulltext: '全文检索',
  code: '编码精确匹配',
  like: '模糊匹配',
} satisfies Record<SearchResult['mode'], string>;
function searchErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return '请稍后重试。';
  if (error.status === 504) return '检索超时，请缩小关键词范围后重试。';
  return error.message;
}
function SearchResults({
  q,
  query,
  tenantId,
  sourcePath,
}: {
  q: string;
  query: UseInfiniteQueryResult<InfiniteData<SearchResult>, unknown>;
  tenantId: string;
  sourcePath: string;
}) {
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
  const accessLost =
    query.error instanceof ApiError && [401, 403, 404].includes(query.error.status ?? 0);
  if (q.trim().length > 100)
    return (
      <Alert variant="destructive">
        <AlertTitle>搜索关键词过长</AlertTitle>
        <AlertDescription>请输入不超过 100 个字符的关键词。</AlertDescription>
      </Alert>
    );
  if (!q.trim())
    return <p className="py-10 text-center text-sm text-muted-foreground">输入关键词开始搜索。</p>;
  if (query.isPending)
    return (
      <div role="status" aria-label="正在搜索" className="flex flex-col gap-3">
        <div aria-hidden="true" className="divide-y rounded-xl ring-1 ring-border">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="flex items-start gap-3 px-3 py-3">
              <Skeleton className="mt-0.5 size-4 shrink-0" />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-4 w-20 shrink-0" />
                  <Skeleton className="h-4 w-64 max-w-[55%]" />
                </div>
                <Skeleton className="h-3.5 w-44 max-w-full" />
                <Skeleton className="h-3.5 w-3/4" />
              </div>
            </div>
          ))}
        </div>
        <Skeleton className="h-4 w-32" aria-hidden="true" />
      </div>
    );
  if (query.isError && (!query.isFetchNextPageError || accessLost))
    return (
      <>
        <FeedbackDialog
          title="搜索失败"
          eventKey={query.error}
          message={
            <>
              <p>{searchErrorMessage(query.error)}</p>
            </>
          }
        />
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => void query.refetch()}>
            重新搜索
          </Button>
        </div>
      </>
    );
  if (rows.length > 0)
    return (
      <div className="flex min-w-0 flex-col gap-3">
        {query.isFetchNextPageError && !accessLost && (
          <FeedbackDialog
            title="更多搜索结果加载失败"
            eventKey={query.error}
            message="已保留当前结果，请点击加载更多重试。"
          />
        )}
        <ul className="m-0 list-none divide-y rounded-xl p-0 ring-1 ring-border">
          {rows.map((hit) => {
            const Icon = icons[hit.type];
            const statusLabels =
              hit.documentType === 'task' ? taskStatusLabels : requirementStatusLabels;
            const context = `${searchTypeLabels[hit.type]} · ${hit.project.name} · ${statusLabels[hit.status] ?? hit.status}`;
            return (
              <li key={`${hit.type}-${hit.id}`}>
                <TruncatedText
                  text={[hit.title, context, hit.excerpt].filter(Boolean).join('\n')}
                  render={
                    <Link
                      to={withDetailReturn(hitPath(tenantId, hit), sourcePath)}
                      className="flex items-start gap-3 px-3 py-3 text-sm transition-colors hover:bg-accent/60"
                    />
                  }
                >
                  <Icon
                    className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {hit.code}
                      </span>
                      <span data-overflow-text className="truncate font-medium">
                        {hit.title}
                      </span>
                    </span>
                    <span data-overflow-text className="truncate text-xs text-muted-foreground">
                      {context}
                    </span>
                    {hit.excerpt && (
                      <span
                        data-overflow-text
                        className="line-clamp-2 text-xs text-muted-foreground"
                      >
                        {hit.excerpt}
                      </span>
                    )}
                  </span>
                </TruncatedText>
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span aria-live="polite">
            共 {query.data?.pages[0]?.total ?? rows.length} 条 · 已加载 {rows.length} 条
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
  return (
    <p className="py-10 text-center text-sm text-muted-foreground">
      没有匹配「{q}」的内容；换个关键词或清除类型筛选再试。
    </p>
  );
}
