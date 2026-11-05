import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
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
  vi.mocked(api.getIterationVelocity).mockResolvedValue({
    unit: 'tasks',
    basis: 'latest_close_snapshot_per_iteration',
    items: [],
  });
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
    expect(screen.getByRole('table', { name: '迭代表格' })).toHaveAttribute('aria-rowcount', '2');
  });
  it('passes the status filter and code query from the URL to the list call', async () => {
    harness(
      `/organizations/${tenantA}/projects/${projectA}/iterations?status=active&code=FLOW-I-1`,
    );
    await screen.findByText('迭代一');
    expect(api.listIterations).toHaveBeenCalledWith(
      tenantA,
      projectA,
      { status: 'active', code: 'FLOW-I-1' },
      0,
      20,
      expect.any(AbortSignal),
    );
  });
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
    await screen.findByText('没有匹配当前筛选的迭代，可重置筛选后查看全部。');
  });
});
