import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RequirementResourcesPanel } from './requirement-resources-panel';
import { RequirementAnalysisPanel } from './requirement-analysis-panel';
import * as api from './resource-api';
import type { ResourceNode } from './resource-schemas';
import { ApiError } from '@/lib/api/client';

const scope = {
  tenantId: '00000000-0000-4000-8000-000000000001',
  projectId: '00000000-0000-4000-8000-000000000002',
  requirementId: '00000000-0000-4000-8000-000000000003',
};
const user = '00000000-0000-4000-8000-000000000004',
  fileA = '00000000-0000-4000-8000-000000000005',
  fileB = '00000000-0000-4000-8000-000000000006',
  attachment = '00000000-0000-4000-8000-000000000007',
  cid = '00000000-0000-4000-8000-000000000008',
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
vi.mock('@/features/ai/availability', () => ({
  aiAvailabilityQuery: () => ({
    queryKey: ['availability'],
    queryFn: () =>
      Promise.resolve({
        features: [{ feature: 'requirement_analysis', available: true, reason: null }],
      }),
  }),
  featureAvailability: () => ({ available: true, reason: null }),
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
const conversation = {
  id: cid,
  title: '需求分析',
  version: 1,
  nextSequence: 1,
  inFlightRequestId: null,
  updatedAt: '2026-10-30T00:00:00.000Z',
};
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
  vi.mocked(api.listAnalysisConversations).mockResolvedValue({ items: [], nextCursor: null });
  vi.mocked(api.getAnalysisMessages).mockResolvedValue({
    conversation,
    items: [],
    nextCursor: null,
  });
  vi.mocked(api.createAnalysisConversation).mockResolvedValue(conversation);
  vi.mocked(api.streamAnalysisMessage).mockResolvedValue({
    requestId: fileB,
    status: 'success',
    messageId: fileA,
    errorCode: null,
  });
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
      node: { ...node(), sortOrder: 1, version: 2 },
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
  it('sends only the explicitly selected PRD and preserves the original source revisions', async () => {
    harness(
      <RequirementAnalysisPanel
        scope={scope}
        requirementVersion={7}
        archived={false}
        onSource={() => undefined}
      />,
    );
    fireEvent.click(await screen.findByLabelText('指定 PRD'));
    fireEvent.click(await screen.findByLabelText('业务规则.md'));
    fireEvent.change(screen.getByLabelText('需求分析问题'), { target: { value: '边界是什么？' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() =>
      expect(api.streamAnalysisMessage).toHaveBeenCalledWith(
        scope,
        cid,
        {
          conversationVersion: 1,
          question: '边界是什么？',
          context: {
            mode: 'selected',
            requirementVersion: 7,
            prdVersion: 2,
            documents: [{ resourceId: fileA, contentRevision: 1 }],
          },
        },
        expect.any(String),
        expect.any(AbortSignal),
        expect.any(Function),
      ),
    );
  });
  it('shows provisional text while pending, then stops without publishing it as an answer', async () => {
    let release: (() => void) | undefined;
    let signal: AbortSignal | undefined;
    vi.mocked(api.streamAnalysisMessage).mockImplementation(
      (_scope, _cid, _body, _key, sentSignal, progress) => {
        signal = sentSignal;
        progress({ type: 'started', requestId: fileB });
        progress({ type: 'preview', text: '<script>untrusted</script>预览' });
        return new Promise((resolve) => {
          release = () =>
            resolve({ requestId: fileB, status: 'success', messageId: fileA, errorCode: null });
        });
      },
    );
    vi.mocked(api.cancelAnalysisRequest).mockResolvedValue({
      requestId: fileB,
      status: 'invalid',
      messageId: fileA,
      errorCode: 'AI_CANCELLED',
    });
    const { container } = harness(
      <RequirementAnalysisPanel
        scope={scope}
        requirementVersion={7}
        archived={false}
        onSource={() => undefined}
      />,
    );
    fireEvent.change(await screen.findByLabelText('需求分析问题'), {
      target: { value: '分析问题' },
    });
    await waitFor(() => expect(screen.getByRole('button', { name: '发送' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(await screen.findByLabelText('流式回答预览')).toHaveTextContent('临时预览，尚未保存');
    expect(container.querySelector('script')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '停止' }));
    await waitFor(() => expect(api.cancelAnalysisRequest).toHaveBeenCalledWith(scope, cid, fileB));
    await waitFor(() => expect(signal?.aborted).toBe(true));
    await act(() => Promise.resolve(release?.()));
    expect(screen.queryByLabelText('流式回答预览')).toBeNull();
    expect(screen.getByLabelText('需求分析问题')).toHaveValue('分析问题');
    expect(screen.getByRole('button', { name: '发送' })).toBeEnabled();
  });
  it('queries an unknown original request before allowing another generation', async () => {
    vi.mocked(api.streamAnalysisMessage).mockImplementation((_s, _c, _b, _k, _signal, progress) => {
      progress({ type: 'started', requestId: fileB });
      return Promise.reject(new ApiError(null, 'NETWORK_ERROR', '断流'));
    });
    vi.mocked(api.getAnalysisRequest).mockResolvedValue({
      requestId: fileB,
      status: 'failed',
      messageId: fileA,
      errorCode: 'AI_TIMEOUT',
    });
    harness(
      <RequirementAnalysisPanel
        scope={scope}
        requirementVersion={7}
        archived={false}
        onSource={() => undefined}
      />,
    );
    fireEvent.change(await screen.findByLabelText('需求分析问题'), {
      target: { value: '保留的问题' },
    });
    await waitFor(() => expect(screen.getByRole('button', { name: '发送' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    fireEvent.click(await screen.findByRole('button', { name: '回查原请求' }));
    await waitFor(() =>
      expect(api.getAnalysisRequest).toHaveBeenCalledWith(
        scope,
        cid,
        fileB,
        expect.any(AbortSignal),
      ),
    );
    expect(api.streamAnalysisMessage).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('需求分析问题')).toHaveValue('保留的问题');
    await waitFor(() => expect(screen.getByRole('button', { name: '发送' })).toBeEnabled());
  });
  it('reuses the exact original body and key if connection breaks before the request ID arrives', async () => {
    vi.mocked(api.streamAnalysisMessage)
      .mockRejectedValueOnce(new ApiError(null, 'NETWORK_ERROR', '断流'))
      .mockResolvedValueOnce({
        requestId: fileB,
        status: 'success',
        messageId: fileA,
        errorCode: null,
      });
    harness(
      <RequirementAnalysisPanel
        scope={scope}
        requirementVersion={7}
        archived={false}
        onSource={() => undefined}
      />,
    );
    fireEvent.change(await screen.findByLabelText('需求分析问题'), { target: { value: '原问题' } });
    await waitFor(() => expect(screen.getByRole('button', { name: '发送' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    const recover = await screen.findByRole('button', { name: '回查原请求' });
    vi.mocked(api.getAnalysisMessages).mockResolvedValue({
      conversation: { ...conversation, version: 99 },
      items: [],
      nextCursor: null,
    });
    fireEvent.click(recover);
    await waitFor(() => expect(api.streamAnalysisMessage).toHaveBeenCalledTimes(2));
    const calls = vi.mocked(api.streamAnalysisMessage).mock.calls;
    expect(calls[1]?.slice(0, 4)).toEqual(calls[0]?.slice(0, 4));
    expect(calls[1]?.[2].conversationVersion).toBe(1);
  });
  it('aborts an active stream when the panel is closed', async () => {
    let signal: AbortSignal | undefined;
    vi.mocked(api.streamAnalysisMessage).mockImplementation(
      (_s, _c, _b, _k, sentSignal, progress) => {
        signal = sentSignal;
        progress({ type: 'started', requestId: fileB });
        return new Promise((_resolve, reject) =>
          sentSignal.addEventListener(
            'abort',
            () => reject(new DOMException('closed', 'AbortError')),
            { once: true },
          ),
        );
      },
    );
    const result = harness(
      <RequirementAnalysisPanel
        scope={scope}
        requirementVersion={7}
        archived={false}
        onSource={() => undefined}
      />,
    );
    fireEvent.change(await screen.findByLabelText('需求分析问题'), { target: { value: '问题' } });
    await waitFor(() => expect(screen.getByRole('button', { name: '发送' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(signal).toBeDefined());
    result.unmount();
    expect(signal?.aborted).toBe(true);
  });
});
