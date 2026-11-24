import { useEffect, useState } from 'react';
import { Combobox } from '@base-ui/react/combobox';
import {
  useInfiniteQuery,
  useQueryClient,
  type InfiniteData,
  type QueryKey,
} from '@tanstack/react-query';
import { Check, Search } from 'lucide-react';
import { FeedbackDialog } from './error-dialog';
import { FilterTrigger } from './filter-trigger';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

export type SearchSelectOption = {
  value: string;
  label: string;
  subtitle?: string;
  disabled?: boolean;
};
export type SearchSelectRequest = {
  search: string;
  offset: number;
  cursor?: string;
  limit: number;
  signal: AbortSignal;
};
type SelectionProps =
  | {
      multiple?: false;
      value: SearchSelectOption | null;
      onChange: (value: SearchSelectOption | null) => void;
    }
  | {
      multiple: true;
      value: SearchSelectOption[];
      onChange: (value: SearchSelectOption[]) => void;
    };
type SearchSelectPage = { items: SearchSelectOption[]; total: number; nextCursor?: string | null };
export type RemoteSearchSelectProps = SelectionProps & {
  /** Include every tenant/project or other dependency used by loadOptions. */
  queryKey: QueryKey;
  loadOptions: (request: SearchSelectRequest) => Promise<SearchSelectPage>;
  label: string;
  placeholder?: string;
  selectedLabelPrefix?: string;
  searchPlaceholder?: string;
  pinnedOptions?: SearchSelectOption[];
  pageSize?: number;
  maxVisibleTags?: number;
  searchMaxLength?: number;
  disabled?: boolean;
  clearable?: boolean;
  className?: string;
  popupClassName?: string;
};

/** Controlled single/multiple remote selection; selected labels remain owned by the caller. */
export function RemoteSearchSelect(props: RemoteSearchSelectProps) {
  const {
    queryKey,
    loadOptions,
    label,
    placeholder = '请选择',
    selectedLabelPrefix = '',
    searchPlaceholder = '搜索…',
    pinnedOptions = [],
    pageSize = 10,
    maxVisibleTags = 2,
    searchMaxLength = 100,
    disabled = false,
    clearable = true,
    className,
    popupClassName,
  } = props;
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const limit = Number.isFinite(pageSize) ? Math.max(1, Math.trunc(pageSize)) : 10;
  const tagLimit = Number.isFinite(maxVisibleTags) ? Math.max(0, Math.trunc(maxVisibleTags)) : 2;
  const waiting = input.trim() !== search;
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(input.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [input]);
  const initialPosition: { offset: number; cursor?: string } = { offset: 0 };
  const query = useInfiniteQuery({
    queryKey: [...queryKey, 'remote-search-select', { search, limit }],
    initialPageParam: initialPosition,
    queryFn: ({ pageParam, signal }) => loadOptions({ search, ...pageParam, limit, signal }),
    getNextPageParam: (page, _pages, previous) => {
      if (page.nextCursor !== undefined)
        return page.nextCursor
          ? { offset: previous.offset + limit, cursor: page.nextCursor }
          : undefined;
      return page.items.length > 0 && previous.offset + page.items.length < page.total
        ? { offset: previous.offset + limit }
        : undefined;
    },
    enabled: open && !disabled && !waiting,
    staleTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const items = waiting
    ? []
    : [
        ...new Map(
          [
            ...pinnedOptions.filter((option) =>
              option.label.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
            ),
            ...(query.data?.pages.flatMap((page) => page.items) ?? []),
          ].map((option) => [option.value, option]),
        ).values(),
      ];
  const selected = props.multiple ? props.value : props.value ? [props.value] : [];
  const optionLabel = (option: SearchSelectOption) =>
    selectedLabelPrefix + (items.find((item) => item.value === option.value)?.label ?? option.label);
  const loading = waiting || query.isPending;
  let failureMessage: string | null = null;
  if (query.isError) {
    failureMessage = query.isFetchNextPageError ? '更多结果加载失败' : '搜索失败，请重试';
  }

  return (
    <Combobox.Root<SearchSelectOption, boolean>
      multiple={props.multiple ?? false}
      value={props.value}
      items={items}
      filter={null}
      disabled={disabled}
      open={open}
      onOpenChange={(next) => {
        if (next) {
          // Reopening refetches one page rather than every previously loaded page.
          queryClient.setQueryData<
            InfiniteData<SearchSelectPage, { offset: number; cursor?: string }>
          >([...queryKey, 'remote-search-select', { search: '', limit }], (previous) =>
            previous
              ? {
                  pages: previous.pages.slice(0, 1),
                  pageParams: previous.pageParams.slice(0, 1),
                }
              : undefined,
          );
        }
        setOpen(next);
        if (!next) {
          setInput('');
          setSearch('');
        }
      }}
      inputValue={input}
      onInputValueChange={setInput}
      itemToStringLabel={(option) => option.label}
      isItemEqualToValue={(item, value) => item.value === value.value}
      onValueChange={(next) => {
        if (props.multiple) props.onChange(Array.isArray(next) ? next : next ? [next] : []);
        else props.onChange(Array.isArray(next) ? (next[0] ?? null) : next);
      }}
    >
      <Combobox.Trigger
        aria-label={label}
        render={
          <FilterTrigger
            className={cn('min-w-36 max-w-80', className)}
            tooltip={selected.map(optionLabel).join('、')}
          />
        }
      >
        <span className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden text-left">
          {!selected.length ? (
            <span className="truncate">{placeholder}</span>
          ) : props.multiple ? (
            <>
              {selected.slice(0, tagLimit).map((option) => (
                <Badge
                  key={option.value}
                  variant="secondary"
                  className="min-w-0 max-w-28 rounded-sm bg-background px-1.5"
                >
                  <span className="truncate">{optionLabel(option)}</span>
                </Badge>
              ))}
              {selected.length > tagLimit && (
                <Badge variant="secondary" className="rounded-sm bg-background px-1.5">
                  +{selected.length - tagLimit}
                </Badge>
              )}
            </>
          ) : (
            <span className="truncate">{selected[0] ? optionLabel(selected[0]) : placeholder}</span>
          )}
        </span>
      </Combobox.Trigger>
      <Combobox.Portal>
        <Combobox.Positioner sideOffset={4} align="start" className="z-50">
          <Combobox.Popup
            className={cn(
              'w-(--anchor-width) min-w-64 max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-border',
              popupClassName,
            )}
          >
            <div className="flex items-center gap-2 border-b px-3 py-2">
              <Search className="size-3.5 shrink-0 text-muted-foreground" />
              <Combobox.Input
                maxLength={searchMaxLength}
                aria-label={`${label}搜索`}
                placeholder={searchPlaceholder}
                render={
                  <Input className="h-7 border-0 bg-transparent px-0 text-xs focus-visible:ring-0" />
                }
              />
            </div>
            {loading && (
              <div
                role="status"
                className="flex items-center gap-2 px-3 py-3 text-xs text-muted-foreground"
              >
                <Spinner />
                正在搜索…
              </div>
            )}
            {!waiting && (
              <ScrollArea className="max-h-64" scrollbarVisibility="scroll">
                <Combobox.List aria-label={`${label}候选项`} className="p-1">
                  {items.map((option) => (
                    <Combobox.Item
                      key={option.value}
                      value={option}
                      disabled={option.disabled}
                      className="relative flex min-h-8 cursor-pointer items-center gap-2 rounded-md py-1.5 pr-8 pl-2 text-sm outline-none select-none data-highlighted:bg-accent data-disabled:pointer-events-none data-disabled:opacity-50"
                    >
                      <Tooltip>
                        <TooltipTrigger
                          delay={350}
                          render={<span className="flex min-w-0 flex-1 flex-col" />}
                        >
                          <span className={cn('truncate', option.subtitle && 'leading-4')}>
                            {option.label}
                          </span>
                          {option.subtitle && (
                            <span className="truncate text-[11px] leading-3.5 text-muted-foreground">
                              {option.subtitle}
                            </span>
                          )}
                        </TooltipTrigger>
                        <TooltipContent
                          side="right"
                          className="block max-w-[min(28rem,calc(100vw-2rem))] whitespace-pre-wrap [overflow-wrap:anywhere]"
                        >
                          {option.subtitle ? `${option.label}\n${option.subtitle}` : option.label}
                        </TooltipContent>
                      </Tooltip>
                      <Combobox.ItemIndicator className="absolute right-2">
                        <Check aria-hidden="true" className="size-3.5 text-theme-emphasis" />
                      </Combobox.ItemIndicator>
                    </Combobox.Item>
                  ))}
                </Combobox.List>
              </ScrollArea>
            )}
            {!loading && !query.isError && !items.length && (
              <p className="px-3 py-4 text-center text-xs text-muted-foreground">没有匹配结果</p>
            )}
            {query.isError && (
              <div className="flex justify-end px-3 py-2">
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={query.isFetching}
                  onClick={() => {
                    if (query.isFetchNextPageError) void query.fetchNextPage();
                    else void query.refetch();
                  }}
                >
                  重试
                </Button>
              </div>
            )}
            {(clearable || (query.hasNextPage && !waiting && !query.isFetchNextPageError)) && (
              <div className="flex items-center justify-between gap-2 border-t px-2 py-1">
                {clearable && (
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={!selected.length}
                    onClick={() => {
                      if (props.multiple) props.onChange([]);
                      else {
                        props.onChange(null);
                        setOpen(false);
                        setInput('');
                        setSearch('');
                      }
                    }}
                  >
                    清空
                  </Button>
                )}
                {query.hasNextPage && !waiting && !query.isFetchNextPageError && (
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={query.isFetching}
                    onClick={() => void query.fetchNextPage()}
                  >
                    {query.isFetchingNextPage ? '正在加载…' : '加载更多'}
                  </Button>
                )}
              </div>
            )}
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
      <FeedbackDialog
        title={`${label}加载失败`}
        message={failureMessage}
        eventKey={query.error}
        actions={
          <Button
            type="button"
            disabled={query.isFetching}
            onClick={() => {
              if (query.isFetchNextPageError) void query.fetchNextPage();
              else void query.refetch();
            }}
          >
            重试
          </Button>
        }
      />
    </Combobox.Root>
  );
}
