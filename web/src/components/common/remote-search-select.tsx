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
import { TruncatedText } from '@/components/common/truncated-text';
import { cn } from '@/lib/utils';
import { isReadAccessFailure } from '@/lib/api/client';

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
  id?: string;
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
  inline?: boolean;
  className?: string;
  popupClassName?: string;
  portalContainer?: HTMLElement;
};

/** Controlled single/multiple remote selection; selected labels remain owned by the caller. */
export function RemoteSearchSelect(props: RemoteSearchSelectProps) {
  const {
    queryKey,
    loadOptions,
    id,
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
    inline = false,
    className,
    popupClassName,
    portalContainer,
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
  const accessLost = isReadAccessFailure(query.error);
  const items =
    waiting || accessLost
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
  const selectedValues = props.multiple ? props.value : props.value ? [props.value] : [];
  const selected = accessLost ? [] : selectedValues;
  const hasMore = !accessLost && query.hasNextPage && !waiting;
  const optionLabel = (option: SearchSelectOption) =>
    selectedLabelPrefix +
    (items.find((item) => item.value === option.value)?.label ?? option.label);
  const loading = waiting || query.isPending;
  let failureMessage: string | null = null;
  if (accessLost) failureMessage = '当前候选内容已不可访问。';
  else if (query.isError) {
    failureMessage = query.isFetchNextPageError ? '已保留当前候选结果。' : '未能加载候选结果。';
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
          const firstPageKey = [...queryKey, 'remote-search-select', { search: '', limit }];
          // Avoid turning a failed authorization check into a successful cache entry.
          if (!isReadAccessFailure(queryClient.getQueryState(firstPageKey)?.error)) {
            queryClient.setQueryData<
              InfiniteData<SearchSelectPage, { offset: number; cursor?: string }>
            >(firstPageKey, (previous) =>
              previous
                ? {
                    pages: previous.pages.slice(0, 1),
                    pageParams: previous.pageParams.slice(0, 1),
                  }
                : undefined,
            );
          }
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
        id={id}
        aria-label={label}
        render={
          <FilterTrigger
            inline={inline}
            className={cn('max-w-[min(20rem,100%)]', className)}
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
      <Combobox.Portal container={portalContainer}>
        <Combobox.Positioner sideOffset={4} align="start" className="z-50">
          <Combobox.Popup
            className={cn(
              'w-(--anchor-width) min-w-64 max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-border',
              popupClassName,
            )}
          >
            <div className="border-b px-3 py-2">
              <div className="relative">
                <Combobox.Input
                  maxLength={searchMaxLength}
                  aria-label={`${label}搜索`}
                  placeholder={searchPlaceholder}
                  render={
                    <Input
                      data-slot="remote-search-input"
                      className="h-7 border-0 pr-8 pl-2.5 text-xs focus:bg-[color-mix(in_oklab,var(--field-surface),var(--foreground)_2%)]"
                    />
                  }
                />
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 right-2.5 my-auto size-3.5 text-muted-foreground"
                />
              </div>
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
                      <TruncatedText
                        text={
                          option.subtitle ? `${option.label}\n${option.subtitle}` : option.label
                        }
                        side="right"
                        render={<span className="flex min-w-0 flex-1 flex-col" />}
                      >
                        <span
                          data-overflow-text
                          className={cn('truncate', option.subtitle && 'leading-4')}
                        >
                          {option.label}
                        </span>
                        {option.subtitle && (
                          <span
                            data-overflow-text
                            className="truncate text-[11px] leading-3.5 text-muted-foreground/90"
                          >
                            {option.subtitle}
                          </span>
                        )}
                      </TruncatedText>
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
            {(clearable || hasMore) && (
              <div className="flex items-center justify-between gap-2 border-t px-2 py-1">
                {clearable && (
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={!selectedValues.length}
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
                {hasMore && (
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
        title={!accessLost && query.isFetchNextPageError ? '加载更多失败' : `${label}加载失败`}
        message={waiting || query.isFetching ? null : failureMessage}
        eventKey={query.error}
      />
    </Combobox.Root>
  );
}
