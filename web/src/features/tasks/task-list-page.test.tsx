import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import * as api from './api';
import * as requirementApi from '@/features/requirements/api';
import { requirementSummary } from '@/features/requirements/requirement-fixtures.test-support';
import { TaskListPage } from './task-list-page';
import {
  iterationA,
  memberA,
  projectA,
  taskDetailFixture,
  taskSummary,
  tenantA,
} from './task-fixtures.test-support';
import type { TaskList } from './schemas';

const access = vi.hoisted(() => ({ canWrite: true }));
const requirementA = '00000000-0000-4000-8000-000000000020';

vi.mock('./api');
vi.mock('@/features/requirements/api');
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
          items: [
            {
              id: '00000000-0000-4000-8000-000000000050',
              userId: memberA,
              displayName: '林沐',
              role: 'member',
              status: 'active',
              joinedAt: '2026-09-02T00:00:00Z',
            },
          ],
          total: 1,
          offset: 0,
          limit: 100,
        }),
      enabled,
      staleTime: 15000,
    }),
  };
});
vi.mock('@/features/iterations', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/iterations')>();
  return {
    ...actual,
    projectIterationsQuery: () => ({
      queryKey: ['iterations', tenantA, projectA],
      queryFn: () =>
        Promise.resolve({
          items: [
            {
              id: iterationA,
              code: 'FLOW-I-1',
              name: '迭代一',
              status: 'active',
              plannedStartDate: '2026-10-01',
              plannedEndDate: '2026-10-31',
              actualStartedAt: '2026-10-02T00:00:00Z',
              actualEndedAt: null,
              version: 0,
              currentExecution: {
                startedAt: '2026-10-02T00:00:00Z',
                endedAt: null,
                closeSeq: null,
              },
              requirementCount: 2,
              taskCount: 5,
            },
          ],
          total: 1,
          offset: 0,
          limit: 100,
        }),
      staleTime: 15000,
    }),
  };
});
beforeEach(() => {
  access.canWrite = true;
  vi.mocked(requirementApi.getRequirement)
    .mockReset()
    .mockResolvedValue({
      id: requirementA,
      code: 'FLOW-R-1',
      title: '登录需求',
      status: 'in_progress',
    } as never);
  vi.mocked(requirementApi.listRequirements)
    .mockReset()
    .mockResolvedValue({
      items: [requirementSummary({ id: requirementA, title: '登录需求', status: 'in_progress' })],
      total: 1,
      pageInfo: { nextCursor: null, hasMore: false },
    });
  vi.mocked(api.getTask).mockReset();
  vi.mocked(api.updateTaskFields).mockReset();
  vi.mocked(api.transitionTask).mockReset();
  vi.mocked(api.completeTask).mockReset();
  vi.mocked(api.cancelTask).mockReset();
  vi.mocked(api.reopenTask).mockReset();
  vi.mocked(api.listTasks)
    .mockReset()
    .mockResolvedValue({
      items: [taskSummary()],
      total: 1,
      pageInfo: { nextCursor: null, hasMore: false },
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
            path="/organizations/:tenantId/projects/:projectId/tasks"
            element={
              <>
                <TaskListPage />
                <LocationProbe />
              </>
            }
          />
          <Route
            path="/organizations/:tenantId/projects/:projectId/tasks/:taskId"
            element={<p>任务详情</p>}
          />
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
describe('task list page', () => {
  it('keeps the task filters and table columns visible while the list loads', () => {
    vi.mocked(api.listTasks).mockReturnValue(new Promise(() => {}));
    harness(`/organizations/${tenantA}/projects/${projectA}/tasks`);
    expect(screen.getByLabelText('按需求筛选', { exact: true })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '看板' })).toBeInTheDocument();
    const table = screen.getByRole('table', { name: '任务列表' });
    expect(table).toHaveAttribute('aria-busy', 'true');
    expect(within(table).getByRole('columnheader', { name: /^关联需求/ })).toBeInTheDocument();
  });
  it('renders related requirements alongside iterations and opens the task on click', async () => {
    vi.mocked(api.listTasks).mockResolvedValue({
      items: [
        {
          ...taskSummary({ requirementId: requirementA }),
          requirement: { code: 'FLOW-R-1', title: '登录需求' },
        },
      ],
      total: 1,
      pageInfo: { nextCursor: null, hasMore: false },
    });
    harness(`/organizations/${tenantA}/projects/${projectA}/tasks`);
    await screen.findByText('实现登录表单校验');
    const table = within(screen.getByRole('table', { name: '任务列表' }));
    expect(table.getByText('关联需求')).toBeInTheDocument();
    expect(table.getByText('FLOW-R-1 · 登录需求')).toBeInTheDocument();
    expect(table.getByText('所属迭代')).toBeInTheDocument();
    expect(table.getByText('迭代一')).toBeInTheDocument();
    expect(screen.getByText(/共 1 条任务/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '打开任务 实现登录表单校验' }));
    expect(screen.getByTestId('location')).toHaveTextContent('taskId=');
    expect(screen.getByRole('button', { name: '打开任务 实现登录表单校验' })).toBeInTheDocument();
  });
  it('expresses the code filter on the URL and re-queries', async () => {
    harness(`/organizations/${tenantA}/projects/${projectA}/tasks`);
    await screen.findByText('实现登录表单校验');
    fireEvent.change(screen.getByLabelText('按业务编码查询'), { target: { value: 'FLOW-T-1' } });
    fireEvent.click(screen.getByRole('button', { name: /查询/ }));
    await screen.findByText('实现登录表单校验');
    expect(api.listTasks).toHaveBeenLastCalledWith(
      tenantA,
      projectA,
      { code: 'FLOW-T-1' },
      null,
      30,
      expect.any(AbortSignal),
    );
  });
  it('shows a permission notice when the server denies access', async () => {
    vi.mocked(api.listTasks).mockRejectedValue(
      new ApiError(403, serverErrorCodes.FORBIDDEN, 'Denied'),
    );
    harness(`/organizations/${tenantA}/projects/${projectA}/tasks`);
    await screen.findByText('暂时无法访问这些项目');
  });
  it('opens fixed options without fetching tasks, details or option data', async () => {
    const user = userEvent.setup();
    harness(`/organizations/${tenantA}/projects/${projectA}/tasks`);
    await screen.findByText('实现登录表单校验');
    fireEvent.click(screen.getByRole('button', { name: '修改任务 FLOW-T-1 的状态' }));
    expect(await screen.findAllByRole('menuitem')).toHaveLength(5);
    await user.keyboard('{Escape}');
    fireEvent.click(screen.getByRole('button', { name: '修改任务 FLOW-T-1 的优先级' }));
    expect(await screen.findAllByRole('menuitem')).toHaveLength(4);
    expect(api.listTasks).toHaveBeenCalledOnce();
    expect(api.getTask).not.toHaveBeenCalled();
    expect(api.updateTaskFields).not.toHaveBeenCalled();
    expect(screen.getByTestId('location')).not.toHaveTextContent('taskId=');
  });
  it('updates priority from the confirmed response before a background list read finishes', async () => {
    vi.mocked(api.listTasks)
      .mockResolvedValueOnce({
        items: [taskSummary()],
        total: 1,
        pageInfo: { nextCursor: null, hasMore: false },
      })
      .mockImplementation(() => new Promise<TaskList>(() => undefined));
    vi.mocked(api.updateTaskFields).mockResolvedValue(
      taskDetailFixture({ priority: 'P0', version: 1 }),
    );
    harness(`/organizations/${tenantA}/projects/${projectA}/tasks`);
    await screen.findByText('实现登录表单校验');
    fireEvent.click(screen.getByRole('button', { name: '修改任务 FLOW-T-1 的优先级' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /P0/ }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '修改任务 FLOW-T-1 的优先级' })).toHaveTextContent(
        'P0',
      ),
    );
    expect(api.updateTaskFields).toHaveBeenCalledWith(
      tenantA,
      projectA,
      taskSummary().id,
      { priority: 'P0' },
      0,
    );
    expect(api.getTask).not.toHaveBeenCalled();
  });
  it.each(['status', 'priority'] as const)(
    'removes a confirmed row that no longer matches its %s filter',
    async (field) => {
      vi.mocked(api.listTasks)
        .mockResolvedValueOnce({
          items: [taskSummary()],
          total: 1,
          pageInfo: { nextCursor: null, hasMore: false },
        })
        .mockImplementation(() => new Promise<TaskList>(() => undefined));
      vi.mocked(api.updateTaskFields).mockResolvedValue(
        taskDetailFixture({ priority: 'P0', version: 1 }),
      );
      vi.mocked(api.transitionTask).mockResolvedValue(
        taskDetailFixture({ status: 'in_progress', version: 1 }),
      );
      harness(
        `/organizations/${tenantA}/projects/${projectA}/tasks?${field === 'status' ? 'status=todo' : 'priority=P1'}`,
      );
      await screen.findByText('实现登录表单校验');
      fireEvent.click(
        screen.getByRole('button', {
          name: `修改任务 FLOW-T-1 的${field === 'status' ? '状态' : '优先级'}`,
        }),
      );
      fireEvent.click(screen.getByRole('menuitem', { name: field === 'status' ? '进行中' : /P0/ }));
      await screen.findByText('当前筛选下没有任务');
      expect(screen.queryByText(/创建第一条任务/)).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: '打开任务 实现登录表单校验' }),
      ).not.toBeInTheDocument();
    },
  );
  it('requires a blocked reason and retains it across a version conflict and explicit reload', async () => {
    const user = userEvent.setup();
    vi.mocked(api.transitionTask)
      .mockRejectedValueOnce(new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'Conflict'))
      .mockResolvedValue(
        taskDetailFixture({ status: 'blocked', blockedReason: '等待接口', version: 9 }),
      );
    vi.mocked(api.getTask).mockResolvedValue(taskDetailFixture({ version: 8 }));
    harness(`/organizations/${tenantA}/projects/${projectA}/tasks`);
    await screen.findByText('实现登录表单校验');
    fireEvent.click(screen.getByRole('button', { name: '修改任务 FLOW-T-1 的状态' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '阻塞' }));
    fireEvent.click(screen.getByRole('button', { name: '确认阻塞' }));
    await screen.findByText('进入阻塞必须填写原因。');
    expect(api.transitionTask).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('阻塞原因'), '等待接口');
    fireEvent.click(screen.getByRole('button', { name: '确认阻塞' }));
    await screen.findByText(/任务已被他人更新/);
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(screen.getByLabelText('阻塞原因')).toHaveValue('等待接口');
    expect(screen.getByRole('button', { name: '确认阻塞' })).toBeDisabled();
    expect(api.getTask).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '加载最新任务' }));
    await screen.findByText(/已加载最新任务/);
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(screen.getByLabelText('阻塞原因')).toHaveValue('等待接口');
    fireEvent.click(screen.getByRole('button', { name: '确认阻塞' }));
    await waitFor(() => expect(api.transitionTask).toHaveBeenCalledTimes(2));
    const latestCall = vi.mocked(api.transitionTask).mock.calls.at(-1);
    expect(latestCall?.slice(0, 5)).toEqual([tenantA, projectA, taskSummary().id, 'blocked', 8]);
    expect(latestCall?.[5].blockedReason).toBe('等待接口');
    expect(latestCall?.[5].idempotencyKey).toBeTypeOf('string');
  });
  it('requires an explicit read after an unknown priority result and never replays the write', async () => {
    vi.mocked(api.updateTaskFields).mockRejectedValue(new Error('Connection lost'));
    vi.mocked(api.getTask).mockResolvedValue(taskDetailFixture({ priority: 'P0', version: 1 }));
    harness(`/organizations/${tenantA}/projects/${projectA}/tasks`);
    await screen.findByText('实现登录表单校验');
    fireEvent.click(screen.getByRole('button', { name: '修改任务 FLOW-T-1 的优先级' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /P0/ }));
    await screen.findByText(/提交结果暂时未知/);
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(api.updateTaskFields).toHaveBeenCalledOnce();
    expect(api.getTask).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '确认更新优先级' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '回查任务状态' }));
    await screen.findByText(/已回查 FLOW-T-1/);
    expect(api.updateTaskFields).toHaveBeenCalledOnce();
    expect(api.getTask).toHaveBeenCalledOnce();
  });
  it('disables both inline fields for a read-only project', async () => {
    access.canWrite = false;
    harness(`/organizations/${tenantA}/projects/${projectA}/tasks`);
    await screen.findByText('实现登录表单校验');
    expect(screen.getByRole('button', { name: '修改任务 FLOW-T-1 的状态' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '修改任务 FLOW-T-1 的优先级' })).toBeDisabled();
    expect(api.updateTaskFields).not.toHaveBeenCalled();
  });
  it('filters tasks without a requirement from the picker and clears the URL condition', async () => {
    harness(`/organizations/${tenantA}/projects/${projectA}/tasks`);
    await screen.findByText('实现登录表单校验');
    fireEvent.click(screen.getByLabelText('按需求筛选', { exact: true }));
    fireEvent.click(await screen.findByRole('option', { name: '未关联需求' }));
    await waitFor(() =>
      expect(api.listTasks).toHaveBeenLastCalledWith(
        tenantA,
        projectA,
        { unlinked: true },
        null,
        30,
        expect.any(AbortSignal),
      ),
    );
    expect(screen.getByTestId('location')).toHaveTextContent('requirement=unlinked');
    expect(screen.queryByRole('button', { name: '清除需求筛选' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('按需求筛选', { exact: true }));
    fireEvent.click(await screen.findByRole('button', { name: '清空' }));
    await waitFor(() =>
      expect(api.listTasks).toHaveBeenLastCalledWith(
        tenantA,
        projectA,
        {},
        null,
        30,
        expect.any(AbortSignal),
      ),
    );
    expect(screen.getByTestId('location')).not.toHaveTextContent('requirement=');
  });
  it('shows requirement code and assignee in the picker and echoes only the title after selection', async () => {
    harness(`/organizations/${tenantA}/projects/${projectA}/tasks`);
    const trigger = screen.getByLabelText('按需求筛选', { exact: true });
    fireEvent.click(trigger);
    const option = await screen.findByRole('option', { name: /登录需求/ });
    expect(within(option).getByText('FLOW-R-1 · 林沐')).toBeInTheDocument();
    expect(within(option).queryByText('实现中')).not.toBeInTheDocument();
    fireEvent.click(option);
    await waitFor(() =>
      expect(screen.getByLabelText('按需求筛选', { exact: true })).toHaveTextContent(/^登录需求$/),
    );
    expect(screen.getByTestId('location')).toHaveTextContent(`requirement=${requirementA}`);
  });
  it('keeps the requirement detail deep link and echoes it in the picker', async () => {
    harness(`/organizations/${tenantA}/projects/${projectA}/tasks?requirementId=${requirementA}`);
    await screen.findByText('实现登录表单校验');
    expect(api.listTasks).toHaveBeenLastCalledWith(
      tenantA,
      projectA,
      { requirementId: requirementA },
      null,
      30,
      expect.any(AbortSignal),
    );
    await waitFor(() =>
      expect(screen.getByLabelText('按需求筛选', { exact: true })).toHaveTextContent(/^登录需求$/),
    );
    expect(screen.queryByRole('button', { name: '清除需求筛选' })).not.toBeInTheDocument();
  });
  it('resets the requirement filter together with the other filters', async () => {
    harness(
      `/organizations/${tenantA}/projects/${projectA}/tasks?requirement=unlinked&status=todo`,
    );
    await screen.findByText('实现登录表单校验');
    expect(api.listTasks).toHaveBeenLastCalledWith(
      tenantA,
      projectA,
      { unlinked: true, status: 'todo' },
      null,
      30,
      expect.any(AbortSignal),
    );
    fireEvent.click(screen.getByRole('button', { name: /重置/ }));
    await waitFor(() =>
      expect(api.listTasks).toHaveBeenLastCalledWith(
        tenantA,
        projectA,
        {},
        null,
        30,
        expect.any(AbortSignal),
      ),
    );
    expect(screen.getByTestId('location')).not.toHaveTextContent('requirement');
  });
  it('rejects a malformed requirement filter without querying tasks', async () => {
    harness(`/organizations/${tenantA}/projects/${projectA}/tasks?requirement=not-a-uuid`);
    expect(await screen.findByText('需求筛选参数无效')).toBeInTheDocument();
    expect(api.listTasks).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '清除需求筛选' }));
    expect(await screen.findByText('实现登录表单校验')).toBeInTheDocument();
    expect(screen.getByTestId('location')).not.toHaveTextContent('requirement');
  });
  it.each([
    { parameter: 'requirement', status: 404 },
    { parameter: 'requirementId', status: 403 },
  ])(
    'clears an unavailable $parameter without discarding other filters',
    async ({ parameter, status }) => {
      vi.mocked(requirementApi.getRequirement).mockRejectedValue(
        new ApiError(status, serverErrorCodes.FORBIDDEN, 'Unavailable'),
      );
      harness(
        `/organizations/${tenantA}/projects/${projectA}/tasks?${parameter}=${requirementA}&status=todo`,
      );
      await screen.findByText('所选需求不可用');
      fireEvent.click(screen.getByRole('button', { name: '知道了' }));
      expect(api.listTasks).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: '清除需求筛选' }));
      await screen.findByText('实现登录表单校验');
      expect(screen.getByTestId('location')).not.toHaveTextContent('requirement');
      expect(screen.getByTestId('location')).toHaveTextContent('status=todo');
      expect(api.listTasks).toHaveBeenLastCalledWith(
        tenantA,
        projectA,
        { status: 'todo' },
        null,
        30,
        expect.any(AbortSignal),
      );
    },
  );
});

it('retains an uncertain create on remount and retries the original task exactly', async () => {
  sessionStorage.clear();
  vi.mocked(api.createTask)
    .mockReset()
    .mockRejectedValueOnce(new ApiError(408, 408, 'Timeout'))
    .mockResolvedValueOnce(taskDetailFixture());
  const url = `/organizations/${tenantA}/projects/${projectA}/tasks`;
  const first = harness(url);
  fireEvent.click(await screen.findByRole('button', { name: '新建任务' }));
  fireEvent.change(await screen.findByLabelText('标题'), { target: { value: '待核对任务' } });
  fireEvent.click(screen.getByRole('button', { name: '创建任务' }));
  fireEvent.click(await screen.findByRole('button', { name: '知道了' }));
  expect(screen.getByLabelText('标题')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '收起' }));
  first.unmount();
  harness(url);
  fireEvent.click(await screen.findByRole('button', { name: '新建任务' }));
  expect(await screen.findByLabelText('标题')).toHaveValue('待核对任务');
  expect(api.createTask).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '重试原提交' }));
  await waitFor(() => expect(api.createTask).toHaveBeenCalledTimes(2));
  expect(vi.mocked(api.createTask).mock.calls[1]).toEqual(vi.mocked(api.createTask).mock.calls[0]);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});
