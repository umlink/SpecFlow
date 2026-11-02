import { taskKeys } from './queries';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import userEvent from '@testing-library/user-event';
import * as api from './api';
import * as workItems from '@/features/work-items/api';
import { TaskDetailPage } from './task-detail-page';
import {
  iterationA,
  memberA,
  projectA,
  taskA,
  taskDetailFixture,
  tenantA,
} from './task-fixtures.test-support';
import {
  requirementA,
  requirementDetailFixture,
} from '@/features/requirements/requirement-fixtures.test-support';
import { project as projectShape } from '@/features/projects/project-fixtures.test-support';

vi.mock('@/features/timesheets', () => ({ TaskTimeCard: () => null }));
vi.mock('./api');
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
  it('copies only the selected task locator and excludes saved and unsaved display content', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    try {
      harness();
      await screen.findByText('实现登录表单校验');
      fireEvent.click(screen.getByRole('button', { name: '编辑标题与描述' }));
      fireEvent.change(screen.getByLabelText('任务标题'), { target: { value: '未保存草稿' } });
      fireEvent.click(screen.getByRole('button', { name: '复制给 AI' }));
      await screen.findByText('已复制，可粘贴到编码助手');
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
    fireEvent.click(screen.getByRole('button', { name: '编辑标题与描述' }));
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
    fireEvent.click(screen.getByRole('button', { name: /^保存$/ }));
    await waitFor(() =>
      expect(api.updateTask).toHaveBeenCalledWith(
        tenantA,
        projectA,
        taskA,
        expect.objectContaining({ title: '本人尚未保存的标题' }),
        0,
      ),
    );
    await screen.findByText('任务已被他人更新，请核对最新内容后重试。');
    expect(screen.getByLabelText('任务标题')).toHaveValue('本人尚未保存的标题');
  });
  it('retains dirty scheduling input and its original version instead of remounting on refresh', async () => {
    vi.mocked(api.updateTaskFields).mockRejectedValue(
      new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'Conflict'),
    );
    const { client } = harness();
    await screen.findByText('实现登录表单校验');
    fireEvent.change(screen.getByLabelText('估算工时（小时）'), { target: { value: '8' } });
    await act(async () => {
      client.setQueryData(
        taskKeys.detail(tenantA, projectA, taskA),
        taskDetailFixture({ estimateHours: '6', version: 1 }),
      );
      await Promise.resolve();
    });
    expect(screen.getByLabelText('估算工时（小时）')).toHaveValue('8');
    fireEvent.click(screen.getByRole('button', { name: '保存工时与截止' }));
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
    expect(screen.getByLabelText('估算工时（小时）')).toHaveValue('8');
  });
  it('requires a reason before moving a task to blocked', async () => {
    const user = userEvent.setup();
    vi.mocked(api.transitionTask).mockResolvedValue(
      taskDetailFixture({ status: 'blocked', blockedReason: '等待第三方接口', version: 1 }),
    );
    harness();
    await screen.findByText('实现登录表单校验');
    await user.click(screen.getByRole('combobox', { name: '状态（执行态互转）' }));
    await user.click(await screen.findByRole('option', { name: '阻塞' }));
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
    vi.mocked(api.completeTask).mockResolvedValue(
      taskDetailFixture({ status: 'done', version: 1 }),
    );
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
  });
  it('confirms reopening a terminal task to todo', async () => {
    vi.mocked(api.getTask).mockResolvedValue(taskDetailFixture({ status: 'done' }));
    vi.mocked(api.reopenTask).mockResolvedValue(taskDetailFixture({ status: 'todo', version: 1 }));
    harness();
    await screen.findByText('实现登录表单校验');
    fireEvent.click(screen.getByRole('button', { name: '重开任务' }));
    await screen.findByText(
      '任务将重开为待办；重开不改变需求状态。关联需求仍属已完成迭代时会失败，请先重开需求。',
    );
    fireEvent.click(screen.getByRole('button', { name: '确认重开为待办' }));
    await waitFor(() => {
      expect(api.reopenTask).toHaveBeenCalledWith(tenantA, projectA, taskA, 0, expect.any(String));
    });
  });
  it('shows the linked requirement with its current status', async () => {
    vi.mocked(api.getTask).mockResolvedValue(taskDetailFixture({ requirementId: requirementA }));
    harness();
    await screen.findByText('实现登录表单校验');
    await screen.findByText('关联需求');
    await screen.findByText('统一登录体验');
    expect(screen.getByText(/当前状态：/)).toBeInTheDocument();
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
  await user.click(screen.getByRole('combobox', { name: '状态（执行态互转）' }));
  await user.click(await screen.findByRole('option', { name: '阻塞' }));
  fireEvent.change(screen.getByLabelText('阻塞原因'), { target: { value: '保留这条阻塞原因' } });
  await user.click(screen.getByRole('button', { name: '确认转入阻塞' }));
  await waitFor(() => expect(screen.getByLabelText('阻塞原因')).toHaveValue('保留这条阻塞原因'));
  expect(screen.getByRole('dialog', { name: '转入阻塞' })).toBeInTheDocument();
});

it('loads older status events without losing the first history page', async () => {
  const first = {
    id: 'first',
    fromStatus: null,
    toStatus: 'todo',
    actor: { id: memberA, displayName: '首屏操作者' },
    createdAt: '2026-10-01T00:00:00Z',
  };
  const second = { ...first, id: 'second', actor: { id: memberA, displayName: '历史操作者' } };
  vi.mocked(api.listTaskHistory)
    .mockReset()
    .mockResolvedValueOnce({
      items: [first],
      total: 2,
      pageInfo: { hasMore: true, nextCursor: 'older' },
    })
    .mockResolvedValue({
      items: [second],
      total: 2,
      pageInfo: { hasMore: false, nextCursor: null },
    });
  harness();
  fireEvent.click(await screen.findByRole('button', { name: '加载更多状态历史' }));
  expect(await screen.findByText(/历史操作者/)).toBeInTheDocument();
  expect(screen.getByText(/首屏操作者/)).toBeInTheDocument();
  expect(api.listTaskHistory).toHaveBeenLastCalledWith(
    tenantA,
    projectA,
    taskA,
    expect.any(AbortSignal),
    'older',
  );
});
