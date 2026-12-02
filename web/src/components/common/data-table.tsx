import {
  isValidElement,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type MouseEvent,
  type TouchEvent,
} from 'react';
import { flushSync } from 'react-dom';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type Header,
  type RowData,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ScrollArea } from '@base-ui/react/scroll-area';
import { Columns3, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { Inbox } from 'lucide-react';
import { FeedbackDialog } from './error-dialog';
import { EmptyState } from './empty-state';
import { readTablePreferences } from './data-table-preferences';
import { DataTablePagination, type DataTablePaginationOptions } from './data-table-pagination';
import { CopyCellButton } from './copy-cell-button';

declare module '@tanstack/react-table' {
  // Match TanStack Table's generic declaration.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData extends RowData, TValue> {
    copy?: boolean | { getText: (row: TData) => string | null | undefined };
  }
}

export interface DataTableProps<TData> {
  label: string;
  /** Keep the accessible table label while omitting a heading repeated by the surrounding UI. */
  showHeading?: boolean;
  /** Column preferences remain available when the page explicitly enables this control. */
  showColumnSettings?: boolean;
  columns: ColumnDef<TData>[];
  data: TData[];
  /** Show row placeholders while the first page is loading. */
  isLoading?: boolean;
  getRowId: (row: TData) => string;
  /** Change this key when the query scope/filters change to reset the viewport. */
  resetKey: string;
  storageKey?: string;
  /** This column fills unused width until the user explicitly sets column widths. */
  growColumnId?: string;
  stickyFirstColumn?: boolean;
  stickyLastColumn?: boolean;
  /** Draw vertical cell borders in addition to the standard row separators. */
  bordered?: boolean;
  totalCount?: number;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  isRefreshing?: boolean;
  loadMoreError?: unknown;
  onLoadMore?: () => void;
  /** Replace the infinite-list summary with feature-owned pagination or preview actions. */
  footer?: ReactNode;
  /** Embedded tables can keep feature-owned paging outside the viewport. */
  showFooter?: boolean;
  pagination?: DataTablePaginationOptions;
  /** The page-size selector is shown by default when pagination is configured. */
  showPageSizeSelector?: boolean;
  emptyState?: ReactNode;
  className?: string;
  rowHeight?: number;
  /** Fit short embedded tables to their content; scroll after this many visible rows. */
  maxVisibleRows?: number;
  /** Size the table to its rows, capped by the available height; scroll inside beyond that. */
  fitContent?: boolean;
}

const HEADER_HEIGHT = 40;
const SKELETON_CELL_WIDTHS = ['w-3/5', 'w-4/5', 'w-1/2', 'w-2/3', 'w-3/4', 'w-5/6'];
/** Pinned header cells sit above the column-resize separators (z-20). */
const PINNED_HEADER_Z = 21;

/** Stable cell identity keeps nested editors mounted when presentation rows refresh. */
export function DataTableValue({ getValue }: { getValue: () => unknown }) {
  const value = getValue();
  if (typeof value === 'string' || typeof value === 'number') return value;
  return isValidElement(value) ? value : null;
}

/** Presentation only: business queries, filters, navigation and permissions stay in the feature. */
export function DataTable<TData>({
  label,
  showHeading = true,
  showColumnSettings = false,
  columns,
  data,
  isLoading = false,
  getRowId,
  resetKey,
  storageKey,
  growColumnId,
  stickyFirstColumn = true,
  stickyLastColumn = false,
  bordered = true,
  totalCount,
  hasMore = false,
  isLoadingMore = false,
  isRefreshing = false,
  loadMoreError,
  onLoadMore,
  footer,
  showFooter = true,
  pagination,
  showPageSizeSelector = true,
  emptyState = '暂无数据',
  className,
  rowHeight = 44,
  maxVisibleRows,
  fitContent = false,
}: DataTableProps<TData>) {
  const [preferences, setPreferences] = useState(() => readTablePreferences(storageKey));
  const [storageFailed, setStorageFailed] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [contentMaxHeight, setContentMaxHeight] = useState<number>();
  const sectionRef = useRef<HTMLElement | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const essentialVisibility: Record<string, boolean> = {};
  for (const column of columns) {
    if (column.id && column.enableHiding === false) essentialVisibility[column.id] = true;
  }

  // Table 8 returns mutable APIs. Keep this instance local, outside memoized children.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data,
    columns,
    getRowId,
    getCoreRowModel: getCoreRowModel(),
    defaultColumn: { size: 140, minSize: 80, maxSize: 800 },
    columnResizeMode: 'onChange',
    enableSorting: false,
    enableHiding: true,
    state: {
      ...preferences,
      // Essential columns stay visible even when browser storage was edited or is stale.
      columnVisibility: {
        ...(showColumnSettings ? preferences.columnVisibility : {}),
        ...essentialVisibility,
      },
    },
    onColumnSizingChange: (updater) =>
      setPreferences((previous) => ({
        ...previous,
        columnSizing: typeof updater === 'function' ? updater(previous.columnSizing) : updater,
      })),
    onColumnVisibilityChange: (updater) =>
      setPreferences((previous) => ({
        ...previous,
        columnVisibility:
          typeof updater === 'function' ? updater(previous.columnVisibility) : updater,
      })),
    // TanStack computes the next width inside this updater. Commit it before
    // its native move handler reads that width, avoiding a one-event pointer lag.
    onColumnSizingInfoChange: (updater): void => {
      flushSync(() =>
        table.setState((previous) => ({
          ...previous,
          columnSizingInfo:
            typeof updater === 'function' ? updater(previous.columnSizingInfo) : updater,
        })),
      );
    },
  });
  const rows = isLoading ? [] : table.getRowModel().rows;
  const isResizing = table.getState().columnSizingInfo.isResizingColumn !== false;
  // Virtual 3 is the existing virtualizer; its instance stays in this component.
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    getItemKey: (index) => rows[index]?.id ?? index,
    estimateSize: () => rowHeight,
    paddingStart: HEADER_HEIGHT,
    scrollPaddingStart: HEADER_HEIGHT,
    overscan: 8,
  });

  useEffect(() => {
    // Pointer movement can update many times per frame; persist only the finished resize.
    if (!storageKey || isResizing) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(preferences));
    } catch {
      setStorageFailed(true);
    }
  }, [preferences, storageKey, isResizing]);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setViewportWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!fitContent) return;
    const section = sectionRef.current;
    if (!section) return;
    // Natural-flow pages have no definite parent height, so the flex chain cannot
    // cap the table. Use the space left in the viewport instead: it matches the
    // section height on fixed-height pages and gives the same cap elsewhere.
    const update = () => {
      const top = Math.max(0, section.getBoundingClientRect().top);
      const available = window.innerHeight - top - 24;
      setContentMaxHeight(Math.max(HEADER_HEIGHT + rowHeight, available));
    };
    update();
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined' && section.parentElement) {
      observer = new ResizeObserver(update);
      observer.observe(section.parentElement);
    }
    window.addEventListener('resize', update);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [fitContent, rowHeight]);

  useEffect(() => {
    const element = scrollRef.current;
    if (element) {
      element.scrollTop = 0;
      element.scrollLeft = 0;
    }
  }, [resetKey]);

  const visibleColumns = table.getVisibleLeafColumns();
  const hasFooter =
    !isLoading && visibleColumns.some((column) => column.columnDef.footer !== undefined);
  const baseWidth = table.getTotalSize();
  const growColumn = visibleColumns.find((column) => column.id === growColumnId);
  const extraWidth = Math.max(0, viewportWidth - baseWidth);
  // Once a grow column is explicitly sized, the trailing column takes unused space.
  // This keeps the dragged boundary under the pointer and the table flush with its frame.
  const growExtraWidth =
    growColumn && preferences.columnSizing[growColumn.id] === undefined
      ? Math.min(
          extraWidth,
          Math.max(0, (growColumn.columnDef.maxSize ?? 800) - growColumn.getSize()),
        )
      : 0;
  const lastColumnId = visibleColumns.at(-1)?.id;
  const columnWidth = (id: string, size: number) =>
    size +
    (id === growColumnId ? growExtraWidth : 0) +
    (id === lastColumnId ? extraWidth - growExtraWidth : 0);
  const virtualRows = virtualizer.getVirtualItems();
  const firstRow = virtualRows[0];
  const lastRow = virtualRows.at(-1);
  const paddingTop = firstRow ? Math.max(0, firstRow.start - HEADER_HEIGHT) : 0;
  const paddingBottom = lastRow ? Math.max(0, virtualizer.getTotalSize() - lastRow.end) : 0;
  // The pinned first column already paints its right divider via box-shadow.
  // A border there would add a second adjacent pixel; the last column's left
  // shadow instead overlaps the preceding cell's right border.
  const hasRightBorder = (index: number) =>
    bordered && index < visibleColumns.length - 1 && !(stickyFirstColumn && index === 0);
  // When the table overflows, a pinned column covers its neighbour. Pinned
  // header cells therefore stack above the column-resize separators, otherwise
  // the 1px divider of a covered column keeps floating over the pinned header.
  const cellStyle = (index: number, header = false): CSSProperties => {
    const zIndex = header ? PINNED_HEADER_Z : 1;
    if (stickyFirstColumn && index === 0)
      return {
        position: 'sticky',
        left: 0,
        zIndex,
        boxShadow: visibleColumns.length > 1 ? '1px 0 0 var(--border)' : undefined,
      };
    if (stickyLastColumn && index === visibleColumns.length - 1)
      return { position: 'sticky', right: 0, zIndex, boxShadow: '-1px 0 0 var(--border)' };
    return {};
  };

  function loadMore(): void {
    if (!isLoading && !pagination && hasMore && !isLoadingMore) onLoadMore?.();
  }

  function startResize(
    event: MouseEvent<HTMLDivElement> | TouchEvent<HTMLDivElement>,
    header: Header<TData, unknown>,
  ): void {
    if ('button' in event && event.button !== 0) return;
    // TanStack starts from column.getSize(), while the grow column may render wider.
    // Materialize that displayed width before its handler captures the starting sizes.
    if (growColumn && growExtraWidth > 0 && growColumn.id !== lastColumnId) {
      flushSync(() =>
        table.setColumnSizing((previous) => ({
          ...previous,
          [growColumn.id]: columnWidth(growColumn.id, growColumn.getSize()),
        })),
      );
    }
    header.getResizeHandler()(event);
  }

  // A content-sized card keeps the outer section as its height cap: the card grows
  // with its rows, then shrinks back to the available space so the viewport scrolls.
  let scrollRootSizing = 'min-h-36 flex-1';
  if (maxVisibleRows !== undefined) scrollRootSizing = 'min-h-0 flex-none';
  else if (fitContent) scrollRootSizing = 'min-h-0 flex-1';

  return (
    <section
      ref={sectionRef}
      className={cn(
        'flex min-h-0 min-w-0 flex-1 flex-col',
        maxVisibleRows !== undefined && 'flex-none',
        className,
      )}
      style={
        fitContent && contentMaxHeight !== undefined ? { maxHeight: contentMaxHeight } : undefined
      }
      aria-label={label}
    >
      {isLoading && (
        <span role="status" className="sr-only">
          正在加载{label}
        </span>
      )}
      {(showHeading || showColumnSettings || storageFailed) && (
        <div className="flex min-h-11 shrink-0 items-center justify-between gap-3 pb-2">
          <div className="flex min-w-0 items-center gap-2">
            {showHeading && <h2 className="text-sm font-medium">{label}</h2>}
            {showHeading && totalCount !== undefined && (
              <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground tabular-nums">
                {totalCount.toLocaleString('zh-CN')}
              </span>
            )}
            {storageFailed && (
              <span role="status" className="text-xs text-muted-foreground">
                列设置仅本次生效
              </span>
            )}
          </div>
          {showColumnSettings && (
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="secondary" size="sm" />}>
                <Columns3 className="size-3.5" />
                显示列
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                {table.getAllLeafColumns().map((column) => (
                  <DropdownMenuCheckboxItem
                    key={column.id}
                    checked={column.getIsVisible()}
                    disabled={
                      !column.getCanHide() || (visibleColumns.length === 1 && column.getIsVisible())
                    }
                    closeOnClick={false}
                    onCheckedChange={(checked) => column.toggleVisibility(checked)}
                  >
                    {typeof column.columnDef.header === 'string'
                      ? column.columnDef.header
                      : column.id}
                  </DropdownMenuCheckboxItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => setPreferences({ columnSizing: {}, columnVisibility: {} })}
                >
                  <RotateCcw className="size-3.5" />
                  恢复默认列设置
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      )}
      <div
        className={cn(
          'flex min-h-0 flex-col overflow-hidden rounded-xl border bg-card',
          fitContent ? 'flex-initial' : 'flex-1',
        )}
      >
        <ScrollArea.Root
          className={cn('relative flex min-w-0 flex-col overflow-hidden', scrollRootSizing)}
          style={
            maxVisibleRows === undefined
              ? undefined
              : { maxHeight: HEADER_HEIGHT + Math.max(1, Math.trunc(maxVisibleRows)) * rowHeight }
          }
        >
          {isRefreshing && !isLoading && (
            <span
              role="status"
              className="pointer-events-none absolute top-1.5 right-3 z-30 inline-flex items-center gap-1.5 rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-sm"
            >
              <Spinner className="size-3" aria-hidden="true" />
              正在更新结果…
            </span>
          )}
          {/* Keep the native viewport for virtual rows, sticky cells and keyboard scrolling. */}
          <ScrollArea.Viewport
            tabIndex={0}
            ref={scrollRef}
            role="region"
            aria-label={`${label}滚动区域`}
            onScroll={(event) => {
              const element = event.currentTarget;
              if (
                !loadMoreError &&
                element.scrollHeight - element.scrollTop - element.clientHeight < 240
              )
                loadMore();
            }}
            className="min-h-0 min-w-0 flex-1 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <ScrollArea.Content
              render={<table />}
              role="table"
              aria-label={label}
              aria-busy={isLoading || isRefreshing || isLoadingMore || undefined}
              aria-rowcount={totalCount === undefined ? -1 : totalCount + 1 + (hasFooter ? 1 : 0)}
              className="table-fixed border-separate border-spacing-0 text-[13px] leading-[1.35]"
              style={{ width: baseWidth + extraWidth, minWidth: 0 }}
            >
              <colgroup>
                {visibleColumns.map((column) => (
                  <col
                    key={column.id}
                    style={{ width: columnWidth(column.id, column.getSize()) }}
                  />
                ))}
              </colgroup>
              <thead className="sticky top-0 z-10 bg-muted">
                {table.getHeaderGroups().map((group) => (
                  <tr key={group.id} style={{ height: HEADER_HEIGHT }}>
                    {group.headers.map((header, index) => (
                      <th
                        key={header.id}
                        scope="col"
                        className={cn(
                          'relative border-border bg-muted px-3 text-left text-sm font-bold whitespace-nowrap text-foreground',
                          (isLoading || rows.length > 0) && 'border-b',
                          hasRightBorder(index) && 'border-r',
                        )}
                        style={cellStyle(index, true)}
                      >
                        <div className="truncate pr-1">
                          {header.isPlaceholder
                            ? null
                            : flexRender(header.column.columnDef.header, header.getContext())}
                        </div>
                        {header.column.getCanResize() && index < group.headers.length - 1 && (
                          // ARIA's focusable separator is the keyboard-operated column-resize widget.
                          // jsx-a11y does not recognize the focusable variant of this role.
                          /* eslint-disable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex -- ARIA focusable separator supports keyboard resizing. */
                          <div
                            role="separator"
                            tabIndex={0}
                            aria-label={`调整${typeof header.column.columnDef.header === 'string' ? header.column.columnDef.header : header.column.id}列宽`}
                            aria-orientation="vertical"
                            aria-valuenow={Math.round(
                              columnWidth(header.column.id, header.column.getSize()),
                            )}
                            aria-valuemin={header.column.columnDef.minSize ?? 80}
                            aria-valuemax={header.column.columnDef.maxSize ?? 800}
                            onMouseDown={(event) => startResize(event, header)}
                            onTouchStart={(event) => startResize(event, header)}
                            onDoubleClick={() => header.column.resetSize()}
                            onKeyDown={(event) => {
                              if (event.key === 'Home') {
                                event.preventDefault();
                                header.column.resetSize();
                              } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                                event.preventDefault();
                                const size = Math.min(
                                  header.column.columnDef.maxSize ?? 800,
                                  Math.max(
                                    header.column.columnDef.minSize ?? 80,
                                    columnWidth(header.column.id, header.column.getSize()) +
                                      (event.key === 'ArrowRight' ? 16 : -16),
                                  ),
                                );
                                table.setColumnSizing((previous) => ({
                                  ...previous,
                                  ...(growColumn &&
                                  growExtraWidth > 0 &&
                                  growColumn.id !== lastColumnId
                                    ? {
                                        [growColumn.id]: columnWidth(
                                          growColumn.id,
                                          growColumn.getSize(),
                                        ),
                                      }
                                    : {}),
                                  [header.column.id]: size,
                                }));
                              }
                            }}
                            title="拖动调整列宽，双击恢复；键盘左右调整，Home 恢复"
                            className={cn(
                              'absolute top-0 right-0 z-20 h-full w-2 touch-none cursor-col-resize select-none after:absolute after:inset-y-2 after:left-1/2 after:w-px after:bg-border hover:after:w-0.5 hover:after:bg-primary focus-visible:outline-2 focus-visible:outline-ring',
                              'translate-x-1/2',
                              header.column.getIsResizing() && 'after:w-0.5 after:bg-primary',
                            )}
                          />
                          /* eslint-enable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex */
                        )}
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody>
                {isLoading &&
                  SKELETON_CELL_WIDTHS.map((_, rowIndex) => (
                    <tr key={rowIndex} aria-hidden="true" style={{ height: rowHeight }}>
                      {visibleColumns.map((column, columnIndex) => (
                        <td
                          key={column.id}
                          style={cellStyle(columnIndex)}
                          className={cn(
                            'border-border bg-card px-3 py-0',
                            rowIndex < SKELETON_CELL_WIDTHS.length - 1 && 'border-b',
                            hasRightBorder(columnIndex) && 'border-r',
                          )}
                        >
                          <Skeleton
                            className={cn(
                              'h-3 max-w-56 motion-reduce:animate-none',
                              SKELETON_CELL_WIDTHS[
                                (rowIndex + columnIndex) % SKELETON_CELL_WIDTHS.length
                              ],
                            )}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                {!isLoading && rows.length === 0 && emptyState && (
                  <tr>
                    <td colSpan={visibleColumns.length} className="h-40 text-center">
                      {typeof emptyState === 'string' ? (
                        <EmptyState icon={Inbox} title={emptyState} className="border-0 py-8" />
                      ) : (
                        emptyState
                      )}
                    </td>
                  </tr>
                )}
                {paddingTop > 0 && (
                  <tr aria-hidden="true">
                    <td
                      colSpan={visibleColumns.length}
                      style={{ height: paddingTop, padding: 0 }}
                    />
                  </tr>
                )}
                {virtualRows.map((virtualRow) => {
                  const row = rows[virtualRow.index];
                  if (!row) return null;
                  return (
                    <tr
                      key={row.id}
                      aria-rowindex={virtualRow.index + 2}
                      className="group"
                      style={{ height: rowHeight }}
                    >
                      {row.getVisibleCells().map((cell, index) => {
                        const copy = cell.column.columnDef.meta?.copy;
                        let copyValue: unknown;
                        if (copy === true) copyValue = cell.getValue();
                        if (typeof copy === 'object') copyValue = copy.getText(row.original);
                        return (
                          <td
                            key={cell.id}
                            style={cellStyle(index)}
                            className={cn(
                              'group/table-cell border-border bg-card px-3 py-0 group-hover:bg-muted group-focus-within:bg-muted',
                              // Use the logical row index: a virtual window's last row may not be the final record.
                              virtualRow.index < rows.length - 1 && 'border-b',
                              hasRightBorder(index) && 'border-r',
                            )}
                          >
                            <div
                              className="relative flex min-w-0 items-center overflow-hidden"
                              style={{ height: rowHeight - 1 }}
                            >
                              {flexRender(cell.column.columnDef.cell, cell.getContext())}
                              {(typeof copyValue === 'number' ||
                                (typeof copyValue === 'string' && copyValue.trim() !== '')) && (
                                <CopyCellButton text={String(copyValue)} />
                              )}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
                {paddingBottom > 0 && (
                  <tr aria-hidden="true">
                    <td
                      colSpan={visibleColumns.length}
                      style={{ height: paddingBottom, padding: 0 }}
                    />
                  </tr>
                )}
              </tbody>
              {hasFooter && (
                <tfoot className="bg-muted font-medium">
                  {table.getFooterGroups().map((group) => (
                    <tr key={group.id}>
                      {group.headers.map((header, index) => (
                        <td
                          key={header.id}
                          className="border-t bg-muted px-3 py-2"
                          style={{
                            width: columnWidth(header.column.id, header.column.getSize()),
                            ...cellStyle(index),
                          }}
                        >
                          {header.isPlaceholder
                            ? null
                            : flexRender(header.column.columnDef.footer, header.getContext())}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tfoot>
              )}
            </ScrollArea.Content>
          </ScrollArea.Viewport>
          {/* Overlay tracks start below the sticky header and never reserve a native gutter. */}
          <ScrollArea.Scrollbar
            data-slot="data-table-scrollbar"
            orientation="vertical"
            style={{ top: HEADER_HEIGHT }}
            className="pointer-events-none z-20 flex w-2.5 justify-center p-0.5 opacity-0 transition-opacity duration-150 data-scrolling:pointer-events-auto data-scrolling:opacity-100 data-scrolling:duration-0"
          >
            <ScrollArea.Thumb className="w-full rounded-full bg-muted-foreground/50" />
          </ScrollArea.Scrollbar>
          <ScrollArea.Scrollbar
            data-slot="data-table-scrollbar"
            orientation="horizontal"
            className="pointer-events-none z-20 flex h-2.5 items-center p-0.5 opacity-0 transition-opacity duration-150 data-scrolling:pointer-events-auto data-scrolling:opacity-100 data-scrolling:duration-0"
          >
            <ScrollArea.Thumb className="h-full rounded-full bg-muted-foreground/50" />
          </ScrollArea.Scrollbar>
          <ScrollArea.Corner />
        </ScrollArea.Root>
        {/* The footer owns this divider; the final data row never draws a second one. */}
        {showFooter && (
          <div
            data-slot="data-table-footer"
            className="relative z-10 flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t bg-card px-3 py-1.5 text-xs text-muted-foreground"
          >
            {isLoading ? (
              <div className="flex w-full items-center justify-between gap-3" aria-hidden="true">
                <Skeleton className="h-3 w-28 motion-reduce:animate-none" />
                <Skeleton className="h-3 w-16 motion-reduce:animate-none" />
              </div>
            ) : pagination ? (
              <DataTablePagination
                pagination={pagination}
                loadedCount={data.length}
                totalCount={totalCount ?? data.length}
                label={label}
                showPageSizeSelector={showPageSizeSelector}
              />
            ) : (
              (footer ?? (
                <>
                  <p aria-live="polite">
                    共 {totalCount ?? data.length} 条{label.replace(/列表$/, '')} · 已加载{' '}
                    {data.length} 条
                  </p>
                  {Boolean(loadMoreError) && (
                    <FeedbackDialog
                      title="加载更多失败"
                      message={isLoadingMore ? null : '已保留当前内容。'}
                      eventKey={isLoadingMore ? null : loadMoreError}
                    />
                  )}
                  {hasMore ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isLoadingMore}
                      aria-busy={isLoadingMore}
                      onClick={loadMore}
                    >
                      {isLoadingMore ? '正在加载更多…' : '加载更多'}
                    </Button>
                  ) : (
                    <span>已全部加载</span>
                  )}
                </>
              ))
            )}
          </div>
        )}
      </div>
    </section>
  );
}
