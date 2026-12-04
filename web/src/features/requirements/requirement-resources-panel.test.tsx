import { serverErrorCodes, clientErrorCodes } from '@/lib/api/error-codes';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RequirementResourcesPanel } from './requirement-resources-panel';
import * as api from './resource-api';
import { ApiError } from '@/lib/api/client';
import { resourceKeys } from './resource-queries';
import type { ResourceNode } from './resource-schemas';

const scope = {
  tenantId: '00000000-0000-4000-8000-000000000001',
  projectId: '00000000-0000-4000-8000-000000000002',
  requirementId: '00000000-0000-4000-8000-000000000003',
};
const user = '00000000-0000-4000-8000-000000000004',
  fileA = '00000000-0000-4000-8000-000000000005',
  fileB = '00000000-0000-4000-8000-000000000006',
  attachment = '00000000-0000-4000-8000-000000000007',
  legacyFolder = '00000000-0000-4000-8000-000000000009',
  fileC = '00000000-0000-4000-8000-00000000000a';
vi.mock('./resource-api');
vi.mock('@/lib/auth/session', () => ({
  useSession: () => ({
    status: 'authenticated',
    tenants: [],
    scopeVersion: 1,
    user: { id: '00000000-0000-4000-8000-000000000004' },
  }),
}));

function node(id = fileA, name = '业务规则.md'): ResourceNode {
  return {
    id,
    category: 'prd',
    nodeType: 'file',
    parentId: null,
    name,
    sortOrder: 0,
    attachmentId: attachment,
    contentRevision: 1,
    version: 1,
    createdBy: user,
    uploaderId: user,
    updatedAt: '2026-10-30T00:00:00.000Z',
    mimeType: 'text/markdown',
    sizeBytes: 20,
  };
}
function harness(ui: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryDelay: 0, gcTime: 0 },
      mutations: { retry: false },
    },
  });
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>,
    ),
  };
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.getResourceTree).mockResolvedValue({
    treeVersion: 2,
    prdVersion: 2,
    items: [
      node(),
      node(fileB, '边界说明.md'),
      {
        ...node(fileC, '目录内文件.md'),
        parentId: legacyFolder,
      },
      {
        ...node(legacyFolder, '归档目录'),
        nodeType: 'folder' as const,
        attachmentId: null,
        mimeType: null,
        sizeBytes: null,
      },
    ],
    previewAvailable: false,
    canManage: false,
  });
  vi.mocked(api.getResourceMarkdown).mockImplementation((_scope, id) =>
    Promise.resolve({
      resourceId: id,
      contentRevision: 1,
      sha256: 'hash',
      markdown: id === fileA ? '# 规则\n正文<script>alert(1)</script>' : '# 边界\n第二份内容',
      headings: [{ id: 'line-1', title: id === fileA ? '规则' : '边界', level: 1 }],
    }),
  );
});
describe('requirement document workspace', () => {
  it('reviews one node and tree snapshot without mixing later query versions or replacing the draft', async () => {
    const latest = {
      treeVersion: 3,
      prdVersion: 2,
      previewAvailable: false,
      canManage: false,
      items: [{ ...node(), name: 'latest.md', version: 2 }],
    };
    vi.mocked(api.patchResource).mockRejectedValue(
      new ApiError(409, serverErrorCodes.RESOURCE_VERSION_CONFLICT, 'version conflict'),
    );
    const { client } = harness(
      <RequirementResourcesPanel scope={scope} category="prd" archived={false} />,
    );
    fireEvent.click(await screen.findByRole('button', { name: '重命名文件' }));
    fireEvent.change(screen.getByRole('textbox', { name: '名称' }), {
      target: { value: 'draft.md' },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await dismissFeedback();
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
    vi.mocked(api.getResourceTree).mockResolvedValue(latest);
    fireEvent.click(screen.getByRole('button', { name: '查看最新内容' }));
    expect(await screen.findByRole('textbox', { name: '服务器最新内容' })).toHaveValue('latest.md');
    act(() => {
      client.setQueryData([...resourceKeys(scope), 'tree', 'prd'], {
        ...latest,
        treeVersion: 4,
        items: [{ ...node(), version: 3 }],
      });
    });
    fireEvent.click(screen.getByRole('button', { name: '已核对，保留我的编辑' }));
    await closeReadFeedback();
    expect(screen.getByRole('textbox', { name: '名称' })).toHaveValue('draft.md');
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() =>
      expect(api.patchResource).toHaveBeenLastCalledWith(scope, fileA, {
        version: 2,
        treeVersion: 3,
        name: 'draft.md',
      }),
    );
  });
  it('closes an already loaded review when the project becomes archived without enabling the draft', async () => {
    vi.mocked(api.patchResource).mockRejectedValue(
      new ApiError(409, serverErrorCodes.RESOURCE_VERSION_CONFLICT, 'conflict'),
    );
    const view = harness(
      <RequirementResourcesPanel scope={scope} category="prd" archived={false} />,
    );
    fireEvent.click(await screen.findByRole('button', { name: '重命名文件' }));
    fireEvent.change(screen.getByRole('textbox', { name: '名称' }), {
      target: { value: 'draft.md' },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await dismissFeedback();
    fireEvent.click(screen.getByRole('button', { name: '查看最新内容' }));
    await screen.findByRole('textbox', { name: '服务器最新内容' });
    view.rerender(
      <QueryClientProvider client={view.client}>
        <MemoryRouter>
          <RequirementResourcesPanel scope={scope} category="prd" archived />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.queryByRole('button', { name: '已核对，保留我的编辑' })).not.toBeInTheDocument();
    await closeReadFeedback();
    expect(screen.getByRole('textbox', { name: '名称' })).toHaveValue('draft.md');
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
    expect(api.patchResource).toHaveBeenCalledTimes(1);
  });
  it('blocks an open review after a background 404 while retaining the local name', async () => {
    vi.mocked(api.patchResource).mockRejectedValue(
      new ApiError(409, serverErrorCodes.RESOURCE_VERSION_CONFLICT, 'conflict'),
    );
    const { client } = harness(
      <RequirementResourcesPanel scope={scope} category="prd" archived={false} />,
    );
    fireEvent.click(await screen.findByRole('button', { name: '重命名文件' }));
    fireEvent.change(screen.getByRole('textbox', { name: '名称' }), {
      target: { value: 'draft.md' },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await dismissFeedback();
    fireEvent.click(screen.getByRole('button', { name: '查看最新内容' }));
    await screen.findByRole('textbox', { name: '服务器最新内容' });
    vi.mocked(api.getResourceTree).mockRejectedValue(
      new ApiError(404, serverErrorCodes.NOT_FOUND, 'missing'),
    );
    await act(() => client.refetchQueries({ queryKey: [...resourceKeys(scope), 'tree', 'prd'] }));
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: '已核对，保留我的编辑' }),
      ).not.toBeInTheDocument(),
    );
    await closeReadFeedback();
    expect(screen.getByRole('textbox', { name: '名称' })).toHaveValue('draft.md');
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
    expect(api.patchResource).toHaveBeenCalledTimes(1);
  });
  it('keeps the open resource draft and blocks writes when conflict recovery read fails', async () => {
    vi.mocked(api.patchResource).mockRejectedValue(
      new ApiError(409, serverErrorCodes.RESOURCE_VERSION_CONFLICT, 'version conflict'),
    );
    harness(<RequirementResourcesPanel scope={scope} category="prd" archived={false} />);
    fireEvent.click(await screen.findByRole('button', { name: '重命名文件' }));
    fireEvent.change(screen.getByRole('textbox', { name: '名称' }), {
      target: { value: 'draft.md' },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await dismissFeedback();
    vi.mocked(api.getResourceTree).mockRejectedValue(
      new ApiError(500, serverErrorCodes.INTERNAL_ERROR, 'unavailable'),
    );
    fireEvent.click(screen.getByRole('button', { name: '查看最新内容' }));
    expect(
      await screen.findByText('最新内容加载失败，当前输入已保留，请重试。'),
    ).toBeInTheDocument();
    await closeReadFeedback();
    expect(screen.getByRole('textbox', { name: '名称' })).toHaveValue('draft.md');
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
    expect(api.patchResource).toHaveBeenCalledTimes(1);
  });
  it('requires a second delete confirmation after reviewing the original ID at its new versions', async () => {
    vi.mocked(api.deleteResource)
      .mockRejectedValueOnce(
        new ApiError(409, serverErrorCodes.RESOURCE_VERSION_CONFLICT, 'conflict'),
      )
      .mockResolvedValue(undefined);
    harness(<RequirementResourcesPanel scope={scope} category="prd" archived={false} />);
    fireEvent.click(await screen.findByRole('button', { name: '删除当前文件' }));
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
    await dismissFeedback();
    expect(screen.getByRole('button', { name: '确认删除' })).toBeDisabled();
    vi.mocked(api.getResourceTree).mockResolvedValue({
      treeVersion: 3,
      prdVersion: 2,
      previewAvailable: false,
      canManage: false,
      items: [{ ...node(), version: 2, name: 'Changed.md' }],
    });
    fireEvent.click(screen.getByRole('button', { name: '查看最新内容' }));
    await screen.findByRole('textbox', { name: '服务器最新内容' });
    fireEvent.click(screen.getByRole('button', { name: '已核对，保留我的编辑' }));
    expect(api.deleteResource).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
    await waitFor(() => expect(api.deleteResource).toHaveBeenLastCalledWith(scope, fileA, 2, 3));
  });
  it.each(['missing', '404', '403', 'lost-management', 'missing-uploader'] as const)(
    'blocks resource recovery after %s without rebinding or revealing restricted content',
    async (failure) => {
      vi.mocked(api.patchResource).mockRejectedValue(
        new ApiError(409, serverErrorCodes.RESOURCE_VERSION_CONFLICT, 'conflict'),
      );
      harness(<RequirementResourcesPanel scope={scope} category="prd" archived={false} />);
      fireEvent.click(await screen.findByRole('button', { name: '重命名文件' }));
      fireEvent.change(screen.getByRole('textbox', { name: '名称' }), {
        target: { value: 'draft.md' },
      });
      fireEvent.click(screen.getByRole('button', { name: '保存' }));
      await dismissFeedback();
      if (failure === 'missing' || failure === 'lost-management' || failure === 'missing-uploader')
        vi.mocked(api.getResourceTree).mockResolvedValue({
          treeVersion: 3,
          prdVersion: 2,
          previewAvailable: false,
          canManage: false,
          items:
            failure === 'missing'
              ? [node(fileB, 'Other.md')]
              : [{ ...node(), uploaderId: failure === 'missing-uploader' ? null : 'other' }],
        });
      else
        vi.mocked(api.getResourceTree).mockRejectedValue(
          new ApiError(
            failure === '403' ? 403 : 404,
            failure === '403' ? serverErrorCodes.FORBIDDEN : serverErrorCodes.NOT_FOUND,
            'read rejected',
          ),
        );
      fireEvent.click(screen.getByRole('button', { name: '查看最新内容' }));
      if (failure === '403' || failure === 'lost-management' || failure === 'missing-uploader') {
        await screen.findByText('无权访问资料。');
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(screen.queryByText('业务规则.md')).not.toBeInTheDocument();
      } else {
        await waitFor(() =>
          expect(screen.queryByRole('button', { name: '查看最新内容' })).not.toBeInTheDocument(),
        );
        await closeReadFeedback();
        expect(screen.getByRole('textbox', { name: '名称' })).toHaveValue('draft.md');
        expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
      }
      expect(api.patchResource).toHaveBeenCalledTimes(1);
      expect(api.createResource).not.toHaveBeenCalled();
    },
  );
  it('keeps a same-name conflict inside the edit dialog without treating it as a version review', async () => {
    vi.mocked(api.patchResource).mockRejectedValue(
      new ApiError(409, serverErrorCodes.RESOURCE_NAME_CONFLICT, '名称重复'),
    );
    harness(<RequirementResourcesPanel scope={scope} category="prd" archived={false} />);
    fireEvent.click(await screen.findByRole('button', { name: '重命名文件' }));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(await screen.findByRole('alertdialog', { name: '操作未完成' })).toHaveTextContent(
      '名称重复',
    );
    await dismissFeedback();
    expect(screen.queryByRole('button', { name: '查看最新内容' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '保存' })).toBeEnabled();
  });
  it('does not enable archived recovery after a server rejection or reopen', async () => {
    vi.mocked(api.patchResource).mockRejectedValue(
      new ApiError(409, serverErrorCodes.PROJECT_ARCHIVED, '项目已归档'),
    );
    harness(<RequirementResourcesPanel scope={scope} category="prd" archived={false} />);
    fireEvent.click(await screen.findByRole('button', { name: '重命名文件' }));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await dismissFeedback();
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: '查看最新内容' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(screen.getByRole('button', { name: '重命名文件' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '上传 PRD' })).toBeDisabled();
  });
  it.each(['other', null])(
    'disables rename and reorder with uploader %s just like replace and delete',
    async (uploaderId) => {
      vi.mocked(api.getResourceTree).mockResolvedValue({
        treeVersion: 2,
        prdVersion: 2,
        previewAvailable: false,
        canManage: false,
        items: [{ ...node(), uploaderId }, node(fileB, 'Other.md')],
      });
      harness(<RequirementResourcesPanel scope={scope} category="prd" archived={false} />);
      await screen.findByRole('heading', { name: '规则' });
      for (const name of ['重命名文件', '下移', '替换当前文件', '删除当前文件'])
        expect(screen.getByRole('button', { name })).toBeDisabled();
    },
  );
  it('selects multiple files and renders safe Markdown with deterministic heading anchors', async () => {
    const { container } = harness(
      <RequirementResourcesPanel scope={scope} category="prd" archived={false} />,
    );
    expect(await screen.findByRole('heading', { name: '规则' })).toHaveAttribute(
      'id',
      `${fileA}-line-1`,
    );
    expect(container.querySelector('script')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '边界说明.md' }));
    expect(await screen.findByRole('heading', { name: '边界' })).toHaveAttribute(
      'id',
      `${fileB}-line-1`,
    );
    expect(screen.getByText('第二份内容')).toBeInTheDocument();
  });
  it('renders a flat file list without folder management entries', async () => {
    harness(<RequirementResourcesPanel scope={scope} category="prd" archived={false} />);
    await screen.findByRole('heading', { name: '规则' });
    expect(screen.queryByRole('button', { name: '新建目录' })).toBeNull();
    expect(screen.queryByText('归档目录')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '目录内文件.md' }));
    expect(await screen.findByText('第二份内容')).toBeInTheDocument();
  });
  it('keeps reading available in archived projects while disabling upload and write actions', async () => {
    harness(<RequirementResourcesPanel scope={scope} category="prd" archived />);
    await screen.findByRole('heading', { name: '规则' });
    expect(screen.getByRole('button', { name: '上传 PRD' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '替换当前文件' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '下载当前文件' })).toBeEnabled();
  });
  it('keeps legacy files flat but prevents moves across their original directory boundary', async () => {
    vi.mocked(api.getResourceTree).mockResolvedValue({
      treeVersion: 2,
      prdVersion: 2,
      items: [
        node(),
        { ...node(fileC, '目录内文件.md'), parentId: legacyFolder, sortOrder: 1 },
        { ...node(fileB, '边界说明.md'), sortOrder: 2 },
      ],
      previewAvailable: false,
      canManage: false,
    });
    harness(<RequirementResourcesPanel scope={scope} category="prd" archived={false} />);
    await screen.findByRole('heading', { name: '规则' });
    const fileNames = screen.getByRole('complementary', { name: '资料列表' });
    expect([...fileNames.querySelectorAll('button')].map((button) => button.textContent)).toEqual([
      '业务规则.md',
      '边界说明.md',
      '目录内文件.md',
    ]);
    fireEvent.click(screen.getByRole('button', { name: '边界说明.md' }));
    expect(screen.getByRole('button', { name: '下移' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '目录内文件.md' }));
    expect(screen.getByRole('button', { name: '上移' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '下移' })).toBeDisabled();
    expect(api.patchResource).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '业务规则.md' }));
    vi.mocked(api.patchResource).mockResolvedValue({
      node: { id: fileA, contentRevision: 1, version: 2 },
      treeVersion: 3,
      prdVersion: 2,
    });
    fireEvent.click(screen.getByRole('button', { name: '下移' }));
    await waitFor(() =>
      expect(api.patchResource).toHaveBeenCalledWith(scope, fileA, {
        version: 1,
        treeVersion: 2,
        sortOrder: 2,
      }),
    );
  });
  it('shows preview configuration limits without embedding uploaded HTML on the app origin', async () => {
    vi.mocked(api.getResourceTree).mockResolvedValue({
      treeVersion: 1,
      prdVersion: 0,
      items: [{ ...node(), category: 'prototype', name: '交互.html', mimeType: 'text/html' }],
      previewAvailable: false,
      canManage: false,
    });
    const { container } = harness(
      <RequirementResourcesPanel scope={scope} category="prototype" archived={false} />,
    );
    expect(await screen.findByText('尚未配置独立预览来源，可下载文件查看。')).toBeInTheDocument();
    expect(container.querySelector('iframe')).toBeNull();
    expect(api.createPreviewTicket).not.toHaveBeenCalled();
  });
});

it('requires an explicit ZIP entry before requesting a preview session', async () => {
  vi.mocked(api.getResourceTree).mockResolvedValue({
    treeVersion: 1,
    prdVersion: 0,
    items: [
      {
        ...node(),
        category: 'prototype',
        name: 'prototype.zip',
        mimeType: 'application/zip',
        prototypeBundle: { entries: ['pages/a.html', 'pages/b.html'], defaultEntry: null },
      },
    ],
    previewAvailable: true,
    canManage: false,
  });
  harness(<RequirementResourcesPanel scope={scope} category="prototype" archived={false} />);
  expect(await screen.findByText('请选择 ZIP 包内的 HTML 入口后预览。')).toBeInTheDocument();
  expect(api.createPreviewTicket).not.toHaveBeenCalled();
  const user = userEvent.setup();
  const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});
  vi.mocked(api.createPreviewTicket).mockResolvedValue({
    ticket: 'a'.repeat(43),
    expiresAt: '2026-11-16T00:00:00Z',
    renderOrigin: 'http://127.0.0.1:5174',
  });
  await user.click(screen.getByRole('combobox', { name: '预览入口' }));
  await user.click(await screen.findByRole('option', { name: 'pages/b.html' }));
  await waitFor(() =>
    expect(api.createPreviewTicket).toHaveBeenCalledWith(scope, fileA, 1, 'pages/b.html'),
  );
  submit.mockRestore();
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

it('downloads without invalidating business queries', async () => {
  vi.mocked(api.downloadResource).mockResolvedValue(undefined);
  const { client } = harness(
    <RequirementResourcesPanel scope={scope} category="prd" archived={false} />,
  );
  await screen.findByRole('heading', { name: '规则' });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  fireEvent.click(screen.getByRole('button', { name: '下载当前文件' }));
  await waitFor(() => expect(api.downloadResource).toHaveBeenCalledOnce());
  expect(invalidate).not.toHaveBeenCalled();
});

it('closes a saved rename while tree synchronization is stalled and blocks dependent writes', async () => {
  const { client } = harness(
    <RequirementResourcesPanel scope={scope} category="prd" archived={false} />,
  );
  await screen.findByRole('heading', { name: '规则' });
  vi.mocked(api.patchResource).mockResolvedValue({
    node: { id: fileA, version: 2, contentRevision: 1 },
    treeVersion: 3,
    prdVersion: 2,
  });
  vi.mocked(api.getResourceTree).mockImplementation(() => new Promise(() => {}));
  fireEvent.click(screen.getByRole('button', { name: '重命名文件' }));
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: '新名称.md' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.getByRole('button', { name: '上传 PRD' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '重命名文件' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '下载当前文件' })).toBeEnabled();
  client.clear();
});

it('recovers an unknown mount with its exact original key and never repeats the upload', async () => {
  const { container } = harness(
    <RequirementResourcesPanel scope={scope} category="prd" archived={false} />,
  );
  await screen.findByRole('heading', { name: '规则' });
  vi.mocked(api.uploadResource).mockResolvedValue({
    id: attachment,
    originalName: 'new.md',
    mimeType: 'text/markdown',
    sizeBytes: 5,
    uploaderId: user,
    status: 'temp',
    expiresAt: null,
    createdAt: '2026-12-04T00:00:00Z',
    contentPath: '/content',
    stableReference: 'ref',
  });
  vi.mocked(api.createResource)
    .mockRejectedValueOnce(new ApiError(null, clientErrorCodes.NETWORK_ERROR, '网络结果未知'))
    .mockResolvedValueOnce({
      node: { id: fileA, version: 2, contentRevision: 2 },
      treeVersion: 3,
      prdVersion: 3,
    });
  const input = container.querySelector('input[type=file]');
  if (!input) throw new Error('Missing upload input');
  fireEvent.change(input, { target: { files: [new File(['# New'], 'new.md')] } });
  await screen.findByText('核对原挂载结果');
  await waitFor(() => expect(screen.getByText('上传 PRD').closest('button')).toBeDisabled());
  const dismiss = screen.queryByRole('button', { name: '知道了' });
  if (dismiss) fireEvent.click(dismiss);
  fireEvent.click(screen.getByText('核对原挂载结果'));
  await waitFor(() => expect(api.createResource).toHaveBeenCalledTimes(2));
  expect(vi.mocked(api.createResource).mock.calls[1]).toEqual(
    vi.mocked(api.createResource).mock.calls[0],
  );
  expect(api.uploadResource).toHaveBeenCalledOnce();
  await waitFor(() => expect(screen.queryByText('核对原挂载结果')).not.toBeInTheDocument());
});

it('preserves a rename draft and reads instead of retrying an unknown write', async () => {
  harness(<RequirementResourcesPanel scope={scope} category="prd" archived={false} />);
  await screen.findByRole('heading', { name: '规则' });
  vi.mocked(api.patchResource).mockRejectedValue(
    new ApiError(null, clientErrorCodes.NETWORK_ERROR, '网络结果未知'),
  );
  fireEvent.click(screen.getByRole('button', { name: '重命名文件' }));
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: '保留的名称.md' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await screen.findByText('保存结果尚未确认，请先核对最新资料，避免重复提交。');
  await waitFor(() => expect(api.getResourceTree).toHaveBeenCalledTimes(2));
  expect(api.patchResource).toHaveBeenCalledOnce();
  expect(screen.getByLabelText('名称')).toHaveValue('保留的名称.md');
});
