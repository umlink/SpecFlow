import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ApiError } from '@/lib/api/client';
import { clientErrorCodes, serverErrorCodes } from '@/lib/api/error-codes';
import * as api from './api';
import { projectKeys } from './queries';
import type { Project } from './schemas';
import { ProjectSettingsPage } from './project-settings-page';
import {
  leaderId,
  member,
  memberId,
  memberList,
  project,
  projectA,
  tenantA,
} from './project-fixtures.test-support';

vi.mock('./api');
beforeEach(() => {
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

async function openMembersTab() {
  fireEvent.click(await screen.findByRole('tab', { name: '项目成员' }));
}

async function chooseAdminRole() {
  fireEvent.click(await screen.findByRole('button', { name: '修改 陈汐 的角色' }));
  fireEvent.click(await screen.findByRole('menuitemradio', { name: '管理员' }));
}

describe('project settings page', () => {
  it('defaults to basic info and preserves drafts across both settings tabs', async () => {
    harness();
    const basicTab = await screen.findByRole('tab', { name: '基本信息', selected: true });
    const membersTab = screen.getByRole('tab', { name: '项目成员', selected: false });
    expect(screen.getAllByRole('tab')).toEqual([basicTab, membersTab]);
    expect(screen.getByRole('tablist')).toHaveAttribute('data-variant', 'line');
    expect(screen.queryByRole('heading', { name: '项目设置' })).not.toBeInTheDocument();
    const basicPanel = screen.getByRole('tabpanel', { name: '基本信息' });
    expect(within(basicPanel).getByRole('button', { name: '归档项目' })).toBeVisible();
    expect(api.listProjectMembers).not.toHaveBeenCalled();

    fireEvent.change(within(basicPanel).getByRole('textbox', { name: '项目名称' }), {
      target: { value: '未保存的项目名' },
    });
    fireEvent.click(membersTab);
    const search = screen.getByRole('textbox', { name: '搜索项目成员' });
    fireEvent.change(search, { target: { value: '林' } });
    expect(membersTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('textbox', { name: '项目名称' })).not.toBeInTheDocument();

    fireEvent.click(basicTab);
    expect(screen.getByRole('textbox', { name: '项目名称' })).toHaveValue('未保存的项目名');
    fireEvent.click(membersTab);
    expect(screen.getByRole('textbox', { name: '搜索项目成员' })).toHaveValue('林');
  });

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
        { ...member(), username: 'chenxi', accountStatus: 'disabled' },
      ]),
    );
    harness();
    const basicTab = await screen.findByRole('tab', { name: '基本信息', selected: true });
    expect(basicTab).toBeVisible();
    expect(screen.queryByRole('button', { name: '归档项目' })).not.toBeInTheDocument();
    expect(screen.getByText('林沐')).toBeVisible();
    expect(screen.queryByRole('button', { name: '项目转交' })).not.toBeInTheDocument();
    await openMembersTab();
    await screen.findByText('另一位管理员');
    expect(screen.getByText('管理员')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '添加成员' })).toBeInTheDocument();
    expect(screen.getByText('chenxi')).toBeVisible();
    expect(screen.getByText('已停用')).toBeVisible();
    expect(screen.getAllByRole('button', { name: /^移除 / })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: '设为负责人' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /的角色/ })).not.toBeInTheDocument();
  });

  it('transfers ownership from basic info with a searchable member and keeps the draft', async () => {
    const transferred = project({ version: 1, leader: { id: memberId, displayName: '陈汐' } });
    vi.mocked(api.getProjectManagement)
      .mockResolvedValueOnce(project())
      .mockResolvedValue(transferred);
    vi.mocked(api.transferProjectLeader).mockResolvedValue(transferred);
    vi.mocked(api.updateProject).mockResolvedValue(project({ ...transferred, version: 2 }));
    harness();

    fireEvent.change(await screen.findByRole('textbox', { name: '项目名称' }), {
      target: { value: '未保存的项目名' },
    });
    expect(screen.getByText('林沐')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '项目转交' }));
    const dialog = await screen.findByRole('dialog', { name: '项目转交' });
    expect(within(dialog).getByRole('button', { name: '确认转交' })).toBeDisabled();
    fireEvent.click(within(dialog).getByLabelText('新负责人', { exact: true }));
    await screen.findByRole('option', { name: '陈汐' });
    expect(screen.queryByRole('option', { name: '林沐' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('新负责人搜索', { exact: true }), {
      target: { value: '陈' },
    });
    const candidate = await screen.findByRole('option', { name: '陈汐' });
    expect(api.listProjectMembers).toHaveBeenLastCalledWith(
      tenantA,
      projectA,
      { q: '陈', offset: 0, limit: 10 },
      expect.any(AbortSignal),
    );
    fireEvent.click(candidate);
    expect(api.transferProjectLeader).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: '确认转交' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '项目转交' })).not.toBeInTheDocument(),
    );
    expect(await screen.findByText('陈汐')).toBeVisible();
    expect(api.transferProjectLeader).toHaveBeenCalledWith(
      tenantA,
      projectA,
      memberId,
      0,
      expect.any(String),
    );
    expect(screen.getByRole('textbox', { name: '项目名称' })).toHaveValue('未保存的项目名');
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
    await waitFor(() =>
      expect(api.updateProject).toHaveBeenCalledWith(
        tenantA,
        projectA,
        expect.objectContaining({ name: '未保存的项目名' }),
        1,
      ),
    );
  });

  it('preserves a transfer request on unknown outcomes and requires review on conflict', async () => {
    vi.mocked(api.transferProjectLeader)
      .mockRejectedValueOnce(new ApiError(null, clientErrorCodes.NETWORK_ERROR, 'offline'))
      .mockRejectedValueOnce(new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'conflict'));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    harness(client);
    fireEvent.click(await screen.findByRole('button', { name: '项目转交' }));
    const dialog = await screen.findByRole('dialog', { name: '项目转交' });
    fireEvent.click(within(dialog).getByLabelText('新负责人', { exact: true }));
    fireEvent.click(await screen.findByRole('option', { name: '陈汐' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '确认转交' }));
    const uncertain = await screen.findByRole('alertdialog');
    expect(uncertain).toHaveAttribute('data-feedback-type', 'warning');
    fireEvent.click(within(uncertain).getByRole('button', { name: '知道了' }));
    act(() => {
      client.setQueryData(projectKeys.management(tenantA, projectA), project({ version: 1 }));
    });
    fireEvent.click(await screen.findByRole('button', { name: '重试转交' }));
    await screen.findByText('项目信息已更新，请刷新后重新选择。');
    expect(api.transferProjectLeader).toHaveBeenCalledTimes(2);
    expect(vi.mocked(api.transferProjectLeader).mock.calls[1]).toEqual(
      vi.mocked(api.transferProjectLeader).mock.calls[0],
    );
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(await screen.findByRole('button', { name: '刷新项目' })).toBeVisible();
    expect(screen.queryByRole('button', { name: '确认转交' })).not.toBeInTheDocument();
  });

  it('assigns an administrator with the selected project version and refreshes capabilities', async () => {
    vi.mocked(api.updateProjectMemberRole).mockResolvedValue(member({ role: 'admin' }));
    harness();
    await openMembersTab();
    await chooseAdminRole();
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
    await openMembersTab();
    await chooseAdminRole();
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
    expect(await screen.findByRole('button', { name: '归档项目' })).toBeVisible();
    await openMembersTab();
    await screen.findByRole('button', { name: '修改 陈汐 的角色' });
    act(() => {
      client.setQueryData(projectKeys.management(tenantA, projectA), project({ canGovern: false }));
    });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: '修改 陈汐 的角色' })).not.toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('tab', { name: '基本信息' }));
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
    await openMembersTab();
    await within(screen.getByRole('tabpanel', { name: '项目成员' })).findByText('林沐');
    expect(screen.getAllByRole('button', { name: /^移除 / })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '移除 陈汐' }));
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
  await openMembersTab();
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
