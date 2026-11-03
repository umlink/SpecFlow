import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, Link, Outlet, RouterProvider } from 'react-router';
import { ApiError } from '@/lib/api/client';
import * as api from './api';
import { DeveloperAccessPage } from './developer-access-page';

vi.mock('@/lib/auth/session', () => ({
  useSession: () => ({
    tenants: [
      { id: 'org-a', name: '组织 A' },
      { id: 'org-b', name: '组织 B' },
    ],
  }),
}));
vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api')>()),
  listDeveloperTokens: vi.fn(),
  createDeveloperToken: vi.fn(),
  revokeDeveloperToken: vi.fn(),
}));
vi.mock('./guides-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./guides-api')>();
  return {
    ...actual,
    tenantGuidesQuery: (tenantId: string, page: number) => ({
      ...actual.tenantGuidesQuery(tenantId, page),
      queryFn: () => Promise.resolve({ items: [], total: 0, offset: 0, limit: 20 }),
    }),
  };
});

const entry = '/organizations/org-a/developer-access';
const secret = 'afp_' + 'a'.repeat(43);
const item = {
  id: 'token-a',
  tenantId: 'org-a',
  name: '开发电脑',
  prefix: secret.slice(0, 12),
  token: secret,
  createdAt: '2026-11-02T00:00:00Z',
  expiresAt: '2026-12-02T00:00:00Z',
  revokedAt: null,
  lastUsedAt: null,
  allowTestExecution: false,
};

beforeEach(() => {
  let created = false;
  vi.mocked(api.listDeveloperTokens)
    .mockReset()
    .mockImplementation((tenantId) =>
      Promise.resolve({
        enabled: true,
        items: created && tenantId === 'org-a' ? [item] : [],
        total: created && tenantId === 'org-a' ? 1 : 0,
        offset: 0,
        limit: 20,
      }),
    );
  vi.mocked(api.createDeveloperToken)
    .mockReset()
    .mockImplementation(() => {
      created = true;
      return Promise.resolve({ token: secret, item });
    });
  vi.mocked(api.revokeDeveloperToken).mockReset().mockResolvedValue(undefined);
});

function harness() {
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const router = createMemoryRouter(
    [
      {
        element: (
          <>
            <Link to="/workbench">离开接入页</Link>
            <Link to="/organizations/org-b/developer-access">切换组织</Link>
            <Outlet />
          </>
        ),
        children: [
          { path: '/organizations/:tenantId/developer-access', element: <DeveloperAccessPage /> },
          { path: '/workbench', element: <Link to={entry}>返回接入页</Link> },
        ],
      },
    ],
    { initialEntries: [entry] },
  );
  render(
    <QueryClientProvider client={cache}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return cache;
}

async function createToken() {
  fireEvent.change(await screen.findByLabelText('令牌名称'), { target: { value: '开发电脑' } });
  fireEvent.click(screen.getByRole('button', { name: '创建组织令牌' }));
  // The value is stored server-side; the refetched list is what surfaces it.
  expect(await screen.findByText(secret)).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('button', { name: '创建组织令牌' })).toBeEnabled());
}

it('shows the stored token after leaving and returning', async () => {
  harness();
  await createToken();
  fireEvent.click(screen.getByRole('link', { name: '离开接入页' }));
  fireEvent.click(await screen.findByRole('link', { name: '返回接入页' }));
  expect(await screen.findByText('开发电脑', { exact: true })).toBeInTheDocument();
  expect(await screen.findByText(secret)).toBeInTheDocument();
});

/** Typed lookup: the config blocks are textareas, and assertions read their values. */
function configValue(name: string) {
  const element = screen.getByLabelText(name);
  if (!(element instanceof HTMLTextAreaElement)) throw new Error(`${name} is not a textarea`);
  return element.value;
}

it('clears the form and drops the token when the organization route changes', async () => {
  harness();
  await createToken();
  fireEvent.click(screen.getByRole('link', { name: '切换组织' }));
  expect(await screen.findByText(/组织 B · 个人组织令牌/)).toBeInTheDocument();
  expect(await screen.findByLabelText('令牌名称')).toHaveValue('');
  // org-b has no tokens, so the previous organization's token must not reach the config.
  expect(configValue('Claude Code（用户级，~/.claude.json）')).not.toContain(secret);
  expect(configValue('Claude Code（用户级，~/.claude.json）')).toContain('afp_你的令牌');
});

it('builds the client configuration with the token, and with a placeholder before it exists', async () => {
  harness();
  await screen.findByLabelText('Claude Code（用户级，~/.claude.json）');
  expect(configValue('Claude Code（用户级，~/.claude.json）')).toContain('afp_你的令牌');
  expect(configValue('Claude Code（用户级，~/.claude.json）')).toContain('/api/mcp');
  await createToken();
  expect(configValue('Claude Code（用户级，~/.claude.json）')).toContain(secret);
  expect(configValue('Claude Code（用户级，~/.claude.json）')).not.toContain('afp_你的令牌');
  expect(configValue('Codex（用户级，~/.codex/config.toml）')).toContain('[mcp_servers.aiflow]');
  expect(configValue('Codex（用户级，~/.codex/config.toml）')).toContain(secret);
});

it('does not offer token creation when reading the token list is forbidden', async () => {
  vi.mocked(api.listDeveloperTokens).mockRejectedValue(new ApiError(403, 1003, 'denied'));
  harness();
  expect(await screen.findByText('令牌列表加载失败')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '创建组织令牌' })).not.toBeInTheDocument();
});

it('submits the checked AI test grant and resets it after creation', async () => {
  harness();
  fireEvent.click(await screen.findByRole('checkbox', { name: '允许 AI 测试批次回写' }));
  await createToken();
  expect(api.createDeveloperToken).toHaveBeenCalledWith('org-a', '开发电脑', true);
  expect(screen.getByRole('checkbox', { name: '允许 AI 测试批次回写' })).not.toBeChecked();
});

it('submits false after the test grant is unchecked', async () => {
  harness();
  const checkbox = await screen.findByRole('checkbox', { name: '允许 AI 测试批次回写' });
  fireEvent.click(checkbox);
  fireEvent.click(checkbox);
  await createToken();
  expect(api.createDeveloperToken).toHaveBeenCalledWith('org-a', '开发电脑', false);
});

it('skips expired and revoked tokens when filling client configurations', async () => {
  const expired = 'afp_' + 'e'.repeat(43);
  const revoked = 'afp_' + 'r'.repeat(43);
  vi.mocked(api.listDeveloperTokens).mockResolvedValue({
    enabled: true,
    items: [
      { ...item, id: 'expired', token: expired, expiresAt: '2000-01-01T00:00:00Z' },
      { ...item, id: 'revoked', token: revoked, revokedAt: '2026-01-01T00:00:00Z' },
      { ...item, expiresAt: '2099-01-01T00:00:00Z' },
    ],
    total: 3,
    offset: 0,
    limit: 20,
  });
  harness();
  await screen.findByText('已到期');
  for (const name of [
    'Claude Code（用户级，~/.claude.json）',
    'Codex（用户级，~/.codex/config.toml）',
  ]) {
    expect(configValue(name)).toContain(secret);
    expect(configValue(name)).not.toContain(expired);
    expect(configValue(name)).not.toContain(revoked);
  }
});

it('uses a placeholder when every token is expired, including legacy tokens', async () => {
  vi.mocked(api.listDeveloperTokens).mockResolvedValue({
    enabled: true,
    items: [
      { ...item, expiresAt: '2000-01-01T00:00:00Z' },
      { ...item, id: 'legacy', token: null, expiresAt: '2000-01-01T00:00:00Z' },
    ],
    total: 2,
    offset: 0,
    limit: 20,
  });
  harness();
  await screen.findByText('还没有可用令牌');
  expect(configValue('Codex（用户级，~/.codex/config.toml）')).toContain('afp_你的令牌');
  expect(configValue('Codex（用户级，~/.codex/config.toml）')).not.toContain(secret);
  expect(screen.queryByText('已有令牌，但明文不可回读')).not.toBeInTheDocument();
});
