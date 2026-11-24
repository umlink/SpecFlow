import { taskKeys } from './queries';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import userEvent from '@testing-library/user-event';
import * as api from './api';
import * as projectApi from '@/features/projects/api';
import * as workItems from '@/features/work-items/api';
import { TaskDetailPage } from './task-detail-page';
import {
  iterationA,
  memberA,
  memberB,
  projectA,
  taskA,
  taskDetailFixture,
  tenantA,
} from './task-fixtures.test-support';
import { requirementDetailFixture } from '@/features/requirements/requirement-fixtures.test-support';
import { project as projectShape } from '@/features/projects/project-fixtures.test-support';

vi.mock('@/features/timesheets', () => ({
  TaskTimeCard: () => null,
  timePolicyQuery: () => ({
    queryKey: ['test-time-policy'],
    queryFn: () => Promise.resolve({ today: '2026-11-05' }),
  }),
  taskEntriesAllQuery: () => ({
    queryKey: ['test-task-entries'],
    queryFn: () =>
      Promise.resolve({ items: [], total: 0, pageInfo: { hasMore: false, nextCursor: null } }),
    initialPageParam: undefined,
    getNextPageParam: () => undefined,
  }),
}));
vi.mock('./api');
// Technical-plan loading is covered by its own component tests.
vi.mock('./task-technical-plan-panel', () => ({ TaskTechnicalPlanPanel: () => null }));
vi.mock('@/features/work-items/api');
vi.mock('@/features/projects', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/projects')>();
  return {
    ...actual,
    useProjectAccess: () => ({
      canManage: true,
      canWrite: true,
      userId: '00000000-0000-4000-8000-000000000003',
    }),
    projectQuery: () => ({
      queryKey: ['project', tenantA, projectA],
      queryFn: () => Promise.resolve(projectShape()),
      staleTime: 15000,
    }),
    projectCandidatesQuery: () => ({
      queryKey: ['candidates', tenantA, projectA, ''],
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
      enabled: true,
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
vi.mock('@/features/requirements', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/requirements')>();
  return {
    ...actual,
    requirementDetailQuery: (_t: string, _p: string, id: string) => ({
      queryKey: ['requirement', id],
      queryFn: () => Promise.resolve(requirementDetailFixture({ id })),
      enabled: Boolean(id),
      staleTime: 15000,
    }),
  };
});
beforeEach(() => {
  vi.mocked(api.getTask).mockReset().mockResolvedValue(taskDetailFixture());
  vi.mocked(api.listChildTasks).mockResolvedValue({
    items: [],
    total: 0,
    completed: 0,
    cancelled: 0,
    estimateHours: '0',
    actualHours: '0',
    cancelledActualHours: '0',
    parentActualHours: '0',
  });
  vi.mocked(api.listTaskHistory).mockResolvedValue({
    items: [],
    total: 0,
    pageInfo: { nextCursor: null, hasMore: false },
  });
  vi.mocked(workItems.listComments).mockResolvedValue({
    items: [],
    total: 0,
    pageInfo: { nextCursor: null, hasMore: false },
  });
  vi.mocked(workItems.listAttachments).mockResolvedValue({ items: [] });
  vi.mocked(api.transitionTask).mockReset();
  vi.mocked(api.completeTask).mockReset();
  vi.mocked(api.reopenTask).mockReset();
  vi.mocked(api.updateTask).mockReset();
});
function harness() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const view = render(
    <QueryClientProvider client={client}>
      <RouterProvider
        router={createMemoryRouter(
          [
            {
              path: '/organizations/:tenantId/projects/:projectId/tasks/:taskId',
              element: <TaskDetailPage />,
            },
          ],
          { initialEntries: [`/organizations/${tenantA}/projects/${projectA}/tasks/${taskA}`] },
        )}
      />
    </QueryClientProvider>,
  );
  return { ...view, client };
}
describe('task detail page', () => {
  it.each([false, true])(
    'refreshes assignment detail once and retries only the read after failure=%s',
    async (fails) => {
      const candidate = vi.spyOn(projectApi, 'listProjectMemberCandidates').mockResolvedValue({
        items: [
          {
            id: '00000000-0000-4000-8000-000000000051',
            userId: memberB,
            displayName: '新负责人',
            role: 'member',
            status: 'active',
            joinedAt: '2026-09-02T00:00:00Z',
          },
        ],
        total: 1,
        offset: 0,
        limit: 100,
      });
      const latest = taskDetailFixture({
        version: 1,
        assignee: { id: memberB, displayName: '新负责人' },
      });
      vi.mocked(api.updateTaskFields).mockReset().mockResolvedValue({
        id: taskA,
        version: 1,
        updatedAt: latest.updatedAt,
        assignee: latest.assignee,
      });
      let finishRead = () => {};
      const pendingRead = new Promise<typeof latest>((resolve, reject) => {
        finishRead = () => {
          if (fails) reject(new Error('Read unavailable'));
          else resolve(latest);
        };
      });
      vi.mocked(api.getTask)
        .mockReset()
        .mockResolvedValueOnce(taskDetailFixture())
        .mockReturnValueOnce(pendingRead)
        .mockResolvedValue(latest);
      vi.mocked(api.listChildTasks).mockResolvedValue({
        items: [],
        total: 0,
        completed: 0,
        cancelled: 0,
        estimateHours: '0.00',
        actualHours: '0.00',
        cancelledActualHours: '0.00',
        parentActualHours: '0.00',
      });
      try {
        const { client } = harness();
        await screen.findByText('实现登录表单校验');
        fireEvent.click(screen.getByRole('combobox', { name: '负责人' }));
        fireEvent.click(await screen.findByRole('option', { name: '新负责人' }));
        await waitFor(() => expect(api.getTask).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(screen.getByRole('combobox', { name: '负责人' })).toBeEnabled());
        expect(screen.getByRole('combobox', { name: '负责人' })).toHaveTextContent('新负责人');
        expect(client.getQueryData(taskKeys.detail(tenantA, projectA, taskA))).toMatchObject({
          version: 1,
          assignee: { id: memberB },
        });
        await act(async () => {
          finishRead();
          await pendingRead.catch(() => undefined);
        });
        if (fails) {
          await screen.findByText('负责人已保存，但最新详情读取失败；请重新同步，无需再次提交。');
          expect(screen.getByRole('alertdialog')).toBeInTheDocument();
          fireEvent.click(screen.getByRole('button', { name: '知道了' }));
          expect(api.getTask).toHaveBeenCalledTimes(2);
          fireEvent.click(screen.getByRole('button', { name: '重新同步' }));
        }
        await waitFor(() =>
          expect(screen.getByRole('combobox', { name: '负责人' })).toHaveTextContent('新负责人'),
        );
        expect(api.updateTaskFields).toHaveBeenCalledTimes(1);
        expect(api.updateTaskFields).toHaveBeenCalledWith(
          tenantA,
          projectA,
          taskA,
          { assigneeId: memberB },
          0,
        );
        await waitFor(() => expect(api.getTask).toHaveBeenCalledTimes(fails ? 3 : 2));
        await waitFor(() => expect(client.isFetching()).toBe(0));
      } finally {
        finishRead();
        candidate.mockRestore();
      }
    },
  );
  it('copies only the selected task locator and excludes saved and unsaved display content', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', {
      platform: navigator.platform,
      userAgent: navigator.userAgent,
      maxTouchPoints: navigator.maxTouchPoints,
      clipboard: { writeText },
    });
    try {
      harness();
      await screen.findByText('实现登录表单校验');
      fireEvent.click(screen.getByRole('button', { name: '实现登录表单校验' }));
      fireEvent.change(screen.getByLabelText('任务标题'), { target: { value: '未保存草稿' } });
      fireEvent.click(screen.getByRole('button', { name: '复制' }));
      await screen.findByRole('button', { name: '已复制' });
      const text = writeText.mock.calls[0]?.[0];
      expect(text).toContain(`"tenantId": "${tenantA}"`);
      expect(text).toContain(`"projectId": "${projectA}"`);
      expect(text).toContain(`"id": "${taskA}"`);
      expect(text).toContain('"type": "task"');
      expect(text).not.toContain('实现登录表单校验');
      expect(text).not.toContain('未保存草稿');
      expect(api.updateTask).not.toHaveBeenCalled();
      expect(api.transitionTask).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('preserves the original content version and local input when background data changes', async () => {
    vi.mocked(api.updateTask).mockRejectedValue(
      new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'Conflict'),
    );
    const { client } = harness();
    await screen.findByText('实现登录表单校验');
    fireEvent.click(screen.getByRole('button', { name: '实现登录表单校验' }));
    fireEvent.change(screen.getByLabelText('任务标题'), {
      target: { value: '本人尚未保存的标题' },
    });
    await act(async () => {
      client.setQueryData(
        taskKeys.detail(tenantA, projectA, taskA),
        taskDetailFixture({ title: '别人修改后的标题', version: 1 }),
      );
      await Promise.resolve();
    });
    expect(screen.getByLabelText('任务标题')).toHaveValue('本人尚未保存的标题');
    fireEvent.keyDown(screen.getByLabelText('任务标题'), { key: 'Enter' });
    await waitFor(() =>
      expect(api.updateTask).toHaveBeenCalledWith(
        tenantA,
        projectA,
        taskA,
        expect.objectContaining({ title: '本人尚未保存的标题' }),
        0,
        expect.objectContaining({ title: '实现登录表单校验' }),
      ),
    );
    await screen.findByText('任务已被他人更新，请核对最新内容后重试。');
    expect(screen.getByLabelText('任务标题')).toHaveValue('本人尚未保存的标题');
  });
  it('saves the estimate on blur and keeps the input after a conflict', async () => {
    vi.mocked(api.updateTaskFields).mockRejectedValue(
      new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'Conflict'),
    );
    harness();
    await screen.findByText('实现登录表单校验');
    fireEvent.change(screen.getByLabelText('计划工时'), { target: { value: '8' } });
    fireEvent.blur(screen.getByLabelText('计划工时'));
    await waitFor(() =>
      expect(api.updateTaskFields).toHaveBeenCalledWith(
        tenantA,
        projectA,
        taskA,
        expect.objectContaining({ estimateHours: '8' }),
        0,
      ),
    );
    await screen.findByText('任务已被他人更新，请核对最新内容后重试。');
    expect(screen.getByLabelText('计划工时')).toHaveValue('8');
  });
  it('requires a reason before moving a task to blocked', async () => {
    const user = userEvent.setup();
    vi.mocked(api.transitionTask).mockResolvedValue(
      taskDetailFixture({ status: 'blocked', blockedReason: '等待第三方接口', version: 1 }),
    );
    harness();
    await screen.findByText('实现登录表单校验');
    await user.click(screen.getByRole('button', { name: '状态（执行态互转）' }));
    await user.click(await screen.findByRole('menuitem', { name: '阻塞' }));
    await screen.findByText('转入阻塞');
    expect(screen.getByRole('button', { name: '确认转入阻塞' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('阻塞原因'), {
      target: { value: '等待第三方接口' },
    });
    await user.click(screen.getByRole('button', { name: '确认转入阻塞' }));
    await waitFor(() => {
      expect(api.transitionTask).toHaveBeenCalledWith(
        tenantA,
        projectA,
        taskA,
        'blocked',
        0,
        expect.objectContaining({ blockedReason: '等待第三方接口' }),
      );
    });
  });
  it('completes the task with the optimistic-lock version', async () => {
    vi.mocked(api.completeTask).mockResolvedValue({
      id: taskA,
      version: 1,
      status: 'done',
      iterationId: iterationA,
      blockedReason: null,
      updatedAt: '2026-11-16T05:00:00Z',
    });
    harness();
    await screen.findByText('实现登录表单校验');
    fireEvent.click(screen.getByRole('button', { name: '标记完成' }));
    await waitFor(() => {
      expect(api.completeTask).toHaveBeenCalledWith(
        tenantA,
        projectA,
        taskA,
        0,
        expect.any(String),
      );
    });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: '标记完成' })).not.toBeInTheDocument(),
    );
    expect(api.getTask).toHaveBeenCalledTimes(1);
    expect(screen.getByText('实现登录表单校验')).toBeInTheDocument();
  });
  it('confirms reopening a terminal task to todo', async () => {
    vi.mocked(api.getTask).mockResolvedValue(taskDetailFixture({ status: 'done' }));
    vi.mocked(api.reopenTask).mockResolvedValue(taskDetailFixture({ status: 'todo', version: 1 }));
    harness();
    await screen.findByText('实现登录表单校验');
    fireEvent.click(screen.getByRole('button', { name: '更多' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: '重开任务' }));
    await screen.findByText('任务将重开为待办，需求状态和迭代归属保持不变。');
    fireEvent.click(screen.getByRole('button', { name: '确认重开为待办' }));
    await waitFor(() => {
      expect(api.reopenTask).toHaveBeenCalledWith(tenantA, projectA, taskA, 0, expect.any(String));
    });
  });
});

it('prevents duplicate state commands while the previous task action is pending', async () => {
  vi.mocked(api.completeTask).mockImplementation(() => new Promise(() => {}));
  harness();
  const button = await screen.findByRole('button', { name: '标记完成' });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(api.completeTask).toHaveBeenCalledTimes(1);
  expect(button).toBeDisabled();
});

it('retains a blocked reason inside the dialog when the command conflicts', async () => {
  const user = userEvent.setup();
  vi.mocked(api.transitionTask).mockRejectedValue(
    new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'stale'),
  );
  harness();
  await screen.findByText('实现登录表单校验');
  await user.click(screen.getByRole('button', { name: '状态（执行态互转）' }));
  await user.click(await screen.findByRole('menuitem', { name: '阻塞' }));
  fireEvent.change(screen.getByLabelText('阻塞原因'), { target: { value: '保留这条阻塞原因' } });
  await user.click(screen.getByRole('button', { name: '确认转入阻塞' }));
  await waitFor(() => expect(screen.getByLabelText('阻塞原因')).toHaveValue('保留这条阻塞原因'));
  await screen.findByRole('alertdialog');
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  expect(screen.getByRole('dialog', { name: '转入阻塞' })).toBeInTheDocument();
});
