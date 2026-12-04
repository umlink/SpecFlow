import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@/lib/api/client';
import { clientErrorCodes, serverErrorCodes } from '@/lib/api/error-codes';
import { listTasks } from '@/features/tasks';
import { TimeEntryDialog } from './time-entry-dialog';
import * as api from './api';
import type { TimePolicy, TimeEntry } from './schemas';
vi.mock('./api');
vi.mock('@/features/tasks', () => ({ listTasks: vi.fn() }));
const tenantId = '00000000-0000-4000-8000-000000000001',
  projectId = '00000000-0000-4000-8000-000000000002';
const policy: TimePolicy = {
  today: '2026-10-29',
  timezone: 'Asia/Shanghai',
  stepHours: '0.50',
  dailyMaxHours: '24.00',
  editWindowDays: 7,
  canManage: false,
  projectArchived: false,
};
const entry: TimeEntry = {
  id: '00000000-0000-4000-8000-000000000003',
  projectId,
  taskId: null,
  user: { id: tenantId, displayName: '林沐' },
  workDate: policy.today,
  hours: '1.00',
  note: '调研',
  version: 0,
};
beforeEach(() => {
  vi.mocked(api.createTimeEntry).mockReset().mockResolvedValue(entry);
  vi.mocked(api.updateTimeEntry)
    .mockReset()
    .mockResolvedValue({ ...entry, version: 1 });
  vi.restoreAllMocks();
});
function show(
  existing?: TimeEntry,
  navigation?: (router: ReturnType<typeof createMemoryRouter>) => void,
  triggerVariant?: 'icon',
  enableTaskPicker = false,
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <QueryClientProvider client={client}>
          <TimeEntryDialog
            tenantId={tenantId}
            projectId={projectId}
            policy={policy}
            fixedTask={enableTaskPicker ? undefined : null}
            entry={existing}
            triggerVariant={triggerVariant}
          />
        </QueryClientProvider>
      ),
    },
    { path: '/away', element: <p>其他页面</p> },
  ]);
  render(<RouterProvider router={router} />);
  navigation?.(router);
  return userEvent.setup();
}
describe('time record form', () => {
  it('finds project tasks by name or code in the shared dropdown and saves the selected task', async () => {
    const task = {
      id: '00000000-0000-4000-8000-000000000004',
      code: 'FLOW-T-42',
      projectId,
      title: '实现工时录入',
      status: 'todo' as const,
      priority: 'P2' as const,
      createdBy: entry.user,
      createdAt: `${policy.today}T00:00:00Z`,
      updatedAt: `${policy.today}T00:00:00Z`,
      version: 0,
      assignee: null,
      requirementId: null,
      iterationId: null,
      estimateHours: null,
      dueDate: null,
    };
    vi.mocked(listTasks).mockResolvedValue({
      items: [task],
      total: 1,
      pageInfo: { nextCursor: null, hasMore: false },
    });
    vi.mocked(api.createTimeEntry).mockResolvedValue({ ...entry, taskId: task.id });
    const user = show(undefined, undefined, undefined, true);
    await user.click(screen.getByRole('button', { name: '记录工时' }));
    const trigger = screen.getByLabelText('关联任务', { exact: true });
    expect(trigger).toHaveTextContent('非任务工时');
    await user.click(trigger);
    const search = await screen.findByPlaceholderText('搜索任务编号或名称');
    await user.type(search, '录入');
    await waitFor(() =>
      expect(listTasks).toHaveBeenCalledWith(
        tenantId,
        projectId,
        { q: '录入' },
        null,
        10,
        expect.any(AbortSignal),
      ),
    );
    await user.clear(search);
    await user.type(search, 'T-42');
    await waitFor(() =>
      expect(listTasks).toHaveBeenCalledWith(
        tenantId,
        projectId,
        { q: 'T-42' },
        null,
        10,
        expect.any(AbortSignal),
      ),
    );
    await user.click(await screen.findByRole('option', { name: `${task.code} · ${task.title}` }));
    expect(trigger).toHaveTextContent(task.title);
    await user.type(screen.getByLabelText('实际工时（小时）'), '1.00');
    await user.click(screen.getByRole('button', { name: '保存工时' }));
    await waitFor(() =>
      expect(api.createTimeEntry).toHaveBeenCalledWith(
        tenantId,
        projectId,
        expect.objectContaining({ taskId: task.id, hours: '1.00' }),
        expect.any(String),
      ),
    );
  });
  it('keeps unsaved input when navigation is cancelled', async () => {
    let navigate: (() => Promise<void>) | undefined;
    const user = show(undefined, (router) => {
      navigate = () => router.navigate('/away');
    });
    await user.click(screen.getByRole('button', { name: '记录工时' }));
    await user.type(screen.getByLabelText('实际工时（小时）'), '1.50');
    await act(async () => {
      await navigate?.();
    });
    await user.click(await screen.findByRole('button', { name: '继续编辑' }));
    expect(screen.getByLabelText('实际工时（小时）')).toHaveValue('1.50');
    await act(async () => {
      await navigate?.();
    });
    await user.click(await screen.findByRole('button', { name: '放弃并离开' }));
    expect(await screen.findByText('其他页面')).toBeInTheDocument();
  });
  it('retains entered values on version conflict without silently refreshing the version', async () => {
    vi.mocked(api.updateTimeEntry).mockRejectedValue(
      new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'conflict'),
    );
    const user = show(entry, undefined, 'icon');
    const edit = screen.getByRole('button', { name: '编辑工时' });
    expect(edit).toBeVisible();
    expect(edit.textContent).toBe('');
    await user.click(edit);
    const hours = screen.getByLabelText('实际工时（小时）');
    await user.clear(hours);
    await user.type(hours, '2.50');
    await user.click(screen.getByRole('button', { name: '保存工时' }));
    await screen.findByText(/记录已被更新/);
    expect(hours).toHaveValue('2.50');
    expect(api.updateTimeEntry).toHaveBeenCalledWith(
      tenantId,
      projectId,
      entry.id,
      expect.objectContaining({ version: 0, hours: '2.50' }),
      expect.any(String),
    );
  });
  it.each([
    new ApiError(null, clientErrorCodes.NETWORK_ERROR, '网络结果未知'),
    new ApiError(502, clientErrorCodes.HTTP_ERROR, '网关响应异常'),
    new ApiError(200, clientErrorCodes.INVALID_RESPONSE, '响应无法解析'),
  ])('retries an uncertain save with its original body and key (%s)', async (error) => {
    vi.mocked(api.createTimeEntry).mockRejectedValueOnce(error).mockResolvedValueOnce(entry);
    const user = show();
    await user.click(screen.getByRole('button', { name: '记录工时' }));
    const hours = screen.getByLabelText('实际工时（小时）');
    await user.type(hours, '0.2');
    await user.click(screen.getByRole('button', { name: '保存工时' }));
    await screen.findByText(/工时须大于0/);
    expect(api.createTimeEntry).not.toHaveBeenCalled();
    await user.clear(hours);
    await user.type(hours, '1.00');
    await user.click(screen.getByRole('button', { name: '保存工时' }));
    await screen.findByText(error.message);
    expect(hours).toHaveAttribute('readonly');
    await user.click(screen.getByRole('button', { name: '知道了' }));
    await user.click(screen.getByRole('button', { name: '用原请求重试' }));
    await waitFor(() => expect(api.createTimeEntry).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.createTimeEntry).mock.calls[0]).toEqual(
      vi.mocked(api.createTimeEntry).mock.calls[1],
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
