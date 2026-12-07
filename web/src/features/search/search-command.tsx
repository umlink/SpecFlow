import { FeedbackDialog } from '@/components/common/error-dialog';
import { TruncatedText } from '@/components/common/truncated-text';
import { taskLinkInPlace } from '@/lib/task-navigation';
import { useLocation } from 'react-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { FileText, ListTodo, MessageSquare, Search } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { paths } from '@/lib/paths';
import { searchPreviewQuery } from './queries';
import { searchTypeLabels } from './schemas';
import { requirementStatusLabels, taskStatusLabels } from '@/features/projects/format';
import type { SearchHit } from './schemas';

function statusLabel(documentType: 'task' | 'requirement', status: string): string {
  const labels = documentType === 'task' ? taskStatusLabels : requirementStatusLabels;
  return labels[status] ?? status;
}
const icons = {
  requirement: FileText,
  task: ListTodo,
  comment: MessageSquare,
} as const;
export function hitPath(tenantId: string, hit: SearchHit): string {
  return hit.documentType === 'task'
    ? paths.task(tenantId, hit.project.id, hit.documentId)
    : paths.requirement(tenantId, hit.project.id, hit.documentId);
}
export function SearchCommand({
  tenantId,
  open,
  onOpenChange,
}: {
  tenantId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [value, setValue] = useState('');
  const [debounced, setDebounced] = useState('');
  const [active, setActive] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value.trim()), 250);
    return () => clearTimeout(timer);
  }, [value]);
  function changeOpen(next: boolean): void {
    if (!next) {
      setValue('');
      setDebounced('');
      setActive(0);
    }
    onOpenChange(next);
  }
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);
  const query = useQuery(searchPreviewQuery(tenantId, debounced, open));
  const hits = useMemo(() => query.data?.items ?? [], [query.data]);
  function go(hit: SearchHit): void {
    changeOpen(false);
    void navigate(
      taskLinkInPlace(hitPath(tenantId, hit), location.pathname + location.search + location.hash),
    );
  }
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent
        scrollable={false}
        className="top-[12dvh] flex h-[min(28rem,calc(88dvh-1rem))] w-[calc(100%-2rem)] max-w-3xl translate-y-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl"
        showCloseButton={false}
      >
        <DialogTitle className="sr-only">全局搜索</DialogTitle>
        <div className="flex shrink-0 items-center gap-2 border-b px-4 py-3">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <Input
            maxLength={100}
            ref={inputRef}
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setActive(0);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActive((index) => Math.min(index + 1, Math.max(hits.length - 1, 0)));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActive((index) => Math.max(index - 1, 0));
              } else if (event.key === 'Enter') {
                if (event.nativeEvent.isComposing) return;
                const term = value.trim();
                if (!term) return;
                const hit = term === debounced ? hits[active] : undefined;
                if (hit) go(hit);
                else {
                  changeOpen(false);
                  void navigate(`${paths.search(tenantId)}?q=${encodeURIComponent(term)}`);
                }
              }
            }}
            placeholder="需求、任务或评论关键词"
            aria-label="搜索关键词"
            className="bg-transparent shadow-none"
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {!value.trim() ? (
            <p className="px-2 py-6 text-center text-sm text-muted-foreground">
              输入关键词开始搜索；范围限当前组织中有权访问的项目。
            </p>
          ) : value.trim() !== debounced || query.isPending ? (
            <div className="flex flex-col gap-2 p-1">
              {Array.from({ length: 3 }, (_, index) => (
                <Skeleton key={index} className="h-12 w-full rounded-lg" />
              ))}
            </div>
          ) : query.isError ? (
            <>
              <FeedbackDialog
                title="搜索失败"
                eventKey={query.error}
                message="未能加载搜索结果。"
              />
            </>
          ) : hits.length === 0 ? (
            <p className="px-2 py-6 text-center text-sm text-muted-foreground">
              没有匹配「{debounced}」的需求、任务或评论。
            </p>
          ) : (
            <ul className="m-0 list-none p-0">
              {hits.map((hit, index) => {
                const Icon = icons[hit.type];
                const context = [
                  searchTypeLabels[hit.type],
                  hit.project.name,
                  statusLabel(hit.documentType, hit.status),
                  hit.excerpt,
                ]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <li key={`${hit.type}-${hit.id}`}>
                    <TruncatedText
                      text={`${hit.title}\n${context}`}
                      render={
                        <button
                          type="button"
                          onClick={() => go(hit)}
                          onMouseEnter={() => setActive(index)}
                          className={cn(
                            'flex w-full items-start gap-3 rounded-lg px-2 py-2 text-left text-sm',
                            index === active ? 'bg-accent' : 'hover:bg-accent/60',
                          )}
                        />
                      }
                    >
                      <Icon
                        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="flex items-center gap-2">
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
                      </span>
                    </TruncatedText>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="flex shrink-0 items-center justify-between border-t px-4 py-3 text-xs text-muted-foreground">
          <span>↑↓ 选择 · Enter 打开</span>
          {value.trim() && (
            <button
              type="button"
              className="underline underline-offset-4"
              onClick={() => {
                changeOpen(false);
                void navigate(`${paths.search(tenantId)}?q=${encodeURIComponent(value.trim())}`);
              }}
            >
              查看全部结果
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
