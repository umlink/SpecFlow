import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import * as api from './api';
import { IterationListPage } from './iteration-list-page';
import { iterationA, iterationOption, projectA, tenantA } from './iteration-fixtures.test-support';

vi.mock('./api');
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 52,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        size: 52,
        start: index * 52,
      })),
    measureElement: () => undefined,
    scrollToIndex: () => undefined,
  }),
}));
beforeEach(() => {
  vi.mocked(api.listIterations)
    .mockReset()
    .mockResolvedValue({
      items: [iterationOption()],
      total: 1,
      offset: 0,
      limit: 20,
    });
});
function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{location.pathname + location.search}</p>;
}
function harness(entry: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route
            path="/organizations/:tenantId/projects/:projectId/iterations"
            element={<IterationListPage />}
          />
          <Route
            path="/organizations/:tenantId/projects/:projectId/iterations/:iterationId"
            element={
              <>
                <p>迭代详情</p>
                <LocationProbe />
              </>
            }
          />
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
describe('iteration list page', () => {
  it('renders rows with code, status and counts', async () => {
    harness(`/organizations/${tenantA}/projects/${projectA}/iterations`);
    await screen.findByText('FLOW-I-1');
    expect(screen.getByText('迭代一')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();
    expect(screen.queryByText('快捷更新')).not.toBeInTheDocument();
    expect(screen.getByRole('table', { name: '迭代表格' })).toHaveAttribute('aria-rowcount', '2');
  });
  it('passes the status filter and code query from the URL to the list call', async () => {
    harness(
      `/organizations/${tenantA}/projects/${projectA}/iterations?status=in_development&code=FLOW-I-1`,
    );
    await screen.findByText('迭代一');
    expect(api.listIterations).toHaveBeenCalledWith(
      tenantA,
      projectA,
      { status: 'in_development', code: 'FLOW-I-1' },
      0,
      20,
      expect.any(AbortSignal),
    );
  });
  it('shows the submitted code query as busy until the response arrives', async () => {
    const result = { items: [iterationOption()], total: 1, offset: 0, limit: 20 };
    let finish: (page: typeof result) => void = () => undefined;
    vi.mocked(api.listIterations).mockImplementation((_tenant, _project, filters) =>
      filters.code
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : Promise.resolve(result),
    );
    harness(`/organizations/${tenantA}/projects/${projectA}/iterations`);
    await screen.findByText('迭代一');
    const input = screen.getByRole('textbox', { name: '按业务编码查询' });
    fireEvent.change(input, { target: { value: 'FLOW-I-1' } });
    fireEvent.click(screen.getByRole('button', { name: '查询' }));
    const busy = screen.getByRole('button', { name: '查询' });
    await waitFor(() => expect(busy).toHaveAttribute('aria-busy', 'true'));
    expect(busy).toBeDisabled();
    expect(busy.querySelector('[data-slot="spinner"]')).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'FLOW-I-2' } });
    expect(busy).toBeDisabled();
    fireEvent.submit(input.closest('form') ?? input);
    expect(api.listIterations).toHaveBeenCalledTimes(2);

    finish(result);
    await waitFor(() => expect(busy).toBeEnabled());
    expect(busy.querySelector('[data-slot="spinner"]')).not.toBeInTheDocument();
  });
  it('refetches the current filters when the query is submitted again', async () => {
    const result = { items: [iterationOption()], total: 1, offset: 0, limit: 20 };
    harness(`/organizations/${tenantA}/projects/${projectA}/iterations?code=FLOW-I-1`);
    await screen.findByText('迭代一');

    let finish: (page: typeof result) => void = () => undefined;
    vi.mocked(api.listIterations).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const query = screen.getByRole('button', { name: '查询' });
    fireEvent.click(query);
    expect(api.listIterations).toHaveBeenCalledTimes(2);
    expect(query).toBeDisabled();
    expect(query.querySelector('[data-slot="spinner"]')).toBeInTheDocument();

    finish(result);
    await waitFor(() => expect(query).toBeEnabled());
  });
  it.each([400, 403])(
    'handles a next-page response of %s without stale unauthorized rows',
    async (status) => {
      const result = { items: [iterationOption()], total: 2, offset: 0, limit: 20 };
      vi.mocked(api.listIterations).mockImplementation((_tenant, _project, _filter, offset) =>
        offset === 0
          ? Promise.resolve(result)
          : Promise.reject(new ApiError(status, serverErrorCodes.FIELD_VALIDATION, '请求失败')),
      );
      harness(`/organizations/${tenantA}/projects/${projectA}/iterations`);
      await screen.findByText('迭代一');
      fireEvent.click(screen.getByRole('button', { name: '加载更多' }));
      const message = await screen.findByRole('alertdialog');
      fireEvent.click(within(message).getByRole('button', { name: '知道了' }));
      if (status === 403) {
        expect(screen.queryByText('迭代一')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: '重新加载' })).toBeInTheDocument();
      } else {
        expect(screen.getByText('迭代一')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: '加载更多' })).toBeEnabled();
        expect(screen.queryByRole('button', { name: '重新加载' })).not.toBeInTheDocument();
      }
    },
  );
  it('navigates to the detail page when a row is clicked', async () => {
    harness(`/organizations/${tenantA}/projects/${projectA}/iterations`);
    await screen.findByText('迭代一');
    fireEvent.click(screen.getByRole('button', { name: '打开迭代 迭代一' }));
    expect(await screen.findByText('迭代详情')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent(
      `/organizations/${tenantA}/projects/${projectA}/iterations/${iterationA}`,
    );
  });
  it('explains a code query with no matches', async () => {
    vi.mocked(api.listIterations).mockResolvedValue({
      items: [],
      total: 0,
      offset: 0,
      limit: 20,
    });
    harness(`/organizations/${tenantA}/projects/${projectA}/iterations?code=FLOW-I-99`);
    await screen.findByText('当前筛选下没有迭代');
    expect(screen.getByText('可调整或重置筛选条件后重试。')).toBeInTheDocument();
  });
});
