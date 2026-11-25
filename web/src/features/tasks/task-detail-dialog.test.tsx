import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, Link, Outlet, RouterProvider, useLocation } from 'react-router';
import { UnsavedNavigation, UnsavedNavigationProvider } from '@/hooks/use-unsaved-navigation';
import { taskDialogPath } from '@/lib/task-navigation';
import { TaskDetailDialogHost } from './task-detail-dialog';
import { TaskDetailRedirect } from './task-detail-redirect';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { tenantA, projectA, taskA } from './task-fixtures.test-support';

const otherProject = '00000000-0000-4000-8000-000000000099';
const otherTask = '00000000-0000-4000-8000-000000000098';
const mocks = vi.hoisted(() => ({
  read: vi.fn<(tenantId: string, projectId: string) => Promise<{ name: string }>>(),
  detail: vi.fn(),
}));
vi.mock('@/features/projects', () => ({
  projectQuery: (tenantId: string, projectId: string) => ({
    queryKey: ['project', tenantId, projectId],
    queryFn: () => mocks.read(tenantId, projectId),
    retry: false,
  }),
}));
vi.mock('./task-detail-page', () => ({
  TaskDetailContent: (props: {
    tenantId: string;
    projectId: string;
    taskId: string;
    onDirtyChange: (dirty: boolean) => void;
    onDeleted: () => void;
  }) => {
    mocks.detail(props.tenantId, props.projectId, props.taskId);
    const location = useLocation();
    const [timeDirty, setTimeDirty] = useState(false);
    return (
      <div>
        <UnsavedNavigation dirty={timeDirty} />
        <button onClick={() => setTimeDirty(true)}>修改工时草稿</button>
        <p>完整任务 {props.taskId}</p>
        <button onClick={() => props.onDirtyChange(true)}>修改任务</button>
        <button onClick={props.onDeleted}>删除成功</button>
        <Link
          to={taskDialogPath(
            props.tenantId,
            props.projectId,
            otherTask,
            location.pathname + location.search,
          )}
        >
          子任务
        </Link>
      </div>
    );
  },
}));
function Surface() {
  const location = useLocation();
  const [pageDirty, setPageDirty] = useState(false);
  return (
    <UnsavedNavigationProvider>
      <UnsavedNavigation dirty={pageDirty} />
      <button onClick={() => setPageDirty(true)}>修改背景需求</button>
      <p data-testid="location">{location.pathname + location.search}</p>
      <Link to={taskDialogPath(tenantA, otherProject, taskA, location.pathname + location.search)}>
        打开跨项目任务
      </Link>
      <Outlet />
      <TaskDetailDialogHost />
    </UnsavedNavigationProvider>
  );
}
function harness(entry: string, cachedProject?: { projectId: string; name: string }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  if (cachedProject)
    client.setQueryData(['project', tenantA, cachedProject.projectId], {
      name: cachedProject.name,
    });
  const router = createMemoryRouter(
    [
      {
        element: <Surface />,
        children: [
          { path: '/organizations/:tenantId/workbench', element: <p>工作台原内容</p> },
          {
            path: '/organizations/:tenantId/projects/:projectId/tasks',
            element: <p>任务列表原内容</p>,
          },
          {
            path: '/organizations/:tenantId/projects/:projectId/tasks/:taskId',
            element: <TaskDetailRedirect />,
          },
        ],
      },
    ],
    { initialEntries: [entry] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}
beforeEach(() => {
  mocks.read.mockReset().mockResolvedValue({ name: '目标项目' });
  mocks.detail.mockClear();
});
describe('shared task detail dialog', () => {
  it('keeps the header fixed and scrolls only the content area', async () => {
    harness(taskDialogPath(tenantA, projectA, taskA, `/organizations/${tenantA}/workbench`));
    await screen.findByText(`完整任务 ${taskA}`);
    const dialog = screen.getByRole('dialog', { name: '任务详情' });
    expect(dialog).toHaveClass('flex', 'overflow-hidden');
    const header = dialog.querySelector('[data-slot="dialog-header"]');
    expect(header).not.toBeNull();
    expect(header?.querySelector('[data-slot=dialog-title]')).toHaveAccessibleName('任务详情');
    expect(header).toHaveClass('border-b');
    expect(header?.querySelector('button, [role="button"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: '关闭' })).toBeInTheDocument();
    const scrollArea = header!.nextElementSibling;
    expect(scrollArea).toHaveClass('min-h-0', 'flex-1', 'overflow-hidden');
    expect(scrollArea?.querySelector('[data-slot=scroll-area-viewport]')).toBeInTheDocument();
    expect(scrollArea).toHaveTextContent(`完整任务 ${taskA}`);
    expect(header!.contains(screen.getByText(`完整任务 ${taskA}`))).toBe(false);
    expect(dialog.querySelector('[data-slot="task-detail-footer"]')).not.toBeInTheDocument();
  });
  it('preserves a background draft while viewing a task and still guards leaving the background page', async () => {
    const source = `/organizations/${tenantA}/workbench?wbGroup=today`;
    const router = harness(source);
    fireEvent.click(screen.getByText('修改背景需求'));
    fireEvent.click(screen.getByText('打开跨项目任务'));
    await screen.findByText(`完整任务 ${taskA}`);
    expect(screen.queryByRole('dialog', { name: '放弃未保存的修改？' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '任务详情' })).not.toBeInTheDocument(),
    );
    await router.navigate(source + '&view=all');
    await screen.findByRole('dialog', { name: '放弃未保存的修改？' });
    fireEvent.click(screen.getByText('继续编辑'));
    expect(screen.getByTestId('location')).toHaveTextContent(source);
  });
  it('guards unsaved editors nested inside the task dialog', async () => {
    harness(taskDialogPath(tenantA, otherProject, taskA, `/organizations/${tenantA}/workbench`));
    fireEvent.click(await screen.findByText('修改工时草稿'));
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await screen.findByRole('dialog', { name: '放弃未保存的修改？' });
    fireEvent.click(screen.getByText('继续编辑'));
    expect(screen.getByText(`完整任务 ${taskA}`)).toBeInTheDocument();
  });
  it('keeps workbench filters, loads the target project and closes in place', async () => {
    harness(`/organizations/${tenantA}/workbench?view=all&wbGroup=today`);
    fireEvent.click(screen.getByText('打开跨项目任务'));
    await screen.findByText(`完整任务 ${taskA}`);
    expect(mocks.read).toHaveBeenCalledWith(tenantA, otherProject);
    expect(mocks.detail).toHaveBeenCalledWith(tenantA, otherProject, taskA);
    expect(screen.getByText('工作台原内容')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '任务详情' })).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId('location')).toHaveTextContent(
      `/organizations/${tenantA}/workbench?view=all&wbGroup=today`,
    );
  });
  it('restores old links into a list background and blocks closing or back with unsaved edits', async () => {
    const router = harness(`/organizations/${tenantA}/projects/${projectA}/tasks/${taskA}`);
    await screen.findByText(`完整任务 ${taskA}`);
    expect(screen.getByText('任务列表原内容')).toBeInTheDocument();
    fireEvent.click(screen.getByText('修改任务'));
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await screen.findByRole('dialog', { name: '放弃未保存的修改？' });
    fireEvent.click(screen.getByText('继续编辑'));
    expect(screen.getByText(`完整任务 ${taskA}`)).toBeInTheDocument();
    fireEvent.click(screen.getByText('子任务'));
    await screen.findByRole('dialog', { name: '放弃未保存的修改？' });
    fireEvent.click(screen.getByText('放弃并离开'));
    await screen.findByText(`完整任务 ${otherTask}`);
    expect(screen.getAllByRole('dialog', { name: '任务详情' })).toHaveLength(1);
    await router.navigate(-1);
    await screen.findByText(`完整任务 ${taskA}`);
  });
  it('does not mount task content when project access is denied', async () => {
    mocks.read.mockRejectedValue(new ApiError(403, serverErrorCodes.FORBIDDEN, 'access denied'));
    harness(taskDialogPath(tenantA, otherProject, taskA, `/organizations/${tenantA}/workbench`), {
      projectId: otherProject,
      name: '已撤权的旧项目名',
    });
    const notice = await screen.findByRole('alertdialog', { name: '暂时无法访问这些项目' });
    fireEvent.click(within(notice).getByRole('button', { name: '知道了' }));
    expect(await screen.findByRole('button', { name: '重新加载' })).toBeVisible();
    expect(mocks.detail).not.toHaveBeenCalled();
    expect(screen.queryByText(/已撤权的旧项目名/)).not.toBeInTheDocument();
  });
  it('removes only the modal parameters after deletion and refresh restores query links', async () => {
    harness(
      taskDialogPath(
        tenantA,
        projectA,
        taskA,
        `/organizations/${tenantA}/projects/${projectA}/tasks?priority=P1`,
      ),
    );
    await screen.findByText(`完整任务 ${taskA}`);
    fireEvent.click(screen.getByText('删除成功'));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '任务详情' })).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId('location')).toHaveTextContent(
      `/organizations/${tenantA}/projects/${projectA}/tasks?priority=P1`,
    );
  });
});
