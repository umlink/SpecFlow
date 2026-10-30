import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RequirementResourcesPanel } from './requirement-resources-panel';
import { RequirementAnalysisPanel } from './requirement-analysis-panel';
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
  cid = '00000000-0000-4000-8000-000000000008';
vi.mock('./resource-api');
vi.mock('@/lib/auth/session', () => ({
  useSession: () => ({
    status: 'authenticated',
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
    items: [node(), node(fileB, '边界说明.md')],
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
  vi.mocked(api.sendAnalysisMessage).mockResolvedValue({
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
  it('keeps reading available in archived projects while disabling upload and write actions', async () => {
    harness(<RequirementResourcesPanel scope={scope} category="prd" archived />);
    await screen.findByRole('heading', { name: '规则' });
    expect(screen.getByRole('button', { name: '上传 PRD' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '替换当前文件' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '下载当前文件' })).toBeEnabled();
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
      expect(api.sendAnalysisMessage).toHaveBeenCalledWith(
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
      ),
    );
  });
});
