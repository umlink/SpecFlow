import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import * as api from './api';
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
});
function harness() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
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
    await screen.findByText('该成员还有未完成的需求或任务');
    expect(api.removeProjectMember).toHaveBeenCalledWith(
      tenantA,
      projectA,
      '00000000-0000-4000-8000-000000000004',
      false,
      expect.any(String),
    );
    fireEvent.click(screen.getByRole('button', { name: '确认未分配并移除' }));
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
    await screen.findByText('没有管理权限');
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
  });
  vi.mocked(api.listTenantMemberDirectory).mockResolvedValue([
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
