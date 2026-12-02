import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable, DataTableValue } from './data-table';
import { useState } from 'react';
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
const columns: [ColumnDef<Entry>, ColumnDef<Entry>] = [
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

it('opts in per column and copies full values or a caller-defined value', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  const parentClick = vi.fn();
  const user = userEvent.setup();
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(writeText);
  const table = (columns: ColumnDef<Entry>[]) => (
    <div role="presentation" onClick={parentClick}>
      <DataTable {...props} columns={columns} />
    </div>
  );
  const view = render(table(columns));
  expect(screen.queryByRole('button', { name: /^复制 / })).not.toBeInTheDocument();

  view.rerender(
    table([
      { ...columns[0], meta: { copy: true }, cell: () => '截断展示' },
      { ...columns[1], meta: { copy: { getText: (entry) => `${entry.id} · ${entry.name}` } } },
    ]),
  );
  const codeCopy = screen.getByRole('button', { name: '复制 R-1' });
  codeCopy.focus();
  await user.keyboard('{Enter}');
  await waitFor(() => expect(writeText).toHaveBeenNthCalledWith(1, 'R-1'));
  expect(parentClick).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '复制 R-1 · 需求一' }));
  await waitFor(() => expect(writeText).toHaveBeenNthCalledWith(2, 'R-1 · 需求一'));

  view.rerender(table([{ ...columns[0], meta: { copy: false } }, columns[1]]));
  expect(screen.queryByRole('button', { name: /^(已)?复制 / })).not.toBeInTheDocument();
  write.mockRestore();
});

describe('DataTable user preferences', () => {
  it.each([false, true])('draws separators only between records (footer: %s)', (showFooter) => {
    const data = [
      { id: 'R-1', name: '需求一' },
      { id: 'R-2', name: '需求二' },
    ];
    const view = render(<DataTable {...props} data={data} showFooter={showFooter} />);
    const table = screen.getByRole('table');
    for (const cell of within(table).getAllByRole('cell').slice(0, 2))
      expect(cell).toHaveClass('border-b');
    for (const cell of within(table).getAllByRole('cell').slice(2))
      expect(cell).not.toHaveClass('border-b');
    view.rerender(<DataTable {...props} showFooter={showFooter} />);
    for (const cell of within(table).getAllByRole('cell')) expect(cell).not.toHaveClass('border-b');
    view.rerender(<DataTable {...props} data={[]} showFooter={showFooter} />);
    expect(within(table).getByText('暂无数据')).toBeVisible();
    for (const header of within(table).getAllByRole('columnheader'))
      expect(header).not.toHaveClass('border-b');
  });

  it('hides column settings by default and allows pages to opt in', async () => {
    const user = userEvent.setup();
    const view = render(<DataTable {...props} showHeading={false} />);
    expect(screen.queryByRole('button', { name: '显示列' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    view.rerender(<DataTable {...props} showHeading={false} showColumnSettings />);
    screen.getByRole('button', { name: '显示列' }).focus();
    await user.keyboard('{ArrowDown}');
    expect(await screen.findByRole('menuitemcheckbox', { name: '编码' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await user.click(screen.getByRole('menuitemcheckbox', { name: '名称' }));
    expect(screen.queryByRole('columnheader', { name: /名称/ })).not.toBeInTheDocument();
  });

  it('omits the trailing resize line including when the first column is the only visible column', () => {
    const view = render(<DataTable {...props} bordered />);
    const last = screen.getByRole('columnheader', { name: '名称' });
    expect(last).not.toHaveClass('border-r');
    expect(within(last).queryByRole('separator')).not.toBeInTheDocument();
    view.unmount();
    localStorage.setItem(
      'test.table',
      JSON.stringify({ columnSizing: {}, columnVisibility: { name: false } }),
    );
    render(<DataTable {...props} bordered showColumnSettings />);
    const only = screen.getByRole('columnheader');
    expect(within(only).queryByRole('separator')).not.toBeInTheDocument();
    expect(only.style.boxShadow).toBe('');
  });

  it('uses controlled pagination without triggering infinite loading and disables it during loading', async () => {
    const user = userEvent.setup();
    const loadMore = vi.fn();
    const pagination = {
      pageSize: 20,
      hasNextPage: true,
      canReset: true,
      onPageSizeChange: vi.fn(),
      onNextPage: vi.fn(),
      onReset: vi.fn(),
    };
    const view = render(
      <DataTable
        {...props}
        pagination={pagination}
        hasMore
        onLoadMore={loadMore}
        totalCount={90}
      />,
    );
    fireEvent.scroll(screen.getByRole('region', { name: '示例列表滚动区域' }));
    expect(loadMore).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: '示例列表每页数量' }));
    expect(
      (await screen.findAllByRole('menuitemradio')).map((option) => option.textContent),
    ).toEqual([
      '每页 10 项',
      '每页 20 项',
      '每页 30 项',
      '每页 40 项',
      '每页 50 项',
      '每页 100 项',
    ]);
    await user.click(screen.getByRole('menuitemradio', { name: '每页 50 项' }));
    expect(pagination.onPageSizeChange).toHaveBeenCalledWith(50);
    await user.click(screen.getByRole('button', { name: '下一页' }));
    await user.click(screen.getByRole('button', { name: '返回首屏' }));
    expect(pagination.onNextPage).toHaveBeenCalledOnce();
    expect(pagination.onReset).toHaveBeenCalledOnce();
    view.rerender(<DataTable {...props} pagination={{ ...pagination, isLoading: true }} />);
    expect(screen.getByRole('button', { name: '示例列表每页数量' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '下一页' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '返回首屏' })).toBeDisabled();
    view.rerender(<DataTable {...props} pagination={pagination} showPageSizeSelector={false} />);
    expect(screen.queryByRole('button', { name: '示例列表每页数量' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '下一页' })).toBeEnabled();
  });
  it('preserves a nested editor when presentation columns and rows are recreated', () => {
    function Editor() {
      const [value, setValue] = useState('');
      return (
        <input
          aria-label="表格草稿"
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      );
    }
    const makeProps = () => ({
      label: '编辑列表',
      columns: [
        {
          id: 'editor',
          header: '编辑',
          accessorFn: (row: { id: string; content: React.ReactElement }) => row.content,
          cell: DataTableValue,
        },
      ],
      data: [{ id: 'one', content: <Editor /> }],
      getRowId: (row: { id: string }) => row.id,
      resetKey: 'one',
    });
    const view = render(<DataTable {...makeProps()} />);
    fireEvent.change(screen.getByLabelText('表格草稿'), { target: { value: '保留未保存输入' } });
    view.rerender(<DataTable {...makeProps()} />);
    expect(screen.getByLabelText('表格草稿')).toHaveValue('保留未保存输入');
  });
  it('renders aggregate footers separately from records and follows column visibility', () => {
    const withFooter = columns.map((column) => ({
      ...column,
      footer: column.id === 'id' ? '合计' : '仅合计列',
    }));
    const view = render(<DataTable {...props} columns={withFooter} totalCount={1} />);
    const table = screen.getByRole('table');
    expect(table.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(table.querySelectorAll('tfoot tr')).toHaveLength(1);
    expect(table).toHaveAttribute('aria-rowcount', '3');
    expect(screen.getByText('仅合计列')).toBeInTheDocument();
    for (const cell of table.querySelectorAll('tbody td')) expect(cell).not.toHaveClass('border-b');
    for (const cell of table.querySelectorAll('tfoot td')) expect(cell).toHaveClass('border-t');
    view.unmount();
    localStorage.setItem(
      'test.table',
      JSON.stringify({ columnSizing: {}, columnVisibility: { name: false } }),
    );
    render(<DataTable {...props} columns={withFooter} totalCount={1} showColumnSettings />);
    expect(screen.queryByText('仅合计列')).not.toBeInTheDocument();
    expect(screen.getByText('合计')).toBeInTheDocument();
  });
  it('rejects malformed and out-of-range browser state', () => {
    for (const raw of ['broken', 'null', '{"columnSizing":{"id":-1},"columnVisibility":{}}']) {
      localStorage.setItem('test.table', raw);
      expect(readTablePreferences('test.table')).toEqual({
        columnSizing: {},
        columnVisibility: {},
      });
    }
  });

  it('keeps pinned header cells above the column resize separators', () => {
    render(<DataTable {...props} bordered stickyLastColumn />);
    // A pinned column covers its neighbour once the table overflows; the covered
    // column's resize divider (z-20) must stay underneath the pinned header cell,
    // while body cells keep a low layer so the sticky header still covers rows.
    expect(Number(screen.getByRole('columnheader', { name: /编码/ }).style.zIndex)).toBeGreaterThan(
      20,
    );
    expect(Number(screen.getByRole('columnheader', { name: '名称' }).style.zIndex)).toBeGreaterThan(
      20,
    );
    expect(Number(screen.getByRole('cell', { name: '需求一' }).style.zIndex)).toBe(1);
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
    render(<DataTable {...props} showColumnSettings />);
    expect(screen.getByRole('columnheader', { name: /编码/ })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /名称/ })).not.toBeInTheDocument();
    expect(screen.getByText('R-1')).toBeInTheDocument();
  });
  it('ignores legacy hidden columns when column controls are unavailable', () => {
    localStorage.setItem(
      'test.table',
      JSON.stringify({ columnSizing: { name: 180 }, columnVisibility: { name: false } }),
    );
    render(<DataTable {...props} />);
    expect(screen.getByRole('columnheader', { name: /名称/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '显示列' })).not.toBeInTheDocument();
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

  it('announces a result refresh while retaining the visible rows', () => {
    const view = render(<DataTable {...props} isRefreshing />);
    expect(screen.getByRole('status')).toHaveTextContent('正在更新结果…');
    expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('需求一')).toBeVisible();
    view.rerender(<DataTable {...props} />);
    expect(screen.queryByText('正在更新结果…')).not.toBeInTheDocument();
    expect(screen.getByRole('table')).not.toHaveAttribute('aria-busy');
  });

  it('preserves rows on a next-page failure and only retries on explicit request', async () => {
    const loadMore = vi.fn();
    render(<DataTable {...props} hasMore loadMoreError onLoadMore={loadMore} />);
    expect(screen.getByText('需求一')).toBeInTheDocument();
    expect(screen.getByRole('alertdialog', { name: '加载更多失败' })).toBeInTheDocument();
    expect(loadMore).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: '知道了' }));
    fireEvent.scroll(screen.getByRole('region', { name: '示例列表滚动区域' }));
    expect(loadMore).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '加载更多' }));
    expect(loadMore).toHaveBeenCalledOnce();
  });
});
