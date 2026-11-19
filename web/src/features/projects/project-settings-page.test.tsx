import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import * as api from './api';
import { listLabels } from '@/features/labels/api';
import { projectKeys } from './queries';
import type { Project } from './schemas';
import { ProjectSettingsPage } from './project-settings-page';
import {
  leaderId,
  member,
  memberList,
  project,
  projectA,
  tenantA,
} from './project-fixtures.test-support';

vi.mock('./api');
vi.mock('@/features/labels/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/labels/api')>()),
  listLabels: vi.fn(),
}));
beforeEach(() => {
  // Keep the real labels panel without an unrelated authenticated HTTP request.
  vi.mocked(listLabels).mockReset().mockResolvedValue({ items: [], total: 0, canManage: true });
  vi.mocked(api.getProjectManagement).mockReset().mockResolvedValue(project());
  vi.mocked(api.listProjectMembers)
    .mockReset()
    .mockResolvedValue(
      memberList([member({ userId: leaderId, displayName: '林沐', role: 'leader' }), member()]),
    );
  vi.mocked(api.updateProject).mockReset();
  vi.mocked(api.removeProjectMember).mockReset().mockResolvedValue(undefined);
  vi.mocked(api.addProjectMember).mockReset();
  vi.mocked(api.transferProjectLeader).mockReset();
  vi.mocked(api.archiveProject).mockReset();
  vi.mocked(api.restoreProject).mockReset();
  vi.mocked(api.updateProjectMemberRole).mockReset();
});
function harness(
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }),
) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/organizations/${tenantA}/projects/${projectA}/settings`]}>
        <Routes>
          <Route
            path="/organizations/:tenantId/projects/:projectId/settings"
            element={<ProjectSettingsPage />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
describe('project settings page', () => {
  it('lets project admins maintain members without exposing governance actions', async () => {
    vi.mocked(api.getProjectManagement).mockResolvedValue(
      project({ canManage: true, canGovern: false }),
    );
    vi.mocked(api.listProjectMembers).mockResolvedValue(
      memberList([
        member({ userId: leaderId, displayName: '林沐', role: 'leader' }),
        member({
          userId: '00000000-0000-4000-8000-000000000088',
          displayName: '另一位管理员',
          role: 'admin',
        }),
        member(),
      ]),
    );
    harness();
    await screen.findByText('另一位管理员');
    expect(screen.getByText('管理员')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '添加成员' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: '移除' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: '设为负责人' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '设为管理员' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '取消管理员' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '归档项目' })).not.toBeInTheDocument();
  });

  it('assigns an administrator with the selected project version and refreshes capabilities', async () => {
    vi.mocked(api.updateProjectMemberRole).mockResolvedValue(member({ role: 'admin' }));
    harness();
    fireEvent.click(await screen.findByRole('button', { name: '设为管理员' }));
    await screen.findByText(/包括全部成员工时/);
    fireEvent.click(screen.getByRole('button', { name: '确认设为管理员' }));
    await waitFor(() =>
      expect(api.updateProjectMemberRole).toHaveBeenCalledWith(
        tenantA,
        projectA,
        '00000000-0000-4000-8000-000000000004',
        'admin',
        0,
        expect.any(String),
      ),
    );
    await waitFor(() => expect(api.getProjectManagement).toHaveBeenCalledTimes(2));
  });

  it('requires an explicit refresh after a member-role version conflict', async () => {
    vi.mocked(api.updateProjectMemberRole).mockRejectedValue(
      new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'conflict'),
    );
    harness();
    fireEvent.click(await screen.findByRole('button', { name: '设为管理员' }));
    fireEvent.click(screen.getByRole('button', { name: '确认设为管理员' }));
    await screen.findByText('项目或成员角色已被更新，请刷新后重新选择。');
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(api.updateProjectMemberRole).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: '确认设为管理员' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '刷新成员列表' }));
    await waitFor(() => expect(api.getProjectManagement).toHaveBeenCalledTimes(2));
    expect(api.updateProjectMemberRole).toHaveBeenCalledTimes(1);
  });

  it('removes governance controls when refreshed capabilities are revoked', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    harness(client);
    await screen.findByRole('button', { name: '设为管理员' });
    act(() => {
      client.setQueryData(projectKeys.management(tenantA, projectA), project({ canGovern: false }));
    });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: '设为管理员' })).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole('button', { name: '归档项目' })).not.toBeInTheDocument();
  });

  it('saves basic info with the optimistic-lock version', async () => {
    vi.mocked(api.updateProject).mockResolvedValueOnce(project({ version: 1 }));
    harness();
    await screen.findByText('基本信息');
    fireEvent.change(screen.getByLabelText('项目名称'), { target: { value: '协作平台 2' } });
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
    await waitFor(() => {
      expect(api.updateProject).toHaveBeenCalledWith(
        tenantA,
        projectA,
        expect.objectContaining({ name: '协作平台 2' }),
        0,
      );
    });
  });
  it('explains version conflicts and reloads the latest project', async () => {
    vi.mocked(api.updateProject).mockRejectedValueOnce(
      new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'Version conflict.'),
    );
    harness();
    await screen.findByText('基本信息');
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
    await screen.findByText('项目信息已被他人更新，请刷新后重试。');
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(api.updateProject).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: '加载最新内容' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '加载最新内容' }));
    await waitFor(() => {
      expect(vi.mocked(api.getProjectManagement)).toHaveBeenCalledTimes(2);
    });
  });
  it('requires explicit unassignment confirmation before removing a member', async () => {
    harness();
    await screen.findByText('林沐');
    expect(screen.getAllByRole('button', { name: '移除' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '移除' }));
    await screen.findByText('移除项目成员');
    vi.mocked(api.removeProjectMember).mockRejectedValueOnce(
      new ApiError(409, serverErrorCodes.STATE_CONFLICT, 'Reassign or confirm.'),
    );
    fireEvent.click(screen.getByRole('button', { name: '移除成员' }));
    const confirmation = await screen.findByRole('alertdialog', {
      name: '该成员还有未完成的需求或任务',
    });
    expect(confirmation).toHaveAttribute('data-feedback-type', 'confirm');
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    expect(api.removeProjectMember).toHaveBeenCalledTimes(1);
    fireEvent.click(within(confirmation).getByRole('button', { name: '取消' }));
    expect(api.removeProjectMember).toHaveBeenCalledTimes(1);
    expect(api.removeProjectMember).toHaveBeenCalledWith(
      tenantA,
      projectA,
      '00000000-0000-4000-8000-000000000004',
      false,
      expect.any(String),
    );
    fireEvent.click(screen.getByRole('button', { name: '确认未分配并移除' }));
    const reopened = await screen.findByRole('alertdialog', {
      name: '该成员还有未完成的需求或任务',
    });
    expect(api.removeProjectMember).toHaveBeenCalledTimes(1);
    fireEvent.click(within(reopened).getByRole('button', { name: '确认未分配并移除' }));
    await waitFor(() => {
      expect(api.removeProjectMember).toHaveBeenLastCalledWith(
        tenantA,
        projectA,
        '00000000-0000-4000-8000-000000000004',
        true,
        expect.any(String),
      );
    });
    expect(api.removeProjectMember).toHaveBeenCalledTimes(2);
  });
  it('shows a permission notice when management access is denied', async () => {
    vi.mocked(api.getProjectManagement).mockRejectedValueOnce(
      new ApiError(403, serverErrorCodes.FORBIDDEN, 'Denied'),
    );
    harness();
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('没有管理权限');
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(screen.getByRole('link', { name: '返回项目概览' })).toBeInTheDocument();
  });
});

it('excludes already joined members from later pages when adding a project member', async () => {
  const joined = '00000000-0000-4000-8000-000000000099',
    fresh = '00000000-0000-4000-8000-000000000098';
  const directory = (id: string, name: string) => ({
    id,
    userId: id,
    role: 'member',
    status: 'active',
    displayName: name,
    email: id + '@test.invalid',
    username: id,
    joinedAt: '2026-11-01T00:00:00Z',
  });
  vi.mocked(api.listProjectMemberAddCandidates).mockResolvedValue([
    directory(joined, '后页已加入成员'),
    directory(fresh, '可添加成员'),
  ]);
  vi.mocked(api.listProjectMembers).mockImplementation((_tenant, _project, query) =>
    Promise.resolve(
      query.limit === 100
        ? query.offset === 0
          ? memberList([member({ userId: leaderId })], { total: 101, limit: 100 })
          : memberList([member({ userId: joined })], { total: 101, offset: 100, limit: 100 })
        : memberList([member({ userId: leaderId })], { total: 101 }),
    ),
  );
  harness();
  fireEvent.click(await screen.findByRole('button', { name: '添加成员' }));
  await screen.findByText('可添加成员');
  expect(screen.queryByText('后页已加入成员')).not.toBeInTheDocument();
  expect(api.listProjectMembers).toHaveBeenCalledWith(
    tenantA,
    projectA,
    { q: '', offset: 100, limit: 100 },
    expect.any(AbortSignal),
  );
});

it('keeps the confirmed save while its refetch is pending, then saves the next edit with the new version', async () => {
  let release: (value: Project) => void = () => undefined;
  const read = new Promise<Project>((resolve) => {
    release = resolve;
  });
  vi.mocked(api.getProjectManagement)
    .mockReset()
    .mockResolvedValueOnce(project())
    .mockImplementationOnce(() => read)
    .mockResolvedValue(project({ name: '协作平台 2', version: 1 }));
  vi.mocked(api.updateProject)
    .mockResolvedValueOnce(project({ name: '协作平台 2', version: 1 }))
    .mockResolvedValueOnce(project({ name: '继续编辑', version: 2 }));
  harness();
  const input = await screen.findByLabelText('项目名称');
  fireEvent.change(input, { target: { value: '协作平台 2' } });
  fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
  await waitFor(() => expect(api.getProjectManagement).toHaveBeenCalledTimes(2));
  expect(input).toHaveValue('协作平台 2');
  fireEvent.change(input, { target: { value: '继续编辑' } });
  await act(async () => {
    release(project({ name: '协作平台 2', version: 1 }));
    await read;
  });
  await waitFor(() => expect(screen.getByRole('button', { name: '保存修改' })).toBeEnabled());
  expect(input).toHaveValue('继续编辑');
  fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
  await waitFor(() =>
    expect(api.updateProject).toHaveBeenLastCalledWith(
      tenantA,
      projectA,
      expect.objectContaining({ name: '继续编辑' }),
      1,
    ),
  );
});

it('retains the confirmed save if its background refetch fails', async () => {
  vi.mocked(api.getProjectManagement)
    .mockReset()
    .mockResolvedValueOnce(project())
    .mockRejectedValue(new ApiError(503, serverErrorCodes.DEPENDENCY_UNAVAILABLE, 'offline'));
  vi.mocked(api.updateProject).mockResolvedValue(project({ name: '已保存的新名称', version: 1 }));
  harness();
  fireEvent.change(await screen.findByLabelText('项目名称'), {
    target: { value: '已保存的新名称' },
  });
  fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
  await screen.findByText('项目信息刷新失败', {}, { timeout: 3000 });
  expect(screen.getByLabelText('项目名称')).toHaveValue('已保存的新名称');
  expect(screen.queryByText('保存项目信息未完成，请重试。')).not.toBeInTheDocument();
});

it('accepts a newer project version only while the form is pristine', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  harness(client);
  await screen.findByLabelText('项目名称');
  act(() => {
    client.setQueryData(
      projectKeys.management(tenantA, projectA),
      project({ name: '最新名称', version: 3 }),
    );
  });
  await waitFor(() => expect(screen.getByLabelText('项目名称')).toHaveValue('最新名称'));
  vi.mocked(api.updateProject).mockResolvedValue(project({ version: 4 }));
  fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
  await waitFor(() =>
    expect(api.updateProject).toHaveBeenCalledWith(tenantA, projectA, expect.any(Object), 3),
  );
});

it('retains a dirty draft and its original version when a newer project arrives', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  harness(client);
  fireEvent.change(await screen.findByLabelText('项目名称'), { target: { value: '未保存草稿' } });
  act(() => {
    client.setQueryData(
      projectKeys.management(tenantA, projectA),
      project({ name: '他人的新名称', version: 3 }),
    );
  });
  expect(screen.getByLabelText('项目名称')).toHaveValue('未保存草稿');
  vi.mocked(api.updateProject).mockRejectedValue(
    new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'conflict'),
  );
  fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
  await screen.findByText('项目信息已被他人更新，请刷新后重试。');
  expect(api.updateProject).toHaveBeenCalledWith(
    tenantA,
    projectA,
    expect.objectContaining({ name: '未保存草稿' }),
    0,
  );
  expect(screen.getByLabelText('项目名称')).toHaveValue('未保存草稿');
});

it('hides cached management content when a refetch reports lost permission', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  harness(client);
  await screen.findByLabelText('项目名称');
  vi.mocked(api.getProjectManagement).mockRejectedValue(
    new ApiError(403, serverErrorCodes.FORBIDDEN, 'denied'),
  );
  await act(async () => {
    await client.invalidateQueries({ queryKey: projectKeys.management(tenantA, projectA) });
  });
  await screen.findByText('没有管理权限');
  expect(screen.queryByLabelText('项目名称')).not.toBeInTheDocument();
});

// jsdom has no layout viewport; exercise every row while browser tests cover virtualization.
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => 40 + count * 56,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        size: 56,
        start: 40 + index * 56,
        end: 40 + (index + 1) * 56,
      })),
  }),
}));
