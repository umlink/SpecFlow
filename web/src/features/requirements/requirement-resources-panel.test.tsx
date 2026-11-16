import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RequirementResourcesPanel } from './requirement-resources-panel';
import * as api from './resource-api';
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
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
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
