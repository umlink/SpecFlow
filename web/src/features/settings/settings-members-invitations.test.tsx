import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import userEvent from '@testing-library/user-event';
import * as api from './api';
import { MembersPanel } from './settings-members-panel';
import { InvitationsPanel } from './settings-invitations-panel';

vi.mock('./api');
let viewerRole = 'owner';
vi.mock('@/lib/auth/session', () => ({
  useSession: () => ({
    status: 'authenticated',
    user: { id: '01900000-0000-7000-8000-000000000001', displayName: '演示负责人' },
    tenants: [
      {
        id: '01900000-0000-7000-8000-000000000002',
        name: '演示组织',
        status: 'active',
        role: viewerRole,
        membershipStatus: 'active',
        version: 4,
      },
    ],
    error: null,
  }),
  recoverSession: vi.fn().mockResolvedValue(undefined),
}));

const tenantId = '01900000-0000-7000-8000-000000000002';
const ownerId = '01900000-0000-7000-8000-000000000001';
const adminId = '01900000-0000-7000-8000-000000000041';
function member(overrides: Record<string, unknown> = {}) {
  return {
    id: '01900000-0000-7000-8000-000000000051',
    userId: adminId,
    role: 'member',
    status: 'active',
    displayName: '林沐',
    email: 'lin@example.test',
    username: 'lin',
    ...overrides,
  };
}
function memberList(items: ReturnType<typeof member>[]) {
  return { items, total: items.length, offset: 0, limit: 20 };
}
beforeEach(() => {
  vi.mocked(api.listTenantMembers)
    .mockReset()
    .mockResolvedValue(
      memberList([
        member({ id: ownerId, userId: ownerId, role: 'owner', displayName: '演示负责人' }),
        member(),
      ]),
    );
  vi.mocked(api.disableMember)
    .mockReset()
    .mockResolvedValue(member({ status: 'disabled' }));
  vi.mocked(api.removeMember)
    .mockReset()
    .mockResolvedValue(member({ status: 'removed' }));
  vi.mocked(api.restoreMember).mockReset().mockResolvedValue(member());
  vi.mocked(api.changeMemberRole)
    .mockReset()
    .mockResolvedValue(member({ role: 'admin' }));
  vi.mocked(api.listTenantInvitations)
    .mockReset()
    .mockResolvedValue({ items: [], total: 0, offset: 0, limit: 20 });
  vi.mocked(api.createTenantInvitation).mockReset();
  vi.mocked(api.revokeTenantInvitation).mockReset();
  vi.mocked(api.regenerateTenantInvitation).mockReset();
  vi.mocked(api.transferTenantOwner).mockReset().mockResolvedValue(undefined);
  viewerRole = 'owner';
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
});
function harness(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </MemoryRouter>,
  );
}

async function chooseMemberStatus(label: string) {
  fireEvent.click(await screen.findByRole('button', { name: '调整 林沐 的状态' }));
  fireEvent.click(await screen.findByRole('menuitemradio', { name: label }));
}
describe('members panel', () => {
  it('passes role and status filters to the server and isolates their cache', async () => {
    const user = userEvent.setup();
    harness(<MembersPanel tenantId={tenantId} />);
    await screen.findByText('林沐');
    await user.click(screen.getByRole('button', { name: '成员角色筛选' }));
    await user.click(await screen.findByRole('menuitemradio', { name: '管理员' }));
    await waitFor(() =>
      expect(api.listTenantMembers).toHaveBeenLastCalledWith(
        tenantId,
        { offset: 0, limit: 20, role: 'admin' },
        expect.any(AbortSignal),
      ),
    );
    await user.click(screen.getByRole('button', { name: '成员状态筛选' }));
    await user.click(await screen.findByRole('menuitemradio', { name: '已停用' }));
    await waitFor(() =>
      expect(api.listTenantMembers).toHaveBeenLastCalledWith(
        tenantId,
        { offset: 0, limit: 20, role: 'admin', status: 'disabled' },
        expect.any(AbortSignal),
      ),
    );
  });
  it('lists members and keeps the owner row without actions', async () => {
    harness(<MembersPanel tenantId={tenantId} />);
    expect(await screen.findByText('林沐')).toBeInTheDocument();
    expect(screen.getByText('负责人（Owner）')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /^账号/ })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /^邮箱/ })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: '调整 演示负责人 的状态' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '移除 林沐' })).toBeInTheDocument();
  });
  it('disables a member after confirmation', async () => {
    harness(<MembersPanel tenantId={tenantId} />);
    await screen.findByText('林沐');
    await chooseMemberStatus('已停用');
    await screen.findByText('停用该成员？');
    fireEvent.click(screen.getByRole('button', { name: '确认停用' }));
    await waitFor(() => expect(api.disableMember).toHaveBeenCalledWith(tenantId, adminId, false));
  });
  it('restores a disabled member from the status menu', async () => {
    vi.mocked(api.listTenantMembers).mockResolvedValue(
      memberList([member({ status: 'disabled' })]),
    );
    harness(<MembersPanel tenantId={tenantId} />);
    await chooseMemberStatus('正常');
    await waitFor(() =>
      expect(api.restoreMember).toHaveBeenCalledWith(tenantId, adminId, undefined),
    );
    expect(api.disableMember).not.toHaveBeenCalled();
  });
  it('asks for handover confirmation when assignments block the action', async () => {
    const { ApiError } = await import('@/lib/api/client');
    const { serverErrorCodes } = await import('@/lib/api/error-codes');
    vi.mocked(api.disableMember)
      .mockRejectedValueOnce(
        new ApiError(409, serverErrorCodes.ASSIGNMENT_HANDOVER_REQUIRED, 'handover'),
      )
      .mockResolvedValueOnce(member({ status: 'disabled' }));
    harness(<MembersPanel tenantId={tenantId} />);
    await screen.findByText('林沐');
    await chooseMemberStatus('已停用');
    await screen.findByText('停用该成员？');
    fireEvent.click(screen.getByRole('button', { name: '确认停用' }));
    await screen.findByText('该成员在项目中仍有未完成任务或需求');
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    fireEvent.click(screen.getByRole('button', { name: '解除分配并继续' }));
    await waitFor(() =>
      expect(api.disableMember).toHaveBeenLastCalledWith(tenantId, adminId, true),
    );
  });
  it('offers a role select only for editable members', async () => {
    harness(<MembersPanel tenantId={tenantId} />);
    await screen.findByText('林沐');
    expect(screen.getByLabelText('调整 林沐 的角色')).toBeInTheDocument();
    expect(screen.queryByLabelText('调整 演示负责人 的角色')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '调整 林沐 的角色' }));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: '管理员' }));
    await waitFor(() =>
      expect(api.changeMemberRole).toHaveBeenCalledWith(tenantId, adminId, 'admin'),
    );
  });
  it('offers owner transfer to an active non-owner member only for the owner', async () => {
    harness(<MembersPanel tenantId={tenantId} />);
    await screen.findByText('林沐');
    fireEvent.click(screen.getByRole('button', { name: '调整 林沐 的角色' }));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /设为负责人/ }));
    expect(api.transferTenantOwner).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: '确认转让' }));
    await waitFor(() => expect(api.transferTenantOwner).toHaveBeenCalledWith(tenantId, adminId, 4));
  });

  it('hides owner transfer from an admin, who cannot hand the organisation over', async () => {
    viewerRole = 'admin';
    harness(<MembersPanel tenantId={tenantId} />);
    await screen.findByText('林沐');
    fireEvent.click(screen.getByRole('button', { name: '调整 林沐 的角色' }));
    expect(await screen.findByRole('menuitemradio', { name: '管理员' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitemradio', { name: /设为负责人/ })).not.toBeInTheDocument();
    expect(api.transferTenantOwner).not.toHaveBeenCalled();
  });
});

describe('invitations panel', () => {
  it('creates an invitation and shows the one-time link', async () => {
    vi.mocked(api.createTenantInvitation).mockResolvedValue({
      id: '01900000-0000-7000-8000-000000000061',
      invitationUrl: 'https://app.example.test/invitations/abc',
      expiresAt: '2026-11-05T00:00:00.000Z',
    });
    harness(<InvitationsPanel tenantId={tenantId} />);
    fireEvent.change(await screen.findByLabelText('被邀请人邮箱'), {
      target: { value: 'new@example.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: /生成邀请链接/ }));
    await screen.findByText('邀请链接已生成');
    expect(api.createTenantInvitation).toHaveBeenCalledWith(tenantId, 'new@example.test');
    expect(screen.getByText('https://app.example.test/invitations/abc')).toBeInTheDocument();
  });
  it('rejects an invalid email before calling the API', async () => {
    harness(<InvitationsPanel tenantId={tenantId} />);
    fireEvent.change(await screen.findByLabelText('被邀请人邮箱'), { target: { value: 'nope' } });
    fireEvent.click(screen.getByRole('button', { name: /生成邀请链接/ }));
    expect(api.createTenantInvitation).not.toHaveBeenCalled();
  });
  it('revokes a pending invitation', async () => {
    vi.mocked(api.listTenantInvitations).mockResolvedValue({
      items: [
        {
          id: '01900000-0000-7000-8000-000000000062',
          email: 'pending@example.test',
          type: 'member',
          status: 'pending',
          expiresAt: '2026-11-05T00:00:00.000Z',
        },
      ],
      total: 1,
      offset: 0,
      limit: 20,
    });
    vi.mocked(api.revokeTenantInvitation).mockResolvedValue({
      id: '01900000-0000-7000-8000-000000000062',
      email: 'pending@example.test',
      type: 'member',
      status: 'revoked',
      expiresAt: '2026-11-05T00:00:00.000Z',
    });
    harness(<InvitationsPanel tenantId={tenantId} />);
    await screen.findByText('pending@example.test');
    expect(screen.getByRole('columnheader', { name: /^到期时间/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    await waitFor(() =>
      expect(api.revokeTenantInvitation).toHaveBeenCalledWith(
        tenantId,
        '01900000-0000-7000-8000-000000000062',
      ),
    );
  });
});

// jsdom has no layout viewport; exercise every row while browser tests cover virtualization.
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => 40 + count * 44,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        size: 44,
        start: 40 + index * 44,
        end: 40 + (index + 1) * 44,
      })),
  }),
}));
