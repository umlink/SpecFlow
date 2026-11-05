import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import * as api from './api';
import * as iterations from '@/features/iterations/api';
import { RequirementListPage } from './requirement-list-page';
import {
  iterationOption,
  memberA,
  memberOption,
  projectA,
  requirementSummary,
  tenantA,
} from './requirement-fixtures.test-support';

vi.mock('./api');
vi.mock('@/features/iterations/api');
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
vi.mock('@/features/projects', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/projects')>();
  return {
    ...actual,
    useProjectAccess: () => ({
      canManage: true,
      canWrite: true,
      userId: '00000000-0000-4000-8000-000000000003',
    }),
    projectCandidatesQuery: (tenantId: string, projectId: string, q: string, enabled: boolean) => ({
      queryKey: ['candidates', tenantId, projectId, q],
      queryFn: () =>
        Promise.resolve({
          items: [memberOption(memberA, '林沐')],
          total: 1,
          offset: 0,
          limit: 100,
        }),
      enabled,
      staleTime: 15000,
    }),
  };
});
beforeEach(() => {
  vi.mocked(api.listRequirements)
    .mockReset()
    .mockResolvedValue({
      items: [requirementSummary()],
      total: 1,
      pageInfo: { nextCursor: null, hasMore: false },
    });
  vi.mocked(iterations.listIterations).mockResolvedValue({
    items: [iterationOption()],
    total: 1,
    offset: 0,
    limit: 100,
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
            path="/organizations/:tenantId/projects/:projectId/requirements"
            element={<RequirementListPage />}
          />
          <Route
            path="/organizations/:tenantId/projects/:projectId/requirements/:requirementId"
            element={<p>需求详情</p>}
          />
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
describe('requirement list page', () => {
  it('renders rows with iteration names and navigates to the detail on click', async () => {
    harness(`/organizations/${tenantA}/projects/${projectA}/requirements`);
    await screen.findByText('统一登录体验');
    expect(screen.getByText('迭代一')).toBeInTheDocument();
    expect(screen.getByText(/共 1 条需求/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '打开需求 统一登录体验' }));
    expect(await screen.findByText('需求详情')).toBeInTheDocument();
  });
  it('expresses status and unplanned filters on the URL and re-queries', async () => {
    harness(`/organizations/${tenantA}/projects/${projectA}/requirements`);
    await screen.findByText('统一登录体验');
    fireEvent.change(screen.getByLabelText('按业务编码查询'), { target: { value: 'FLOW-R-1' } });
    fireEvent.click(screen.getByRole('button', { name: /查询/ }));
    await screen.findByText('统一登录体验');
    expect(api.listRequirements).toHaveBeenLastCalledWith(
      tenantA,
      projectA,
      { code: 'FLOW-R-1' },
      null,
      30,
      expect.any(AbortSignal),
    );
  });
  it('uses the unassigned filter and resets all filters including the unsubmitted code', async () => {
    harness(
      `/organizations/${tenantA}/projects/${projectA}/requirements?assignee=unassigned&iteration=unplanned&status=confirmed&priority=P1&code=FLOW-R-1`,
    );
    await screen.findByText('统一登录体验');
    expect(api.listRequirements).toHaveBeenLastCalledWith(
      tenantA,
      projectA,
      { unassigned: true, unplanned: true, status: 'confirmed', priority: 'P1', code: 'FLOW-R-1' },
      null,
      30,
      expect.any(AbortSignal),
    );
    fireEvent.change(screen.getByLabelText('按业务编码查询'), {
      target: { value: '未提交的编码' },
    });
    fireEvent.click(screen.getByRole('button', { name: '重置' }));
    await waitFor(() =>
      expect(api.listRequirements).toHaveBeenLastCalledWith(
        tenantA,
        projectA,
        {},
        null,
        30,
        expect.any(AbortSignal),
      ),
    );
    expect(screen.getByLabelText('按业务编码查询')).toHaveValue('');
  });
  it('shows a permission notice when the server denies access', async () => {
    vi.mocked(api.listRequirements).mockRejectedValue(
      new ApiError(403, serverErrorCodes.FORBIDDEN, 'Denied'),
    );
    harness(`/organizations/${tenantA}/projects/${projectA}/requirements`);
    await screen.findByText('暂时无法访问这些项目');
  });
  it('does not keep loaded requirements visible after next-page access is revoked', async () => {
    vi.mocked(api.listRequirements)
      .mockResolvedValueOnce({
        items: [requirementSummary()],
        total: 2,
        pageInfo: { nextCursor: 'next', hasMore: true },
      })
      .mockRejectedValue(new ApiError(403, serverErrorCodes.FORBIDDEN, 'Denied'));
    harness(`/organizations/${tenantA}/projects/${projectA}/requirements`);
    await screen.findByText('统一登录体验');
    fireEvent.click(screen.getByRole('button', { name: '加载更多' }));
    await screen.findByText('暂时无法访问这些项目');
    expect(screen.queryByText('统一登录体验')).not.toBeInTheDocument();
  });
  it('keeps the current page visible and allows retry after a next-page transport error', async () => {
    vi.mocked(api.listRequirements)
      .mockResolvedValueOnce({
        items: [requirementSummary()],
        total: 2,
        pageInfo: { nextCursor: 'next', hasMore: true },
      })
      .mockRejectedValueOnce(new Error('Transport failed'))
      .mockResolvedValue({
        items: [
          requirementSummary({ id: '00000000-0000-4000-8000-000000000041', title: '下一条需求' }),
        ],
        total: 2,
        pageInfo: { nextCursor: null, hasMore: false },
      });
    harness(`/organizations/${tenantA}/projects/${projectA}/requirements`);
    await screen.findByText('统一登录体验');
    fireEvent.click(screen.getByRole('button', { name: '加载更多' }));
    await screen.findByText('加载更多失败，已加载内容已保留');
    expect(screen.getByText('统一登录体验')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重试加载' }));
    await screen.findByText('下一条需求');
    expect(screen.getByText(/已加载 2 条/)).toBeInTheDocument();
  });
});
