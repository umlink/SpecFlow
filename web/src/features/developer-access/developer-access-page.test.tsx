// @vitest-environment-options {"url":"http://specflow.example.test:8080/"}
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, Link, Outlet, RouterProvider } from 'react-router';
import { ApiError } from '@/lib/api/client';
import * as api from './api';
import * as setup from './specflow-setup';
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
const connectionJson = JSON.stringify({ origin: window.location.origin, token: secret }, null, 2);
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
};

afterEach(() => vi.restoreAllMocks());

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
  vi.mocked(api.revokeDeveloperToken)
    .mockReset()
    .mockImplementation(() => {
      created = false;
      return Promise.resolve();
    });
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
  expect(await screen.findByRole('textbox', { name: /SpecFlow 配置 JSON/ })).toHaveValue(
    connectionJson,
  );
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: '创建组织令牌' })).not.toBeInTheDocument(),
  );
}
it('shows one stored token after leaving and returning', async () => {
  harness();
  await createToken();
  fireEvent.click(screen.getByRole('link', { name: '离开接入页' }));
  fireEvent.click(await screen.findByRole('link', { name: '返回接入页' }));
  expect(await screen.findByText('开发电脑', { exact: true })).toBeInTheDocument();
  expect(await screen.findByRole('textbox', { name: /SpecFlow 配置 JSON/ })).toHaveValue(
    connectionJson,
  );
});
it('copies the complete origin/token configuration and keeps tutorial text free of credentials', async () => {
  const user = userEvent.setup();
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  harness();
  await createToken();
  const config = screen.getByRole('textbox', { name: 'SpecFlow 配置 JSON（开发电脑）' });
  expect(window.location.origin).toBe('http://specflow.example.test:8080');
  expect(screen.getByRole('link', { name: '下载完整 SpecFlow 文档包' })).toHaveAttribute(
    'href',
    window.location.origin + '/skills/specflow.zip',
  );
  expect(config).toHaveAttribute('readonly');
  expect(config).toHaveValue(connectionJson);
  await user.click(screen.getByRole('button', { name: '复制配置' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(connectionJson));
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  expect(screen.getByRole('document', { name: '正文预览' })).not.toHaveTextContent(secret);
  expect(screen.queryByRole('button', { name: '复制 Token' })).not.toBeInTheDocument();
});
it('does not invent a configuration for an unavailable full token', async () => {
  vi.mocked(api.listDeveloperTokens).mockResolvedValue({
    enabled: true,
    items: [{ ...item, token: null }],
    total: 1,
    offset: 0,
    limit: 20,
  });
  harness();
  await screen.findByText('开发电脑', { exact: true });
  expect(screen.queryByRole('textbox', { name: /SpecFlow 配置 JSON/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '复制配置' })).not.toBeInTheDocument();
});
it('clears form and token when the organization route changes', async () => {
  harness();
  await createToken();
  fireEvent.click(screen.getByRole('link', { name: '切换组织' }));
  expect(await screen.findByText('组织 B', { exact: true })).toBeInTheDocument();
  expect(await screen.findByLabelText('令牌名称')).toHaveValue('');
  expect(screen.queryByRole('textbox', { name: /SpecFlow 配置 JSON/ })).not.toBeInTheDocument();
});
it('keeps only setup essentials and does not put the token into instructions', async () => {
  harness();
  expect(await screen.findByRole('link', { name: '下载完整 SpecFlow 文档包' })).toHaveAttribute(
    'href',
    window.location.origin + '/skills/specflow.zip',
  );
  expect(screen.getByRole('document', { name: '正文预览' })).toHaveTextContent('$specflow 登录');
  expect(screen.getByRole('document', { name: '正文预览' })).toHaveTextContent(
    '.specflow/config.json',
  );
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('SpecFlow 接入信息')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('编码助手客户端')).not.toBeInTheDocument();
  expect(screen.queryByText('MCP 服务已禁用')).not.toBeInTheDocument();
  await createToken();
  expect(screen.getByRole('document', { name: '正文预览' })).not.toHaveTextContent(secret);
  expect(api.createDeveloperToken).toHaveBeenCalledWith('org-a', '开发电脑');
});
it('does not offer creation when list access is forbidden', async () => {
  vi.mocked(api.listDeveloperTokens).mockRejectedValue(new ApiError(403, 1003, 'denied'));
  harness();
  await screen.findByText('令牌列表加载失败');
  expect(screen.queryByRole('button', { name: '创建组织令牌' })).not.toBeInTheDocument();
});
it('confirms deletion, removes the token and permits creating its replacement', async () => {
  harness();
  await createToken();
  fireEvent.click(screen.getByRole('button', { name: '删除' }));
  expect(api.revokeDeveloperToken).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  expect(api.revokeDeveloperToken).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '删除' }));
  fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
  await screen.findByLabelText('令牌名称');
  expect(api.revokeDeveloperToken).toHaveBeenCalledWith('org-a', 'token-a');
  expect(screen.queryByRole('textbox', { name: /SpecFlow 配置 JSON/ })).not.toBeInTheDocument();
  await createToken();
});
it('keeps token and delete dialog on deletion failure', async () => {
  vi.mocked(api.revokeDeveloperToken).mockRejectedValue(new ApiError(503, 1006, '暂时不可用'));
  harness();
  await createToken();
  fireEvent.click(screen.getByRole('button', { name: '删除' }));
  fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
  const failure = await screen.findByRole('alertdialog');
  expect(failure).toHaveTextContent('暂时不可用');
  fireEvent.click(within(failure).getByRole('button', { name: '知道了' }));
  expect(screen.getByLabelText('SpecFlow 配置 JSON（开发电脑）')).toHaveValue(connectionJson);
  expect(screen.queryByRole('button', { name: '创建组织令牌' })).not.toBeInTheDocument();
});

it('does not fetch credentials or offer installation for invalid origins', async () => {
  const originCheck = vi.spyOn(setup, 'isSpecflowOrigin').mockReturnValue(false);
  try {
    harness();
    expect(await screen.findByText('平台地址无效')).toBeInTheDocument();
    expect(api.listDeveloperTokens).not.toHaveBeenCalled();
    expect(screen.queryByText('创建组织令牌')).not.toBeInTheDocument();
    expect(screen.queryByText('下载完整 SpecFlow 文档包')).not.toBeInTheDocument();
  } finally {
    originCheck.mockRestore();
  }
});
