import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable } from './data-table';
import { readTablePreferences } from './data-table-preferences';

vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => 40 + count * 44,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        size: 44,
        start: 40 + index * 44,
        end: 40 + (index + 1) * 44,
      })),
  }),
}));

type Entry = { id: string; name: string };
const columns: ColumnDef<Entry>[] = [
  {
    id: 'id',
    accessorKey: 'id',
    header: '编码',
    size: 120,
    minSize: 100,
    maxSize: 160,
    enableHiding: false,
  },
  { id: 'name', accessorKey: 'name', header: '名称', size: 200 },
];
const props = {
  label: '示例列表',
  columns,
  data: [{ id: 'R-1', name: '需求一' }],
  getRowId: (row: Entry) => row.id,
  resetKey: 'one',
  storageKey: 'test.table',
};

beforeEach(() => {
  localStorage.removeItem('test.table');
});

describe('DataTable user preferences', () => {
  it('rejects malformed and out-of-range browser state', () => {
    for (const raw of ['broken', 'null', '{"columnSizing":{"id":-1},"columnVisibility":{}}']) {
      localStorage.setItem('test.table', raw);
      expect(readTablePreferences('test.table')).toEqual({
        columnSizing: {},
        columnVisibility: {},
      });
    }
  });

  it('resizes with keyboard, clamps boundaries, restores default and survives remount', () => {
    const view = render(<DataTable {...props} />);
    const handle = screen.getByRole('separator', { name: '调整编码列宽' });
    for (let count = 0; count < 5; count++) fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(handle).toHaveAttribute('aria-valuenow', '160');
    view.unmount();
    render(<DataTable {...props} />);
    const restored = screen.getByRole('separator', { name: '调整编码列宽' });
    expect(restored).toHaveAttribute('aria-valuenow', '160');
    for (let count = 0; count < 5; count++) fireEvent.keyDown(restored, { key: 'ArrowLeft' });
    expect(restored).toHaveAttribute('aria-valuenow', '100');
    fireEvent.keyDown(restored, { key: 'Home' });
    expect(restored).toHaveAttribute('aria-valuenow', '120');
  });

  it('keeps essential columns visible even when storage requests hiding them', () => {
    localStorage.setItem(
      'test.table',
      JSON.stringify({ columnSizing: {}, columnVisibility: { id: false, name: false } }),
    );
    render(<DataTable {...props} />);
    expect(screen.getByRole('columnheader', { name: /编码/ })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /名称/ })).not.toBeInTheDocument();
    expect(screen.getByText('R-1')).toBeInTheDocument();
  });

  it('resets the viewport on query scope changes', () => {
    const view = render(<DataTable {...props} />);
    const region = screen.getByRole('region', { name: '示例列表滚动区域' });
    region.scrollTop = 200;
    region.scrollLeft = 60;
    view.rerender(<DataTable {...props} resetKey="two" />);
    expect(region.scrollTop).toBe(0);
    expect(region.scrollLeft).toBe(0);
  });

  it('continues working when browser persistence is blocked', () => {
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Storage blocked');
    });
    try {
      render(<DataTable {...props} />);
      expect(screen.getByText('列设置仅本次生效')).toBeInTheDocument();
      const handle = screen.getByRole('separator', { name: '调整编码列宽' });
      fireEvent.keyDown(handle, { key: 'ArrowRight' });
      expect(handle).toHaveAttribute('aria-valuenow', '136');
    } finally {
      write.mockRestore();
    }
  });

  it('preserves rows on a next-page failure and only retries on explicit request', () => {
    const loadMore = vi.fn();
    render(<DataTable {...props} hasMore loadMoreError onLoadMore={loadMore} />);
    expect(screen.getByText('需求一')).toBeInTheDocument();
    fireEvent.scroll(screen.getByRole('region', { name: '示例列表滚动区域' }));
    expect(loadMore).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '重试加载' }));
    expect(loadMore).toHaveBeenCalledOnce();
  });
});
