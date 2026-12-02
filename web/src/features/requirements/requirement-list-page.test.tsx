import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import * as api from './api';
import * as projectsApi from '@/features/projects/api';
import * as iterations from '@/features/iterations/api';
import { RequirementListPage } from './requirement-list-page';
import {
  iterationOption,
  memberA,
  memberB,
  memberOption,
  projectA,
  requirementA,
  requirementDetailFixture,
  requirementSummary,
  tenantA,
} from './requirement-fixtures.test-support';
import type { RequirementList } from './schemas';

const access = vi.hoisted(() => ({ canWrite: true }));

vi.mock('./api');
vi.mock('@/features/projects/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/projects/api')>();
  return { ...actual, listProjectMemberCandidates: vi.fn() };
});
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
      canWrite: access.canWrite,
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
  access.canWrite = true;
  vi.mocked(api.updateRequirementFields).mockReset();
  vi.mocked(api.transitionRequirement).mockReset();
  vi.mocked(api.cancelRequirement).mockReset();
  vi.mocked(api.reopenRequirement).mockReset();
  vi.mocked(api.getRequirementTaskSummary).mockReset();
  vi.mocked(api.listRequirements)
    .mockReset()
    .mockResolvedValue({
      items: [requirementSummary()],
      total: 1,
      pageInfo: { nextCursor: null, hasMore: false },
    });
  vi.mocked(iterations.listIterationNames).mockResolvedValue({ items: [iterationOption()] });
  vi.mocked(iterations.listIterations).mockResolvedValue({
    items: [iterationOption()],
    total: 1,
    offset: 0,
    limit: 100,
  });
  vi.mocked(projectsApi.listProjectMemberCandidates)
    .mockReset()
    .mockResolvedValue({
      items: [memberOption(memberA, '林沐'), memberOption(memberB, '陈汐')],
      total: 2,
      offset: 0,
      limit: 10,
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
  it('opens fixed status and priority options without fetching or writing', async () => {
    const user = userEvent.setup();
    harness(`/organizations/${tenantA}/projects/${projectA}/requirements`);
    await screen.findByText('统一登录体验');
    fireEvent.click(screen.getByRole('button', { name: '修改需求 FLOW-R-1 的状态' }));
    expect(await screen.findAllByRole('menuitem')).toHaveLength(4);
    await user.keyboard('{Escape}');
    fireEvent.click(screen.getByRole('button', { name: '修改需求 FLOW-R-1 的优先级' }));
    expect(await screen.findAllByRole('menuitem')).toHaveLength(4);
    expect(api.transitionRequirement).not.toHaveBeenCalled();
    expect(api.updateRequirementFields).not.toHaveBeenCalled();
    expect(api.getRequirement).not.toHaveBeenCalled();
  });
  it('updates status from the confirmed response before a background list read finishes', async () => {
    vi.mocked(api.listRequirements)
      .mockResolvedValueOnce({
        items: [requirementSummary()],
        total: 1,
        pageInfo: { nextCursor: null, hasMore: false },
      })
      .mockImplementation(() => new Promise<RequirementList>(() => undefined));
    vi.mocked(api.transitionRequirement).mockResolvedValue(
      requirementDetailFixture({ status: 'in_progress', version: 1 }),
    );
    harness(`/organizations/${tenantA}/projects/${projectA}/requirements`);
    await screen.findByText('统一登录体验');
    fireEvent.click(screen.getByRole('button', { name: '修改需求 FLOW-R-1 的状态' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: '实现中' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '修改需求 FLOW-R-1 的状态' })).toHaveTextContent(
        '实现中',
      ),
    );
    const transition = vi.mocked(api.transitionRequirement).mock.calls.at(-1);
    expect(transition?.slice(0, 5)).toEqual([tenantA, projectA, requirementA, 'in_progress', 0]);
    expect(transition?.[5].idempotencyKey).toBeTypeOf('string');
    expect(api.getRequirement).not.toHaveBeenCalled();
  });
  it('updates priority from the confirmed response without a dialog or page notice', async () => {
    vi.mocked(api.listRequirements)
      .mockResolvedValueOnce({
        items: [requirementSummary()],
        total: 1,
        pageInfo: { nextCursor: null, hasMore: false },
      })
      .mockImplementation(() => new Promise<RequirementList>(() => undefined));
    vi.mocked(api.updateRequirementFields).mockResolvedValue(
      requirementDetailFixture({ priority: 'P0', version: 1 }),
    );
    harness(`/organizations/${tenantA}/projects/${projectA}/requirements`);
    await screen.findByText('统一登录体验');
    fireEvent.click(screen.getByRole('button', { name: '修改需求 FLOW-R-1 的优先级' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /P0/ }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '修改需求 FLOW-R-1 的优先级' })).toHaveTextContent(
        'P0',
      ),
    );
    expect(api.updateRequirementFields).toHaveBeenCalledWith(
      tenantA,
      projectA,
      requirementA,
      { priority: 'P0' },
      0,
    );
    expect(screen.queryByText(/已更新为/)).not.toBeInTheDocument();
  });
  it('requires confirmation before completing a requirement with unfinished tasks', async () => {
    vi.mocked(api.transitionRequirement)
      .mockRejectedValueOnce(
        new ApiError(409, serverErrorCodes.CONFIRMATION_REQUIRED, 'Confirmation required'),
      )
      .mockResolvedValue(requirementDetailFixture({ status: 'done', version: 1 }));
    vi.mocked(api.getRequirementTaskSummary).mockResolvedValue({
      counts: { todo: 2, in_progress: 0, blocked: 0, done: 1, cancelled: 0 },
      dataAsOf: '2026-10-30T00:00:00Z',
    });
    harness(`/organizations/${tenantA}/projects/${projectA}/requirements`);
    await screen.findByText('统一登录体验');
    fireEvent.click(screen.getByRole('button', { name: '修改需求 FLOW-R-1 的状态' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: '已完成' }));
    await screen.findByText(/当前未完成 2 项、已完成 1 项、已取消 0 项/);
    fireEvent.click(screen.getByRole('button', { name: '确认完成需求' }));
    await waitFor(() => expect(api.transitionRequirement).toHaveBeenCalledTimes(2));
    const confirmation = vi.mocked(api.transitionRequirement).mock.calls.at(-1);
    expect(confirmation?.slice(0, 5)).toEqual([tenantA, projectA, requirementA, 'done', 0]);
    expect(confirmation?.[5].confirmCompletion).toBe(true);
    expect(confirmation?.[5].idempotencyKey).toBeTypeOf('string');
  });
  it('searches project members and updates the assignee inline', async () => {
    vi.mocked(api.listRequirements)
      .mockResolvedValueOnce({
        items: [requirementSummary()],
        total: 1,
        pageInfo: { nextCursor: null, hasMore: false },
      })
      .mockImplementation(() => new Promise<RequirementList>(() => undefined));
    vi.mocked(api.updateRequirementFields).mockResolvedValue(
      requirementDetailFixture({
        assignee: { id: memberB, displayName: '陈汐' },
        version: 1,
      }),
    );
    harness(`/organizations/${tenantA}/projects/${projectA}/requirements`);
    await screen.findByText('统一登录体验');
    fireEvent.click(screen.getByLabelText('修改需求 FLOW-R-1 的负责人'));
    fireEvent.click(await screen.findByRole('option', { name: '陈汐' }));
    await waitFor(() =>
      expect(screen.getByLabelText('修改需求 FLOW-R-1 的负责人')).toHaveTextContent('陈汐'),
    );
    expect(api.updateRequirementFields).toHaveBeenCalledWith(
      tenantA,
      projectA,
      requirementA,
      { assigneeId: memberB },
      0,
    );
  });
  it('shows write errors in a dialog and requires a refresh after a version conflict', async () => {
    vi.mocked(api.updateRequirementFields).mockRejectedValue(
      new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'Conflict'),
    );
    harness(`/organizations/${tenantA}/projects/${projectA}/requirements`);
    await screen.findByText('统一登录体验');
    fireEvent.click(screen.getByRole('button', { name: '修改需求 FLOW-R-1 的优先级' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /P0/ }));
    const dialog = await screen.findByRole('alertdialog', { name: '操作未完成' });
    expect(dialog).toHaveTextContent(/需求已被他人更新/);
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(screen.getByRole('button', { name: '刷新列表' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '修改需求 FLOW-R-1 的优先级', hidden: true }),
    ).toBeDisabled();
  });
  it('disables all inline fields for a read-only project', async () => {
    access.canWrite = false;
    harness(`/organizations/${tenantA}/projects/${projectA}/requirements`);
    await screen.findByText('统一登录体验');
    expect(screen.getByRole('button', { name: '修改需求 FLOW-R-1 的状态' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '修改需求 FLOW-R-1 的优先级' })).toBeDisabled();
    expect(screen.getByLabelText('修改需求 FLOW-R-1 的负责人')).toBeDisabled();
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
    await screen.findByRole('alertdialog', { name: '加载更多失败' });
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(screen.getByText('统一登录体验')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '加载更多' }));
    await screen.findByText('下一条需求');
    expect(screen.getByText(/已加载 2 条/)).toBeInTheDocument();
  });
});
