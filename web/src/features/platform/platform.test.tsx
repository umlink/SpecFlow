import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import * as api from './api';
import { PlatformTenantsPanel } from './platform-tenants-panel';
import { PlatformPage } from './platform-page';
import type { PlatformTenantListItem } from './schemas';

vi.mock('./api');

let platformRole = 'platform_admin';
vi.mock('@/lib/auth/session', () => ({
  useSession: () => ({
    status: 'authenticated',
    user: {
      id: '01900000-0000-7000-8000-0000000000a1',
      displayName: '平台管理员',
      platformRole,
    },
    tenants: [],
    error: null,
  }),
  logoutSession: vi.fn().mockResolvedValue(undefined),
}));

const tenantId = '01900000-0000-7000-8000-0000000000b1';

function tenantItem(overrides: Partial<PlatformTenantListItem> = {}): PlatformTenantListItem {
  return {
    id: tenantId,
    name: '示例组织',
    slug: 'example-team',
    status: 'active',
    ownerUserId: '01900000-0000-7000-8000-0000000000c1',
    activatedAt: '2026-10-01T00:00:00.000Z',
    version: 3,
    usage: { month: '2026-10', totalTokens: '12480' },
    ...overrides,
  };
}
function tenantList(items: PlatformTenantListItem[]) {
  return { items, total: items.length, offset: 0, limit: 20 };
}
function harness(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/platform']}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  platformRole = 'platform_admin';
  vi.mocked(api.listPlatformTenants)
    .mockReset()
    .mockResolvedValue(tenantList([tenantItem()]));
  vi.mocked(api.createPlatformTenant).mockReset();
  vi.mocked(api.disablePlatformTenant).mockReset();
  vi.mocked(api.enablePlatformTenant).mockReset();
  vi.mocked(api.replaceOwnerInvitation).mockReset();
});

describe('platform tenants panel', () => {
  it('lists tenants with status and monthly usage', async () => {
    harness(<PlatformTenantsPanel />);
    expect(await screen.findByText('示例组织')).toBeInTheDocument();
    expect(screen.getByText('已启用')).toBeInTheDocument();
    expect(screen.getByText('12480 / 2026-10')).toBeInTheDocument();
    expect(screen.getByText(/共 1 个组织/)).toBeInTheDocument();
  });

  it('disables a tenant with its current version', async () => {
    vi.mocked(api.disablePlatformTenant).mockResolvedValue({
      ...tenantItem({ status: 'disabled' }),
    });
    harness(<PlatformTenantsPanel />);
    await screen.findByText('示例组织');
    fireEvent.click(screen.getByRole('button', { name: '停用' }));
    await waitFor(() => expect(api.disablePlatformTenant).toHaveBeenCalledWith(tenantId, 3));
  });

  it('creates a tenant and surfaces the owner invitation link', async () => {
    vi.mocked(api.createPlatformTenant).mockResolvedValue({
      tenant: tenantItem({ status: 'pending', activatedAt: null, ownerUserId: null }),
      invitation: {
        id: '01900000-0000-7000-8000-0000000000d1',
        invitationUrl: 'http://localhost/invitations/accept#token=abc',
        expiresAt: '2026-11-05T00:00:00.000Z',
      },
    });
    harness(<PlatformTenantsPanel />);
    await screen.findByText('示例组织');
    fireEvent.click(screen.getByRole('button', { name: /创建组织/ }));
    fireEvent.change(await screen.findByLabelText('组织名称'), { target: { value: '新组织' } });
    fireEvent.change(screen.getByLabelText('组织标识'), { target: { value: 'new-team' } });
    fireEvent.change(screen.getByLabelText('负责人邮箱'), {
      target: { value: 'owner@example.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: /创建并生成邀请/ }));
    await waitFor(() =>
      expect(api.createPlatformTenant).toHaveBeenCalledWith({
        name: '新组织',
        slug: 'new-team',
        ownerEmail: 'owner@example.test',
      }),
    );
    expect(
      await screen.findByText('http://localhost/invitations/accept#token=abc'),
    ).toBeInTheDocument();
  });

  it('offers a new owner invitation only while the tenant is pending', async () => {
    vi.mocked(api.listPlatformTenants).mockResolvedValue(
      tenantList([tenantItem({ status: 'pending', ownerUserId: null, activatedAt: null })]),
    );
    harness(<PlatformTenantsPanel />);
    await screen.findByText('示例组织');
    expect(screen.getByRole('button', { name: /重签邀请/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '停用' })).not.toBeInTheDocument();
  });
});

describe('platform page', () => {
  it('refuses access for a non-platform account', async () => {
    platformRole = 'none';
    harness(<PlatformPage />);
    expect(await screen.findByText('仅平台管理员可访问')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: '组织' })).not.toBeInTheDocument();
  });

  it('shows the three governance tabs to a platform administrator', async () => {
    harness(<PlatformPage />);
    expect(await screen.findByRole('tab', { name: '组织' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '账号恢复' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '平台审计' })).toBeInTheDocument();
  });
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
