import { serverErrorCodes, clientErrorCodes } from '@/lib/api/error-codes';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ScrollArea } from '@/components/ui/scroll-area';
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
    updatedBy: { id: user, displayName: '更新成员' },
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
async function selectPrd(name: string) {
  const control = userEvent.setup();
  await control.click(screen.getByLabelText('选择 PRD', { exact: true }));
  await control.click(await screen.findByRole('option', { name }));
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
    'disables maintenance with uploader %s without restricting document selection',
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
      for (const name of ['重命名文件', '替换当前文件', '删除当前文件'])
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
    expect(screen.getByText(/更新成员 ·/)).toBeVisible();
    expect(container.querySelector('time')).toHaveAttribute('dateTime', '2026-10-30T00:00:00.000Z');
    await selectPrd('边界说明.md');
    expect(await screen.findByRole('heading', { name: '边界' })).toHaveAttribute(
      'id',
      `${fileB}-line-1`,
    );
    expect(screen.getByText('第二份内容')).toBeInTheDocument();
  });
  it('selects legacy files without exposing a file sidebar or folder management', async () => {
    harness(<RequirementResourcesPanel scope={scope} category="prd" archived={false} />);
    await screen.findByRole('heading', { name: '规则' });
    expect(screen.queryByRole('button', { name: '新建目录' })).toBeNull();
    expect(screen.queryByText('归档目录')).toBeNull();
    await selectPrd('目录内文件.md');
    expect(await screen.findByText('第二份内容')).toBeInTheDocument();
  });
  it('searches existing files locally and replaces both the outline and the body', async () => {
    harness(<RequirementResourcesPanel scope={scope} category="prd" archived={false} />);
    await screen.findByRole('heading', { name: '规则' });
    const control = userEvent.setup();
    await control.click(screen.getByLabelText('选择 PRD', { exact: true }));
    await control.type(screen.getByLabelText('选择 PRD搜索', { exact: true }), '边界');
    await control.click(await screen.findByRole('option', { name: '边界说明.md' }));
    expect(await screen.findByRole('heading', { name: '边界' })).toBeVisible();
    expect(screen.getByRole('link', { name: '边界' })).toHaveAttribute('href', `#${fileB}-line-1`);
    expect(screen.queryByRole('link', { name: '规则' })).not.toBeInTheDocument();
    expect(api.getResourceTree).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('complementary', { name: '资料列表' })).not.toBeInTheDocument();
    expect(screen.queryByText(/完整需求文档/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '上移' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '下移' })).not.toBeInTheDocument();
  });
  it('collapses the outline without remounting or refetching the document and preserves the choice on file changes', async () => {
    harness(<RequirementResourcesPanel scope={scope} category="prd" archived={false} />);
    const heading = await screen.findByRole('heading', { name: '规则' });
    const scroll = vi.fn();
    Object.defineProperty(heading, 'scrollIntoView', { configurable: true, value: scroll });
    fireEvent.click(screen.getByRole('link', { name: '规则' }));
    expect(scroll).toHaveBeenCalledWith({ block: 'start' });
    fireEvent.click(screen.getByRole('button', { name: '收起大纲' }));
    expect(screen.queryByRole('navigation', { name: '文档大纲' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '规则' })).toBe(heading);
    expect(api.getResourceMarkdown).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: '展开大纲' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await selectPrd('边界说明.md');
    await screen.findByRole('heading', { name: '边界' });
    expect(screen.getByRole('button', { name: '展开大纲' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '展开大纲' }));
    expect(screen.getByRole('link', { name: '边界' })).toBeVisible();
    expect(api.getResourceMarkdown).toHaveBeenCalledTimes(2);
  });
  it('opens fullscreen reading and exits with Escape without refetching or duplicating document anchors', async () => {
    harness(<RequirementResourcesPanel scope={scope} category="prd" archived={false} />);
    await screen.findByRole('heading', { name: '规则' });
    fireEvent.click(screen.getByRole('button', { name: '收起大纲' }));
    fireEvent.click(screen.getByRole('button', { name: '全屏查看 PRD' }));
    expect(await screen.findByRole('dialog', { name: '业务规则.md' })).toBeVisible();
    expect(screen.getByRole('button', { name: '展开大纲' })).toBeVisible();
    expect(document.querySelectorAll(`[id="${fileA}-line-1"]`)).toHaveLength(1);
    expect(api.getResourceMarkdown).toHaveBeenCalledTimes(1);
    await userEvent.setup().keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('heading', { name: '规则' })).toBeVisible();
    expect(screen.getByRole('button', { name: '展开大纲' })).toBeVisible();
    expect(api.getResourceMarkdown).toHaveBeenCalledTimes(1);
  });
  it('scrolls only the active reading viewport back to top', async () => {
    harness(
      <ScrollArea viewportProps={{ 'aria-label': '阅读测试视口' }}>
        <RequirementResourcesPanel scope={scope} category="prd" archived={false} />
      </ScrollArea>,
    );
    await screen.findByRole('heading', { name: '规则' });
    const viewport = screen.getByLabelText('阅读测试视口');
    const scrollTo = vi.fn();
    Object.defineProperties(viewport, {
      scrollTop: { configurable: true, writable: true, value: 200 },
      scrollTo: { configurable: true, value: scrollTo },
    });
    fireEvent.scroll(viewport);
    fireEvent.click(await screen.findByRole('button', { name: '回到顶部' }));
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    fireEvent.click(screen.getByRole('button', { name: '全屏查看 PRD' }));
    const dialog = await screen.findByRole('dialog');
    const fullViewport = dialog.querySelector('[data-slot="scroll-area-viewport"]');
    if (!(fullViewport instanceof HTMLElement)) throw new Error('Missing fullscreen viewport');
    const fullScrollTo = vi.fn();
    Object.defineProperties(fullViewport, {
      scrollTop: { configurable: true, writable: true, value: 200 },
      scrollTo: { configurable: true, value: fullScrollTo },
    });
    fireEvent.scroll(fullViewport);
    fireEvent.click(await screen.findByRole('button', { name: '回到顶部' }));
    expect(fullScrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });
  it('shows an explanatory tooltip for the file rename action', async () => {
    harness(<RequirementResourcesPanel scope={scope} category="prd" archived={false} />);
    await screen.findByRole('heading', { name: '规则' });
    await userEvent.setup().hover(screen.getByRole('button', { name: '重命名文件' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('重命名文件，不修改正文');
  });
  it('falls back after deleting the selected file and refreshes selector labels with the resource tree', async () => {
    const { client } = harness(
      <RequirementResourcesPanel scope={scope} category="prd" archived={false} />,
    );
    await screen.findByRole('heading', { name: '规则' });
    vi.mocked(api.deleteResource).mockResolvedValue(undefined);
    const next = {
      treeVersion: 3,
      prdVersion: 3,
      canManage: false,
      previewAvailable: false,
      items: [node(fileB, '更新名称.md')],
    };
    vi.mocked(api.getResourceTree).mockResolvedValue(next);
    fireEvent.click(screen.getByRole('button', { name: '删除当前文件' }));
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
    await screen.findByRole('heading', { name: '边界' });
    expect(screen.getByLabelText('选择 PRD', { exact: true })).toHaveTextContent('更新名称.md');
    act(() => {
      client.setQueryData([...resourceKeys(scope), 'tree', 'prd'], {
        ...next,
        treeVersion: 4,
        items: [],
      });
    });
    await waitFor(() => expect(screen.getByLabelText('选择 PRD', { exact: true })).toBeDisabled());
    expect(screen.getByText('上传 MD 文档后，在此阅读完整 PRD。')).toBeVisible();
    expect(screen.queryByRole('complementary', { name: 'PRD 章节目录' })).not.toBeInTheDocument();
  });
  it('uses the full reading area when Markdown contains no headings', async () => {
    vi.mocked(api.getResourceMarkdown).mockResolvedValue({
      resourceId: fileA,
      contentRevision: 1,
      sha256: 'hash',
      markdown: '只有正文',
      headings: [],
    });
    harness(<RequirementResourcesPanel scope={scope} category="prd" archived={false} />);
    expect(await screen.findByText('只有正文')).toBeVisible();
    expect(screen.queryByRole('complementary', { name: 'PRD 章节目录' })).not.toBeInTheDocument();
  });
  it('keeps reading available in archived projects while disabling upload and write actions', async () => {
    harness(<RequirementResourcesPanel scope={scope} category="prd" archived />);
    await screen.findByRole('heading', { name: '规则' });
    expect(screen.getByRole('button', { name: '上传 PRD' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '替换当前文件' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '下载当前文件' })).toBeEnabled();
  });
  it('switches prototypes from the top selector without a file sidebar or reorder controls', async () => {
    vi.mocked(api.getResourceTree).mockResolvedValue({
      treeVersion: 2,
      prdVersion: 0,
      previewAvailable: false,
      canManage: false,
      items: [
        { ...node(), category: 'prototype', name: '流程.html' },
        { ...node(fileB), category: 'prototype', name: '边界.html' },
      ],
    });
    vi.mocked(api.downloadResource).mockResolvedValue(undefined);
    harness(<RequirementResourcesPanel scope={scope} category="prototype" archived={false} />);
    await screen.findByText('尚未配置独立预览来源，可下载文件查看。');
    expect(screen.getByText(/更新成员 ·/)).toBeVisible();
    const control = userEvent.setup();
    await control.click(screen.getByLabelText('选择交互稿', { exact: true }));
    await control.click(await screen.findByRole('option', { name: '边界.html' }));
    expect(screen.getByLabelText('选择交互稿', { exact: true })).toHaveTextContent('边界.html');
    expect(screen.queryByRole('complementary', { name: '资料列表' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '上移' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '下移' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '下载当前文件' }));
    await waitFor(() =>
      expect(api.downloadResource).toHaveBeenCalledWith(
        scope,
        expect.objectContaining({ id: fileB }),
      ),
    );
    expect(api.createPreviewTicket).not.toHaveBeenCalled();
  });
  it('keeps the reader and both selectors in native fullscreen across file changes', async () => {
    vi.mocked(api.getResourceTree).mockResolvedValue({
      treeVersion: 1,
      prdVersion: 0,
      canManage: false,
      previewAvailable: false,
      items: [
        { ...node(), category: 'prototype', name: '交互.html' },
        {
          ...node(fileB),
          category: 'prototype',
          name: '原型.zip',
          mimeType: 'application/zip',
          prototypeBundle: { entries: ['index.html', 'demo.html'], defaultEntry: 'index.html' },
        },
      ],
    });
    const { container } = harness(
      <RequirementResourcesPanel scope={scope} category="prototype" archived={false} />,
    );
    await screen.findByRole('button', { name: '全屏查看交互稿' });
    const reader = container.querySelector('[data-slot="prototype-reader"]');
    if (!reader) throw new Error('Missing prototype reader');
    const original = Object.getOwnPropertyDescriptor(document, 'fullscreenElement');
    try {
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: reader });
      fireEvent(document, new Event('fullscreenchange'));
      expect(screen.getByRole('button', { name: '退出全屏' })).toBeVisible();
      const user = userEvent.setup();
      await user.click(screen.getByLabelText('选择交互稿', { exact: true }));
      const file = await screen.findByRole('option', { name: '原型.zip' });
      expect(reader).toContainElement(file);
      await user.click(file);
      const entry = await screen.findByRole('combobox', { name: '预览入口' });
      expect(reader).toContainElement(entry);
      await user.click(entry);
      const page = await screen.findByRole('option', { name: 'demo.html' });
      expect(reader).toContainElement(page);
      await user.click(page);
      expect(entry).toHaveTextContent('demo.html');
      expect(reader).toContainElement(screen.getByRole('button', { name: '退出全屏' }));
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
      fireEvent(document, new Event('fullscreenchange'));
      expect(screen.getByRole('button', { name: '全屏查看交互稿' })).toBeVisible();
    } finally {
      if (original) Object.defineProperty(document, 'fullscreenElement', original);
      else Reflect.deleteProperty(document, 'fullscreenElement');
    }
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

it('keeps the current file and skips the list refresh when a replacement fails validation', async () => {
  vi.mocked(api.getResourceTree).mockResolvedValue({
    treeVersion: 2,
    prdVersion: 0,
    previewAvailable: false,
    canManage: true,
    items: [{ ...node(), category: 'prototype', name: '流程.html', mimeType: 'text/html' }],
  });
  const { container } = harness(
    <RequirementResourcesPanel scope={scope} category="prototype" archived={false} />,
  );
  const selector = await screen.findByLabelText('选择交互稿', { exact: true });
  vi.mocked(api.uploadResource).mockRejectedValueOnce(
    new ApiError(400, serverErrorCodes.INVALID_FILE_TYPE, '文件格式无效'),
  );
  fireEvent.click(screen.getByRole('button', { name: '替换当前文件' }));
  const input = container.querySelector('input[type=file]');
  if (!input) throw new Error('Missing upload input');
  expect(input).not.toHaveAttribute('multiple');
  fireEvent.change(input, { target: { files: [new File(['x'], '无效.zip')] } });
  await screen.findByText('无效.zip：文件格式无效');
  expect(screen.queryByText('正在上传并校验')).not.toBeInTheDocument();
  expect(selector).toHaveTextContent('流程.html');
  expect(api.replaceResource).not.toHaveBeenCalled();
  expect(api.getResourceTree).toHaveBeenCalledOnce();
});

it('shows batch progress through validation and mounting, then reports the failed file', async () => {
  vi.mocked(api.getResourceTree).mockResolvedValue({
    treeVersion: 1,
    prdVersion: 0,
    items: [],
    previewAvailable: true,
    canManage: true,
  });
  const { container } = harness(
    <RequirementResourcesPanel scope={scope} category="prototype" archived={false} />,
  );
  await screen.findByRole('button', { name: '上传交互稿' });
  const input = container.querySelector('input[type=file]');
  if (!input) throw new Error('Missing upload input');
  expect(input).toHaveAttribute('accept', '.html,.zip,.7z,.rar,.tar.gz,.tgz');
  function deferred<T>() {
    let resolve: (value: T) => void = () => {
      throw new Error('Missing resolver');
    };
    const promise = new Promise<T>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }
  const upload = deferred<Awaited<ReturnType<typeof api.uploadResource>>>();
  const save = deferred<Awaited<ReturnType<typeof api.createResource>>>();
  vi.mocked(api.uploadResource)
    .mockReturnValueOnce(upload.promise)
    .mockRejectedValueOnce(
      new ApiError(400, serverErrorCodes.INVALID_FILE_TYPE, '压缩包至少需要一个 HTML 页面。'),
    );
  vi.mocked(api.createResource).mockReturnValueOnce(save.promise);
  fireEvent.change(input, {
    target: { files: [new File(['a'], '原型.7z'), new File(['b'], '缺页.rar')] },
  });
  await screen.findByText('正在上传并校验');
  expect(screen.getByText('1 / 2')).toBeInTheDocument();
  expect(screen.getByText('原型.7z')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '上传交互稿' })).toBeDisabled();
  upload.resolve({
    id: attachment,
    originalName: '原型.7z',
    mimeType: 'application/x-7z-compressed',
    sizeBytes: 1,
    uploaderId: user,
    status: 'temp',
    expiresAt: null,
    createdAt: '2026-12-04T00:00:00Z',
    contentPath: '/content',
    stableReference: 'ref',
  });
  await screen.findByText('正在保存资料');
  save.resolve({
    node: { id: fileA, version: 1, contentRevision: 1 },
    treeVersion: 2,
    prdVersion: 0,
  });
  await screen.findByText(/已确认完成 1 份.*缺页.rar：压缩包至少需要一个 HTML 页面/);
  await waitFor(() => expect(screen.queryByText('正在刷新资料列表')).not.toBeInTheDocument());
  expect(api.createResource).toHaveBeenCalledOnce();
});

it.each(['index.html', '原型预览入口.html'])(
  'opens the server-selected ZIP entry %s and allows switching pages',
  async (entry) => {
    const other = '原型/详情/index.html';
    vi.mocked(api.getResourceTree).mockResolvedValue({
      treeVersion: 1,
      prdVersion: 0,
      items: [
        {
          ...node(),
          category: 'prototype',
          name: 'prototype.zip',
          mimeType: 'application/zip',
          prototypeBundle: { entries: ['原型/index.html', other, entry], defaultEntry: entry },
        },
      ],
      previewAvailable: true,
      canManage: true,
    });
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});
    vi.mocked(api.createPreviewTicket).mockResolvedValue({
      ticket: 'b'.repeat(43),
      expiresAt: '2026-11-16T00:00:00Z',
      renderOrigin: 'http://127.0.0.1:5174',
    });
    harness(<RequirementResourcesPanel scope={scope} category="prototype" archived={false} />);
    const selector = await screen.findByRole('combobox', { name: '预览入口' });
    await waitFor(() =>
      expect(api.createPreviewTicket).toHaveBeenCalledWith(scope, fileA, 1, entry),
    );
    expect(selector).toHaveTextContent(entry);
    const upload = screen.getByRole('button', { name: '上传交互稿' });
    expect(
      selector.compareDocumentPosition(upload) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const user = userEvent.setup();
    await user.click(selector);
    await user.click(await screen.findByRole('option', { name: other }));
    await waitFor(() =>
      expect(api.createPreviewTicket).toHaveBeenLastCalledWith(scope, fileA, 1, other),
    );
    submit.mockRestore();
  },
);

it.each([
  { entries: ['pages/a.html', 'pages/b.html'] },
  { entries: ['a/index.html', 'b/index.html', 'pages/b.html'] },
])('requires an explicit ZIP entry for $entries before preview', async ({ entries }) => {
  vi.mocked(api.getResourceTree).mockResolvedValue({
    treeVersion: 1,
    prdVersion: 0,
    items: [
      {
        ...node(),
        category: 'prototype',
        name: 'prototype.zip',
        mimeType: 'application/zip',
        prototypeBundle: { entries, defaultEntry: null },
      },
    ],
    previewAvailable: true,
    canManage: false,
  });
  harness(<RequirementResourcesPanel scope={scope} category="prototype" archived={false} />);
  expect(await screen.findByText('请选择压缩包内的 HTML 入口后预览。')).toBeInTheDocument();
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

it('applies the rename receipt and accepts the next write while tree synchronization is stalled', async () => {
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
  await waitFor(() => expect(screen.getByRole('button', { name: '上传 PRD' })).toBeEnabled());
  expect(screen.getByLabelText('选择 PRD', { exact: true })).toHaveTextContent('新名称.md');
  fireEvent.click(screen.getByRole('button', { name: '重命名文件' }));
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: '再次改名.md' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() =>
    expect(api.patchResource).toHaveBeenLastCalledWith(scope, fileA, {
      name: '再次改名.md',
      version: 2,
      treeVersion: 3,
    }),
  );
  client.clear();
});

const newDocument = {
  id: attachment,
  originalName: 'new.md',
  mimeType: 'text/markdown',
  sizeBytes: 5,
  uploaderId: user,
  status: 'temp' as const,
  expiresAt: null,
  createdAt: '2026-12-04T00:00:00Z',
  contentPath: '/content',
  stableReference: 'ref',
};

it.each([
  [
    new ApiError(409, serverErrorCodes.RESOURCE_VERSION_CONFLICT, '资料版本冲突'),
    /new.md：资料版本冲突/,
  ],
  [new ApiError(null, clientErrorCodes.NETWORK_ERROR, '网络异常'), /new.md：结果尚未确认/],
] as const)(
  'preserves the mount outcome when the following tree read fails (%s)',
  async (failure, message) => {
    const { container } = harness(
      <RequirementResourcesPanel scope={scope} category="prd" archived={false} />,
    );
    await screen.findByRole('heading', { name: '规则' });
    vi.mocked(api.uploadResource).mockResolvedValue(newDocument);
    vi.mocked(api.createResource).mockRejectedValue(failure);
    vi.mocked(api.getResourceTree).mockRejectedValue(new Error('刷新失败'));
    const input = container.querySelector('input[type=file]');
    if (!input) throw new Error('Missing file input');
    fireEvent.change(input, { target: { files: [new File(['# New'], 'new.md')] } });
    await screen.findByText('重新加载资料');
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.queryByText(/已保存/)).not.toBeInTheDocument();
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    expect(api.createResource).toHaveBeenCalledOnce();
  },
);

it('recovers an unknown mount with its exact original key and never repeats the upload', async () => {
  const { container } = harness(
    <RequirementResourcesPanel scope={scope} category="prd" archived={false} />,
  );
  await screen.findByRole('heading', { name: '规则' });
  vi.mocked(api.uploadResource).mockResolvedValue(newDocument);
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
