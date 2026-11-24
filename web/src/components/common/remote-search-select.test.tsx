import { useState } from 'react';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  RemoteSearchSelect,
  type RemoteSearchSelectProps,
  type SearchSelectOption,
} from './remote-search-select';

function mount(loadOptions: RemoteSearchSelectProps['loadOptions'], multiple = false) {
  function Control() {
    const [value, setValue] = useState<SearchSelectOption | null>(null);
    const [values, setValues] = useState<SearchSelectOption[]>([]);
    const base = { label: '搜索对象', queryKey: ['select-regression'], loadOptions };
    return multiple ? (
      <RemoteSearchSelect
        {...base}
        multiple
        value={values}
        onChange={setValues}
        maxVisibleTags={1}
      />
    ) : (
      <RemoteSearchSelect {...base} value={value} onChange={setValue} />
    );
  }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <Control />
    </QueryClientProvider>,
  );
}

describe('remote search pagination and selection', () => {
  it('shows the full option when a line is clipped and uses the same tooltip for the selection', async () => {
    const user = userEvent.setup();
    const fullName = '这是一个用于验证完整回显的长需求名称';
    const subtitle = 'FLOW-R-1 · 林沐';
    mount(() =>
      Promise.resolve({
        items: [{ value: 'first', label: fullName, subtitle }],
        total: 1,
      }),
    );
    const trigger = screen.getByLabelText('搜索对象', { exact: true });
    await user.click(trigger);
    const option = await screen.findByRole('option', { name: new RegExp(fullName) });
    Object.defineProperties(screen.getByText(subtitle), {
      clientWidth: { value: 120 },
      scrollWidth: { value: 160 },
    });
    await user.hover(screen.getByText(fullName));
    const openTooltip = () => document.querySelector('[data-slot="tooltip-content"][data-open]');
    await waitFor(() => expect(openTooltip()).toHaveTextContent(`${fullName} ${subtitle}`));
    expect(openTooltip()?.querySelector('[data-slot="scroll-area-viewport"]')).toBeInTheDocument();

    await user.click(option);
    await user.hover(trigger);
    await waitFor(() => expect(openTooltip()).toHaveTextContent(new RegExp(`^${fullName}$`)));
    expect(openTooltip()?.querySelector('[data-slot="scroll-area-viewport"]')).toBeInTheDocument();
  });

  it('uses cursor pagination, resets search to the first page and refreshes only one page on reopen', async () => {
    const load = vi.fn<RemoteSearchSelectProps['loadOptions']>(({ search, cursor }) =>
      Promise.resolve({
        items: [
          {
            value: cursor ? 'second' : 'first',
            label: `${search || '默认'}${cursor ? '第二项' : '第一项'}`,
          },
        ],
        total: search ? 1 : 2,
        nextCursor: search || cursor ? null : 'cursor-next',
      }),
    );
    mount(load);
    fireEvent.click(screen.getByLabelText('搜索对象', { exact: true }));
    await screen.findByRole('option', { name: '默认第一项' });
    expect(load).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: '', offset: 0, limit: 10 }),
    );
    fireEvent.click(screen.getByRole('button', { name: '加载更多' }));
    await screen.findByRole('option', { name: '默认第二项' });
    expect(load).toHaveBeenLastCalledWith(
      expect.objectContaining({ offset: 10, cursor: 'cursor-next' }),
    );
    fireEvent.click(screen.getByRole('option', { name: '默认第二项' }));
    expect(screen.getByLabelText('搜索对象', { exact: true })).toHaveTextContent('默认第二项');
    const count = load.mock.calls.length;
    fireEvent.click(screen.getByLabelText('搜索对象', { exact: true }));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(count + 1));
    expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 0 }));
    fireEvent.change(screen.getByLabelText('搜索对象搜索', { exact: true }), {
      target: { value: '关键词' },
    });
    await screen.findByRole('option', { name: '关键词第一项' });
    expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ search: '关键词', offset: 0 }));
    expect(screen.queryByRole('button', { name: '加载更多' })).not.toBeInTheDocument();
  });

  it('conceals loaded candidates and their selected label after access is denied', async () => {
    const load = vi.fn<RemoteSearchSelectProps['loadOptions']>(({ offset }) =>
      offset
        ? Promise.reject(new ApiError(403, serverErrorCodes.FORBIDDEN, '无权'))
        : Promise.resolve({ items: [{ value: 'a', label: '受限候选' }], total: 11 }),
    );
    mount(load, true);
    const trigger = screen.getByLabelText('搜索对象', { exact: true });
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole('option', { name: '受限候选' }));
    expect(trigger).toHaveTextContent('受限候选');
    fireEvent.click(screen.getByRole('button', { name: '加载更多' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('当前候选内容已不可访问。');
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(trigger).not.toHaveTextContent('受限候选');
    expect(screen.queryByText('受限候选')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '加载更多' })).not.toBeInTheDocument();
  });

  it('keeps offset pagination and multi-selection tags while disabled candidates cannot be selected', async () => {
    const load = vi.fn<RemoteSearchSelectProps['loadOptions']>(({ offset }) =>
      Promise.resolve({
        items: offset
          ? [{ value: 'b', label: '乙' }]
          : [
              { value: 'a', label: '甲' },
              { value: 'blocked', label: '不可选', disabled: true },
            ],
        total: 11,
      }),
    );
    mount(load, true);
    fireEvent.click(screen.getByLabelText('搜索对象', { exact: true }));
    const first = await screen.findByRole('option', { name: '甲' });
    expect(screen.getByRole('option', { name: '不可选' })).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(first);
    fireEvent.click(screen.getByRole('button', { name: '加载更多' }));
    fireEvent.click(await screen.findByRole('option', { name: '乙' }));
    expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 10, limit: 10 }));
    expect(screen.getByLabelText('搜索对象', { exact: true })).toHaveTextContent('甲+1');
    fireEvent.click(screen.getByRole('button', { name: '清空' }));
    expect(screen.getByLabelText('搜索对象', { exact: true })).toHaveTextContent('请选择');
  });
});
