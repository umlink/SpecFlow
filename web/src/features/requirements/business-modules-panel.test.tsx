import { serverErrorCodes } from '@/lib/api/error-codes';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { UnsavedNavigationProvider } from '@/hooks/use-unsaved-navigation';
import { BusinessModulesPanel } from './business-modules-panel';
import { businessModulesKey, addBusinessModules } from './business-modules-api';
import { ApiError, readApi } from '@/lib/api/client';
import * as api from './business-modules-api';
import { projectA, requirementA, tenantA } from './requirement-fixtures.test-support';

vi.mock('./business-modules-api', async (original) => {
  const actual = await original<typeof import('./business-modules-api')>();
  return {
    ...actual,
    addBusinessModules: vi.fn(),
    updateBusinessModule: vi.fn(),
    deleteBusinessModule: vi.fn(),
  };
});
vi.mock('@/lib/api/client', async (original) => ({
  ...(await original<typeof import('@/lib/api/client')>()),
  readApi: vi.fn(),
}));
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
function conflictHarness() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <UnsavedNavigationProvider>
          <BusinessModulesPanel
            tenantId={tenantA}
            projectId={projectA}
            requirementId={requirementA}
            canWrite
          />
        </UnsavedNavigationProvider>
      ),
    },
  ]);
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return client;
}
const originalModule = { id: 'module', requirementId: requirementA, name: 'original', version: 1 };
it('requires explicit review before retrying module save or delete and preserves the draft', async () => {
  vi.mocked(readApi)
    .mockResolvedValueOnce({ version: 1, items: [originalModule] })
    .mockResolvedValue({
      version: 2,
      items: [{ ...originalModule, name: 'server latest', version: 2 }],
    });
  vi.mocked(api.updateBusinessModule).mockRejectedValue(
    new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'conflict'),
  );
  conflictHarness();
  fireEvent.click(await screen.findByRole('button', { name: '编辑模块 original' }));
  fireEvent.change(screen.getByRole('textbox', { name: '业务模块名称' }), {
    target: { value: 'local draft' },
  });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await dismissFeedback();
  expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '删除模块 original' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '查看最新内容' }));
  expect(await screen.findByRole('textbox', { name: '服务器最新内容' })).toHaveValue(
    'server latest',
  );
  expect(api.updateBusinessModule).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '已核对，保留我的编辑' }));
  expect(screen.getByRole('textbox', { name: '业务模块名称' })).toHaveValue('local draft');
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() =>
    expect(api.updateBusinessModule).toHaveBeenLastCalledWith(
      tenantA,
      projectA,
      requirementA,
      'module',
      { name: 'local draft', version: 2 },
    ),
  );
});
it('blocks module review and writes after a background 404 while retaining its draft', async () => {
  vi.mocked(readApi).mockResolvedValue({ version: 1, items: [originalModule] });
  vi.mocked(api.updateBusinessModule).mockRejectedValue(
    new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'conflict'),
  );
  const client = conflictHarness();
  fireEvent.click(await screen.findByRole('button', { name: '编辑模块 original' }));
  fireEvent.change(screen.getByRole('textbox', { name: '业务模块名称' }), {
    target: { value: 'draft' },
  });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await dismissFeedback();
  fireEvent.click(screen.getByRole('button', { name: '查看最新内容' }));
  await screen.findByRole('textbox', { name: '服务器最新内容' });
  vi.mocked(readApi).mockRejectedValue(new ApiError(404, serverErrorCodes.NOT_FOUND, 'missing'));
  await act(() =>
    client.refetchQueries({ queryKey: businessModulesKey(tenantA, projectA, requirementA) }),
  );
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: '已核对，保留我的编辑' })).not.toBeInTheDocument(),
  );
  await closeReadFeedback();
  expect(screen.getByRole('textbox', { name: '业务模块名称' })).toHaveValue('draft');
  expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '删除模块 original' })).toBeDisabled();
  expect(api.updateBusinessModule).toHaveBeenCalledTimes(1);
});
it('uses the reviewed module version only after a new delete confirmation', async () => {
  vi.mocked(readApi)
    .mockResolvedValueOnce({ version: 1, items: [originalModule] })
    .mockResolvedValue({ version: 2, items: [{ ...originalModule, name: 'latest', version: 2 }] });
  vi.mocked(api.deleteBusinessModule)
    .mockRejectedValueOnce(new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'conflict'))
    .mockResolvedValue({ version: 3 });
  conflictHarness();
  fireEvent.click(await screen.findByRole('button', { name: '编辑模块 original' }));
  fireEvent.click(screen.getByRole('button', { name: '删除模块 original' }));
  fireEvent.click(screen.getByRole('button', { name: '删除模块' }));
  await dismissFeedback();
  expect(screen.getByRole('button', { name: '删除模块 original' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '查看最新内容' }));
  await screen.findByRole('textbox', { name: '服务器最新内容' });
  fireEvent.click(screen.getByRole('button', { name: '已核对，保留我的编辑' }));
  expect(api.deleteBusinessModule).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '删除模块 latest' }));
  expect(api.deleteBusinessModule).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '删除模块' }));
  await waitFor(() =>
    expect(api.deleteBusinessModule).toHaveBeenLastCalledWith(
      tenantA,
      projectA,
      requirementA,
      'module',
      2,
    ),
  );
});
it.each([403, 404, 500])(
  'handles module recovery read %s without losing or exposing inappropriate drafts',
  async (status) => {
    vi.mocked(readApi)
      .mockResolvedValueOnce({ version: 1, items: [originalModule] })
      .mockRejectedValue(new ApiError(status, serverErrorCodes.INTERNAL_ERROR, 'read rejected'));
    vi.mocked(api.updateBusinessModule).mockRejectedValue(
      new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'conflict'),
    );
    conflictHarness();
    fireEvent.click(await screen.findByRole('button', { name: '编辑模块 original' }));
    fireEvent.change(screen.getByRole('textbox', { name: '业务模块名称' }), {
      target: { value: 'draft' },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await dismissFeedback();
    fireEvent.click(screen.getByRole('button', { name: '查看最新内容' }));
    if (status === 403) {
      await screen.findByText('无权访问业务模块。');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    } else {
      await waitFor(() => expect(readApi).toHaveBeenCalledTimes(2));
      if (status === 404)
        await waitFor(() =>
          expect(screen.queryByRole('button', { name: '查看最新内容' })).not.toBeInTheDocument(),
        );
      else await screen.findByText('最新内容加载失败，当前输入已保留，请重试。');
      await closeReadFeedback();
      expect(screen.getByRole('textbox', { name: '业务模块名称' })).toHaveValue('draft');
      expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
    }
    expect(api.updateBusinessModule).toHaveBeenCalledTimes(1);
  },
);
it.each(['STATE_CONFLICT', 'PROJECT_ARCHIVED'] as const)(
  'keeps module %s errors inside the edit dialog without version review',
  async (code) => {
    vi.mocked(readApi).mockResolvedValue({ version: 1, items: [originalModule] });
    vi.mocked(api.updateBusinessModule).mockRejectedValue(
      new ApiError(409, serverErrorCodes[code], code),
    );
    conflictHarness();
    fireEvent.click(await screen.findByRole('button', { name: '编辑模块 original' }));
    fireEvent.change(screen.getByRole('textbox', { name: '业务模块名称' }), {
      target: { value: 'draft' },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(await screen.findByRole('alertdialog', { name: '操作未完成' })).toHaveTextContent(code);
    await dismissFeedback();
    expect(screen.getByRole('textbox', { name: '业务模块名称' })).toHaveValue('draft');
    expect(screen.queryByRole('button', { name: '查看最新内容' })).not.toBeInTheDocument();
    if (code === 'PROJECT_ARCHIVED') {
      expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
      expect(screen.getByRole('button', { name: '删除模块 original' })).toBeDisabled();
      fireEvent.click(screen.getByRole('button', { name: '取消' }));
      expect(screen.getByRole('button', { name: '编辑模块 original' })).toBeDisabled();
    } else expect(screen.getByRole('button', { name: '保存' })).toBeEnabled();
    expect(readApi).toHaveBeenCalledTimes(1);
  },
);
it('does not rebind a missing module to another module during review', async () => {
  vi.mocked(readApi)
    .mockResolvedValueOnce({ version: 1, items: [originalModule] })
    .mockResolvedValue({ version: 2, items: [{ ...originalModule, id: 'another', version: 2 }] });
  vi.mocked(api.updateBusinessModule).mockRejectedValue(
    new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'conflict'),
  );
  conflictHarness();
  fireEvent.click(await screen.findByRole('button', { name: '编辑模块 original' }));
  fireEvent.change(screen.getByRole('textbox', { name: '业务模块名称' }), {
    target: { value: 'draft' },
  });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await dismissFeedback();
  fireEvent.click(screen.getByRole('button', { name: '查看最新内容' }));
  await screen.findByText('模块已删除，不能继续写入。');
  await closeReadFeedback();
  expect(screen.getByRole('textbox', { name: '业务模块名称' })).toHaveValue('draft');
  expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '删除模块 original' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: '查看最新内容' })).not.toBeInTheDocument();
  expect(api.updateBusinessModule).toHaveBeenCalledTimes(1);
});
it('merges added modules without dropping existing ones and unlocks before background refresh', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const existing = {
    id: '00000000-0000-4000-8000-000000000011',
    requirementId: requirementA,
    name: '已有模块',
    version: 0,
  };
  const added = { ...existing, id: '00000000-0000-4000-8000-000000000012', name: '订单模块' };
  const key = businessModulesKey(tenantA, projectA, requirementA);
  client.setQueryData(key, { items: [existing], version: 0 });
  client.setQueryDefaults(key, { staleTime: Infinity });
  const refresh = vi
    .spyOn(client, 'invalidateQueries')
    .mockImplementation(() => new Promise(() => {}));
  vi.mocked(addBusinessModules).mockResolvedValue({ items: [added], version: 1 });
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <UnsavedNavigationProvider>
          <BusinessModulesPanel
            tenantId={tenantA}
            projectId={projectA}
            requirementId={requirementA}
            canWrite
          />
        </UnsavedNavigationProvider>
      ),
    },
  ]);
  const view = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: '手动添加' }));
  fireEvent.change(screen.getByRole('textbox', { name: '业务模块名称' }), {
    target: { value: '订单模块' },
  });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(client.getQueryData(key)).toEqual({ items: [existing, added], version: 1 });
  expect(screen.getByRole('button', { name: '手动添加' })).toBeEnabled();
  refresh.mockRestore();
  view.unmount();
  client.clear();
});

it('retains the module list and open draft after a transient refresh error', async () => {
  vi.mocked(readApi).mockResolvedValue({ version: 1, items: [originalModule] });
  const client = conflictHarness();
  fireEvent.click(await screen.findByRole('button', { name: '编辑模块 original' }));
  fireEvent.change(screen.getByRole('textbox', { name: '业务模块名称' }), {
    target: { value: 'local draft' },
  });
  vi.mocked(readApi).mockRejectedValue(new ApiError(500, 1006, '读取失败'));
  await act(() =>
    client.refetchQueries({ queryKey: businessModulesKey(tenantA, projectA, requirementA) }),
  );
  await screen.findByRole('alertdialog', { name: '模块加载失败' });
  expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
  await closeReadFeedback();
  expect(screen.getByRole('textbox', { name: '业务模块名称' })).toHaveValue('local draft');
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  expect(await screen.findByRole('button', { name: '编辑模块 original' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '重新加载模块' })).not.toBeInTheDocument();
});

async function dismissFeedback() {
  const dialog = await screen.findByRole('alertdialog', { name: '操作未完成' });
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
  return dialog;
}
async function closeReadFeedback() {
  const buttons = screen.queryAllByRole('button', { name: '知道了' });
  for (const button of buttons) fireEvent.click(button);
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: '知道了' })).not.toBeInTheDocument(),
  );
}
