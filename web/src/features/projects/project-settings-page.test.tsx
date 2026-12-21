import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ApiError } from '@/lib/api/client';
import { clientErrorCodes, serverErrorCodes } from '@/lib/api/error-codes';
import * as api from './api';
import * as robot from './project-webhook-api';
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
vi.mock('./project-webhook-api', async (importOriginal) => ({
  ...(await importOriginal<typeof robot>()),
  saveWebhook: vi.fn(),
  testWebhook: vi.fn(),
}));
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
  vi.mocked(api.listProjectMemberAddCandidates).mockReset().mockResolvedValue([]);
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

async function chooseAdminRole() {
  fireEvent.click(await screen.findByRole('button', { name: '修改 陈汐 的角色' }));
  fireEvent.click(await screen.findByRole('menuitemradio', { name: '管理员' }));
}

describe('project settings page', () => {
  it('tests a draft without saving it, clears the address on save and preserves edits on conflict', async () => {
    vi.mocked(api.getProjectManagement).mockResolvedValue(project({ canManageWebhook: true }));
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity, retry: false } },
    });
    const config = {
      enabled: false,
      version: 0,
      available: true,
      provider: null,
      lastDelivery: null,
      lastDeliveryAt: null,
    };
    client.setQueryData(robot.projectWebhookQuery(tenantA, projectA).queryKey, config);
    vi.mocked(robot.testWebhook).mockResolvedValue({ result: 'accepted' });
    vi.mocked(robot.saveWebhook)
      .mockRejectedValueOnce(new ApiError(401, serverErrorCodes.AUTH_REQUIRED, 'Expired'))
      .mockResolvedValueOnce({ ...config, version: 1, enabled: true, provider: 'wecom' })
      .mockRejectedValueOnce(new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'Conflict'));
    harness(client);
    const section = within(await screen.findByRole('region', { name: '消息通知' }));
    const address = section.getByLabelText('机器人 Webhook 地址');
    const webhookUrl = 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=test-only';
    const save = section.getByRole('button', { name: '保存通知设置' });
    expect(save).toBeDisabled();
    fireEvent.change(address, { target: { value: webhookUrl } });
    fireEvent.click(section.getByRole('button', { name: '测试通知' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('测试消息已发送');
    expect(robot.testWebhook).toHaveBeenCalledWith(tenantA, projectA, { version: 0, webhookUrl });
    expect(robot.saveWebhook).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    fireEvent.click(section.getByRole('checkbox'));
    fireEvent.click(save);
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('登录凭据已过期');
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(robot.saveWebhook).toHaveBeenCalledTimes(1);
    expect(address).toHaveValue(webhookUrl);
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => expect(address).toHaveValue(''));
    expect(robot.saveWebhook).toHaveBeenCalledWith(tenantA, projectA, {
      enabled: true,
      version: 0,
      webhookUrl,
    });
    expect(section.getByText('企业微信 · 已启用')).toBeVisible();
    fireEvent.change(address, { target: { value: webhookUrl + '-new' } });
    fireEvent.click(save);
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('请核对最新设置');
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(address).toHaveValue(webhookUrl + '-new');
    expect(save).toBeDisabled();
    expect(section.getByRole('button', { name: '刷新核对' })).toBeEnabled();
  });
  it('keeps the member table headers visible while loading the page and member rows', async () => {
    let resolveProject: (value: Project) => void = () => undefined;
    let resolveMembers: (value: ReturnType<typeof memberList>) => void = () => undefined;
    vi.mocked(api.getProjectManagement).mockReturnValue(
      new Promise((resolve) => {
        resolveProject = resolve;
      }),
    );
    vi.mocked(api.listProjectMembers).mockReturnValue(
      new Promise((resolve) => {
        resolveMembers = resolve;
      }),
    );
    harness();

    expect(screen.getByText('正在加载项目设置')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: '项目成员' });
    expect(within(table).getByText('账号状态')).toBeVisible();
    expect(table.querySelector('tbody tr[aria-hidden="true"]')).toBeInTheDocument();

    resolveProject(project());
    await screen.findByRole('textbox', { name: '项目名称' });
    const memberTable = screen.getByRole('table', { name: '项目成员' });
    expect(within(memberTable).getByText('账号状态')).toBeVisible();
    expect(memberTable.querySelector('tbody tr[aria-hidden="true"]')).toBeInTheDocument();

    resolveMembers(memberList([member()]));
    expect(await within(memberTable).findByText('陈汐')).toBeVisible();
    expect(memberTable.querySelector('tbody tr[aria-hidden="true"]')).not.toBeInTheDocument();
  });

  it('shows settings in one page with a capped member table below project governance', async () => {
    harness();
    const basic = await screen.findByRole('region', { name: '基本信息' });
    const members = screen.getByRole('group', { name: '项目成员' });
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(['基本信息', '归档项目', '项目成员']);
    const title = within(basic).getByRole('textbox', { name: '项目名称' });
    expect(title).toHaveAttribute('data-slot', 'title-input');
    const viewport = await within(members).findByRole('region', { name: '项目成员滚动区域' });
    expect(viewport.parentElement).toHaveStyle({ maxHeight: '392px' });
    await within(viewport).findByText('陈汐');
    fireEvent.change(title, { target: { value: '未保存的项目名' } });
    fireEvent.change(within(members).getByRole('textbox', { name: '搜索项目成员' }), {
      target: { value: '林' },
    });
    fireEvent.click(within(members).getByRole('button', { name: '搜索' }));
    await waitFor(() =>
      expect(api.listProjectMembers).toHaveBeenCalledWith(
        tenantA,
        projectA,
        { q: '林', offset: 0, limit: 20 },
        expect.any(AbortSignal),
      ),
    );
    expect(title).toHaveValue('未保存的项目名');
    expect(api.updateProject).not.toHaveBeenCalled();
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
    const basic = await screen.findByRole('region', { name: '基本信息' });
    expect(screen.queryByRole('button', { name: '归档项目' })).not.toBeInTheDocument();
    expect(within(basic).getByText('林沐')).toBeVisible();
    expect(screen.queryByRole('button', { name: '项目转交' })).not.toBeInTheDocument();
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
    const basic = within(screen.getByRole('region', { name: '基本信息' }));
    expect(basic.getByText('林沐')).toBeVisible();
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
    expect(await basic.findByText('陈汐')).toBeVisible();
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
    await screen.findByRole('button', { name: '修改 陈汐 的角色' });
    act(() => {
      client.setQueryData(projectKeys.management(tenantA, projectA), project({ canGovern: false }));
    });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: '修改 陈汐 的角色' })).not.toBeInTheDocument(),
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
    const members = await screen.findByRole('group', { name: '项目成员' });
    await within(members).findByText('林沐');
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

it('adds selected members across pages and retries only the unconfirmed member', async () => {
  const candidates = Array.from({ length: 9 }, (_, index) =>
    member({
      userId: `00000000-0000-4000-8000-${String(index + 100).padStart(12, '0')}`,
      displayName: `候选成员${index + 1}`,
    }),
  );
  const first = candidates[0];
  const last = candidates.at(-1);
  if (!first || !last) throw new Error('Missing member fixtures');
  vi.mocked(api.listProjectMemberAddCandidates).mockResolvedValue(candidates);
  vi.mocked(api.addProjectMember)
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(new ApiError(null, clientErrorCodes.NETWORK_ERROR, 'offline'))
    .mockResolvedValueOnce(last);
  harness();

  fireEvent.click(await screen.findByRole('button', { name: '添加成员' }));
  const dialog = await screen.findByRole('dialog', { name: '添加项目成员' });
  const controls = within(dialog);
  expect(controls.getByRole('button', { name: '添加成员' })).toBeDisabled();
  fireEvent.click(await controls.findByRole('checkbox', { name: '选择 候选成员1' }));
  expect(controls.getByRole('checkbox', { name: '选择本页候选成员' })).toHaveAttribute(
    'aria-checked',
    'mixed',
  );
  fireEvent.click(controls.getByRole('button', { name: '下一页' }));
  fireEvent.click(await controls.findByRole('checkbox', { name: '选择 候选成员9' }));
  fireEvent.change(controls.getByRole('textbox', { name: '搜索候选成员' }), {
    target: { value: '候选成员1' },
  });
  expect(controls.getByText('已选 2 人')).toBeVisible();
  fireEvent.click(controls.getByRole('button', { name: '添加成员' }));

  const notice = await screen.findByRole('alertdialog', { name: '部分成员未完成添加' });
  expect(notice).toHaveAttribute('data-feedback-type', 'warning');
  expect(notice).toHaveTextContent('已添加 1 人');
  expect(notice).toHaveTextContent('候选成员9');
  fireEvent.click(within(notice).getByRole('button', { name: '知道了' }));
  expect(await controls.findByText('已选 1 人')).toBeVisible();
  fireEvent.click(controls.getByRole('button', { name: '添加成员' }));
  await waitFor(() => expect(dialog).not.toBeInTheDocument());

  const calls = vi.mocked(api.addProjectMember).mock.calls;
  expect(calls.map((call) => call[2])).toEqual([first.userId, last.userId, last.userId]);
  expect(calls[0]?.[3]).not.toBe(calls[1]?.[3]);
  expect(calls[2]?.[3]).toBe(calls[1]?.[3]);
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
