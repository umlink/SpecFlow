import { isValidElement, useEffect, useRef, useState, type CSSProperties } from 'react';
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ScrollArea } from '@base-ui/react/scroll-area';
import { Columns3, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { readTablePreferences } from './data-table-preferences';

export interface DataTableProps<TData> {
  label: string;
  columns: ColumnDef<TData>[];
  data: TData[];
  getRowId: (row: TData) => string;
  /** Change this key when the query scope/filters change to reset the viewport. */
  resetKey: string;
  storageKey?: string;
  /** This column absorbs unused viewport width; all other widths remain exact. */
  growColumnId?: string;
  stickyFirstColumn?: boolean;
  stickyLastColumn?: boolean;
  /** Draw vertical cell borders in addition to the standard row separators. */
  bordered?: boolean;
  totalCount?: number;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  loadMoreError?: boolean;
  onLoadMore?: () => void;
  className?: string;
  rowHeight?: number;
}

const HEADER_HEIGHT = 40;

/** Stable cell identity keeps nested editors mounted when presentation rows refresh. */
export function DataTableValue({ getValue }: { getValue: () => unknown }) {
  const value = getValue();
  if (typeof value === 'string' || typeof value === 'number') return value;
  return isValidElement(value) ? value : null;
}

/** Presentation only: business queries, filters, navigation and permissions stay in the feature. */
export function DataTable<TData>({
  label,
  columns,
  data,
  getRowId,
  resetKey,
  storageKey,
  growColumnId,
  stickyFirstColumn = true,
  stickyLastColumn = false,
  bordered = false,
  totalCount,
  hasMore = false,
  isLoadingMore = false,
  loadMoreError = false,
  onLoadMore,
  className,
  rowHeight = 44,
}: DataTableProps<TData>) {
  const [preferences, setPreferences] = useState(() => readTablePreferences(storageKey));
  const [storageFailed, setStorageFailed] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(0);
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
        ...preferences.columnVisibility,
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
  });
  const rows = table.getRowModel().rows;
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
    if (!storageKey) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(preferences));
    } catch {
      setStorageFailed(true);
    }
  }, [preferences, storageKey]);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setViewportWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = scrollRef.current;
    if (element) {
      element.scrollTop = 0;
      element.scrollLeft = 0;
    }
  }, [resetKey]);

  const visibleColumns = table.getVisibleLeafColumns();
  const hasFooter = visibleColumns.some((column) => column.columnDef.footer !== undefined);
  const baseWidth = table.getTotalSize();
  const extraWidth = Math.max(0, viewportWidth - baseWidth);
  const columnWidth = (id: string, size: number) => size + (id === growColumnId ? extraWidth : 0);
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
  const cellStyle = (index: number): CSSProperties => {
    if (stickyFirstColumn && index === 0)
      return { position: 'sticky', left: 0, zIndex: 1, boxShadow: '1px 0 0 var(--border)' };
    if (stickyLastColumn && index === visibleColumns.length - 1)
      return { position: 'sticky', right: 0, zIndex: 1, boxShadow: '-1px 0 0 var(--border)' };
    return {};
  };

  function loadMore(): void {
    if (hasMore && !isLoadingMore) onLoadMore?.();
  }

  return (
    <section className={cn('flex min-h-0 min-w-0 flex-1 flex-col', className)} aria-label={label}>
      <div className="flex min-h-11 shrink-0 items-center justify-between gap-3 pb-2">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="text-sm font-medium">{label}</h2>
          {totalCount !== undefined && (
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
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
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
                {typeof column.columnDef.header === 'string' ? column.columnDef.header : column.id}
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
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border bg-card">
        <ScrollArea.Root className="relative flex min-h-36 min-w-0 flex-1 flex-col overflow-hidden">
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
              aria-rowcount={totalCount === undefined ? -1 : totalCount + 1 + (hasFooter ? 1 : 0)}
              className="table-fixed border-separate border-spacing-0 text-[13px] leading-[1.35]"
              style={{ width: baseWidth + (growColumnId ? extraWidth : 0) }}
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
                          'relative border-b bg-muted px-3 text-left text-xs font-medium whitespace-nowrap text-muted-foreground',
                          hasRightBorder(index) && 'border-r border-border/60',
                        )}
                        style={cellStyle(index)}
                      >
                        <div className="truncate pr-1">
                          {header.isPlaceholder
                            ? null
                            : flexRender(header.column.columnDef.header, header.getContext())}
                        </div>
                        {header.column.getCanResize() && (
                          // ARIA's focusable separator is the keyboard-operated column-resize widget.
                          // jsx-a11y does not recognize the focusable variant of this role.
                          /* eslint-disable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex -- ARIA focusable separator supports keyboard resizing. */
                          <div
                            role="separator"
                            tabIndex={0}
                            aria-label={`调整${typeof header.column.columnDef.header === 'string' ? header.column.columnDef.header : header.column.id}列宽`}
                            aria-orientation="vertical"
                            aria-valuenow={Math.round(header.column.getSize())}
                            aria-valuemin={header.column.columnDef.minSize ?? 80}
                            aria-valuemax={header.column.columnDef.maxSize ?? 800}
                            onMouseDown={header.getResizeHandler()}
                            onTouchStart={header.getResizeHandler()}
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
                                    header.column.getSize() +
                                      (event.key === 'ArrowRight' ? 16 : -16),
                                  ),
                                );
                                table.setColumnSizing((previous) => ({
                                  ...previous,
                                  [header.column.id]: size,
                                }));
                              }
                            }}
                            title="拖动调整列宽，双击恢复；键盘左右调整，Home 恢复"
                            className={cn(
                              'absolute top-0 right-0 z-20 h-full w-2 touch-none cursor-col-resize select-none after:absolute after:inset-y-2 after:left-1/2 after:w-px after:bg-border hover:after:w-0.5 hover:after:bg-primary focus-visible:outline-2 focus-visible:outline-ring',
                              // The last handle stays inside the table so it cannot add horizontal overflow.
                              index < group.headers.length - 1 && 'translate-x-1/2',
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
                      {row.getVisibleCells().map((cell, index) => (
                        <td
                          key={cell.id}
                          style={cellStyle(index)}
                          className={cn(
                            'border-b border-border/60 bg-card px-3 py-0 group-hover:bg-muted group-focus-within:bg-muted',
                            hasRightBorder(index) && 'border-r',
                          )}
                        >
                          <div
                            className="flex min-w-0 items-center overflow-hidden"
                            style={{ height: rowHeight - 1 }}
                          >
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </div>
                        </td>
                      ))}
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
        <div className="flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t px-3 py-1.5 text-xs text-muted-foreground">
          <p aria-live="polite">
            共 {totalCount ?? data.length} 条{label.replace(/列表$/, '')} · 已加载 {data.length} 条
          </p>
          {loadMoreError ? (
            <div role="alert" className="flex items-center gap-2">
              <span>加载更多失败，已加载内容已保留</span>
              <Button size="sm" variant="ghost" onClick={loadMore}>
                重试加载
              </Button>
            </div>
          ) : hasMore ? (
            <Button size="sm" variant="ghost" disabled={isLoadingMore} onClick={loadMore}>
              {isLoadingMore ? '正在加载更多…' : '加载更多'}
            </Button>
          ) : (
            <span>已全部加载</span>
          )}
        </div>
      </div>
    </section>
  );
}
