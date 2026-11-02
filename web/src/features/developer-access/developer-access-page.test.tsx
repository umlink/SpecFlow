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
  expect(await screen.findByLabelText('新令牌（仅此一次）')).toHaveValue(secret);
  await waitFor(() => expect(screen.getByRole('button', { name: '创建组织令牌' })).toBeEnabled());
}

it('keeps token metadata after returning while clearing the secret and excluding it from caches', async () => {
  const cache = harness();
  await createToken();
  expect(
    JSON.stringify(
      cache
        .getQueryCache()
        .getAll()
        .map((query) => query.state.data),
    ),
  ).not.toContain(secret);
  expect(
    JSON.stringify(
      cache
        .getMutationCache()
        .getAll()
        .map((mutation) => mutation.state),
    ),
  ).not.toContain(secret);
  fireEvent.click(screen.getByRole('link', { name: '离开接入页' }));
  fireEvent.click(await screen.findByRole('link', { name: '返回接入页' }));
  expect(await screen.findByText('开发电脑', { exact: true })).toBeInTheDocument();
  expect(screen.queryByLabelText('新令牌（仅此一次）')).not.toBeInTheDocument();
});

it('clears the secret and form when the organization route changes', async () => {
  harness();
  await createToken();
  fireEvent.click(screen.getByRole('link', { name: '切换组织' }));
  expect(await screen.findByDisplayValue(/"tenantId": "org-b"/)).toBeInTheDocument();
  expect(await screen.findByLabelText('令牌名称')).toHaveValue('');
  expect(screen.queryByLabelText('新令牌（仅此一次）')).not.toBeInTheDocument();
});

it('does not offer token creation when reading the token list is forbidden', async () => {
  vi.mocked(api.listDeveloperTokens).mockRejectedValue(new ApiError(403, 1003, 'denied'));
  harness();
  expect(await screen.findByText('令牌列表加载失败')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '创建组织令牌' })).not.toBeInTheDocument();
});
