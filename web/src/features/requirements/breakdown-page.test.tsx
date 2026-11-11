import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { UnsavedNavigationProvider } from '@/hooks/use-unsaved-navigation';
import { BreakdownPage } from './breakdown-page';
import * as assistantApi from './requirement-assistant-api';
import * as resourceApi from './resource-api';
import * as requirementApi from './api';
import { ApiError } from '@/lib/api/client';
import { clientErrorCodes } from '@/lib/api/error-codes';
import { project } from '@/features/projects/project-fixtures.test-support';
import {
  projectA,
  requirementA,
  requirementDetailFixture,
  tenantA,
} from './requirement-fixtures.test-support';
import type { AssistantDraftResponse } from './requirement-assistant-schemas';
import type { AnalysisMessage } from './resource-schemas';
vi.mock('./requirement-assistant-api');
vi.mock('./resource-api');
vi.mock('./api');
vi.mock('@/lib/auth/session', () => ({ useSession: () => ({ scopeVersion: 1, tenants: [] }) }));
vi.mock('@/features/projects', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/projects')>()),
  projectQuery: () => ({
    queryKey: ['project', 'assistant-test'],
    queryFn: () => Promise.resolve(project()),
  }),
}));
vi.mock('@/features/projects/project-member-search-select', () => ({
  ProjectMemberSearchSelect: () => null,
}));
vi.mock('@/components/business/markdown-editor', () => ({
  MarkdownEditor: ({
    value,
    onChange,
    ariaLabel,
    disabled,
  }: {
    value: string;
    onChange: (v: string) => void;
    ariaLabel: string;
    disabled?: boolean;
  }) => (
    <textarea
      aria-label={ariaLabel}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));
// Layout/scroll measurements are verified in the browser; unit tests exercise the actual business controls.
vi.mock('@/components/ui/message-scroller', () => {
  const Box = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    MessageScrollerProvider: Box,
    MessageScroller: Box,
    MessageScrollerViewport: Box,
    MessageScrollerContent: Box,
    MessageScrollerItem: Box,
    MessageScrollerButton: () => null,
  };
});
let available = true;
vi.mock('@/features/ai/availability', () => ({
  aiAvailabilityQuery: () => ({
    queryKey: ['availability', 'assistant-test'],
    queryFn: () => Promise.resolve({ features: [] }),
  }),
  featureAvailability: () => ({ available, reason: available ? null : 'AI_FEATURE_DISABLED' }),
}));
const cid = '01900000-0000-7000-8000-000000000001',
  requestId = '01900000-0000-7000-8000-000000000002',
  draftId = '01900000-0000-7000-8000-000000000003',
  fileId = '01900000-0000-7000-8000-000000000004';
const source = {
  sourceId: 'brief',
  resourceId: null,
  name: '需求简述',
  contentRevision: 0,
  attachmentId: null,
  sha256: 'a'.repeat(64),
  headings: [],
};
const conv = () => ({
  id: cid,
  title: 'AI 助手',
  version: 1,
  nextSequence: 1,
  draftVersion: 0,
  inFlightRequestId: null,
  updatedAt: '2026-11-11T00:00:00Z',
});
let conversation = conv();
let rows: AnalysisMessage[] = [];
let data: AssistantDraftResponse = {
  draftVersion: 0,
  draftSet: null,
  sourceState: 'current',
  changedReasons: [],
};
const request = () => ({
  requestId,
  status: 'success' as const,
  messageId: requestId,
  errorCode: null,
  intent: 'discussion' as const,
  conversationVersion: 3,
  draftVersion: data.draftVersion,
});
function pendingDrafts(): AssistantDraftResponse {
  return {
    draftVersion: 1,
    sourceState: 'current',
    changedReasons: [],
    draftSet: {
      schemaVersion: 1,
      sourceRequestId: requestId,
      sourceMessageId: requestId,
      sourceVersion: 0,
      sourceSnapshot: { contextHash: 'a'.repeat(64), selectedPrds: [] },
      state: 'pending',
      drafts: [
        {
          draftId,
          title: '实现登录校验',
          descriptionMd: '支持验收边界',
          priority: 'P1',
          estimateHours: null,
          assigneeId: null,
          sourceIds: ['brief'],
        },
      ],
      selectedDraftIds: [draftId],
      confirmation: null,
    },
  };
}
function harness() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });
  const router = createMemoryRouter(
    [
      {
        element: (
          <UnsavedNavigationProvider>
            <Outlet />
          </UnsavedNavigationProvider>
        ),
        children: [
          {
            path: '/organizations/:tenantId/projects/:projectId/requirements/:requirementId/breakdown',
            element: <BreakdownPage />,
          },
          {
            path: '/organizations/:tenantId/projects/:projectId/requirements/:requirementId',
            element: <p>需求详情</p>,
          },
        ],
      },
    ],
    {
      initialEntries: [
        `/organizations/${tenantA}/projects/${projectA}/requirements/${requirementA}/breakdown?conversationId=${cid}`,
      ],
    },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { client, router };
}
beforeEach(() => {
  vi.resetAllMocks();
  available = true;
  conversation = conv();
  rows = [];
  data = { draftVersion: 0, draftSet: null, sourceState: 'current', changedReasons: [] };
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.mocked(requirementApi.getRequirement).mockResolvedValue(
    requirementDetailFixture({ version: 0 }),
  );
  vi.mocked(resourceApi.getResourceTree).mockImplementation((_scope, category) =>
    Promise.resolve({
      treeVersion: 0,
      prdVersion: 0,
      previewAvailable: false,
      canManage: false,
      items:
        category === 'prd'
          ? [
              {
                id: fileId,
                name: '业务规则.md',
                category: 'prd',
                nodeType: 'file',
                parentId: null,
                sortOrder: 0,
                attachmentId: null,
                contentRevision: 3,
                version: 0,
                createdBy: tenantA,
                uploaderId: null,
                updatedAt: '2026-11-11T00:00:00Z',
                mimeType: 'text/markdown',
                sizeBytes: 10,
              },
            ]
          : [],
    }),
  );
  vi.mocked(resourceApi.listAnalysisConversations).mockImplementation(() =>
    Promise.resolve({ items: [conversation], nextCursor: null }),
  );
  vi.mocked(resourceApi.getAnalysisMessages).mockImplementation(() =>
    Promise.resolve({ conversation, items: rows, nextCursor: null }),
  );
  vi.mocked(assistantApi.getAssistantDrafts).mockImplementation(() => Promise.resolve(data));
  vi.mocked(assistantApi.createAnalysisConversation).mockImplementation(() =>
    Promise.resolve(conversation),
  );
  vi.mocked(assistantApi.streamAnalysisMessage).mockImplementation(
    (_scope, _cid, body, _key, _signal, progress) => {
      progress({ type: 'started', requestId });
      if (body.intent === 'breakdown') data = pendingDrafts();
      conversation = { ...conversation, version: 3, draftVersion: data.draftVersion };
      return Promise.resolve({ ...request(), intent: body.intent ?? 'discussion' });
    },
  );
  vi.mocked(assistantApi.saveAssistantDrafts).mockImplementation((_scope, _cid, body) => {
    if (!data.draftSet) throw new Error('No draft set');
    data = {
      ...data,
      draftVersion: data.draftVersion + 1,
      draftSet: {
        ...data.draftSet,
        drafts: body.drafts.map((d) => ({
          ...d,
          priority: d.priority ?? 'P2',
          sourceIds: ['brief'],
        })),
        selectedDraftIds: body.selectedDraftIds,
      },
    };
    return Promise.resolve(data);
  });
  vi.mocked(assistantApi.confirmAssistantDrafts).mockImplementation(() => {
    const confirmation = {
      confirmedAt: '2026-11-11T00:00:00Z',
      createdTasks: [{ draftId, id: fileId, code: 'FLOW-T-9' }],
    };
    if (data.draftSet)
      data = {
        ...data,
        draftVersion: data.draftVersion + 1,
        draftSet: { ...data.draftSet, state: 'confirmed', confirmation },
      };
    return Promise.resolve({ draftVersion: data.draftVersion, confirmation });
  });
});
async function ready() {
  await screen.findByRole('heading', { name: 'AI 助手' });
  await waitFor(() => expect(screen.getByRole('button', { name: '发送' })).toBeDisabled());
  await waitFor(() => expect(assistantApi.getAssistantDrafts).toHaveBeenCalled());
}
describe('unified persistent requirement assistant', () => {
  it('shows the sent question and a waiting reply before the server acknowledges the stream', async () => {
    vi.mocked(assistantApi.streamAnalysisMessage).mockImplementation(() => new Promise(() => {}));
    harness();
    await ready();
    fireEvent.change(screen.getByRole('textbox', { name: '需求讨论问题' }), {
      target: { value: '即时发送回显问题' },
    });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(assistantApi.streamAnalysisMessage).toHaveBeenCalled());
    expect(screen.getByText('即时发送回显问题', { selector: 'p' })).toBeVisible();
    expect(screen.getByRole('textbox', { name: '需求讨论问题' })).toHaveValue('');
    expect(screen.getByRole('status', { name: '助手回复状态' })).toHaveTextContent('正在发送');
  });
  it('renders growing previews before completion and reconciles local/server messages once', async () => {
    let emit: Parameters<typeof assistantApi.streamAnalysisMessage>[5] | undefined;
    let finish: (() => void) | undefined;
    const message = (
      role: 'user' | 'assistant',
      status: 'pending' | 'completed',
      contentMd: string,
    ): AnalysisMessage => ({
      id: role === 'user' ? fileId : requestId,
      sequence: role === 'user' ? 1 : 2,
      role,
      intent: 'discussion',
      status,
      contentMd,
      payload: null,
      aiRequestId: requestId,
      contextHash: 'hash',
      sourceManifest: null,
      createdAt: '2026-11-11T00:00:00Z',
    });
    vi.mocked(assistantApi.streamAnalysisMessage).mockImplementation(
      (_scope, _cid, _body, _key, _signal, progress) => {
        emit = progress;
        return new Promise((resolve) => {
          finish = () => {
            rows = [
              message('user', 'completed', '分片回显测试'),
              message('assistant', 'completed', '第一段，第二段。'),
            ];
            resolve(request());
          };
        });
      },
    );
    const { client } = harness();
    await ready();
    fireEvent.change(screen.getByRole('textbox', { name: '需求讨论问题' }), {
      target: { value: '分片回显测试' },
    });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(emit).toBeDefined());
    await act(async () => {
      emit?.({ type: 'started', requestId });
      rows = [message('user', 'completed', '分片回显测试'), message('assistant', 'pending', '')];
      await client.invalidateQueries();
    });
    expect(screen.getAllByText('分片回显测试', { selector: 'p' })).toHaveLength(1);
    expect(screen.getByRole('status', { name: '助手回复状态' })).toHaveTextContent('正在思考');
    act(() => emit?.({ type: 'preview', text: '第一段' }));
    expect(await screen.findByText('第一段', { selector: 'p' })).toBeVisible();
    act(() => emit?.({ type: 'preview', text: '第一段，第二段。' }));
    expect(await screen.findByText('第一段，第二段。', { selector: 'p' })).toBeVisible();
    await act(async () => {
      finish?.();
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(screen.queryByRole('status', { name: '助手回复状态' })).not.toBeInTheDocument(),
    );
    expect(screen.getAllByText('分片回显测试', { selector: 'p' })).toHaveLength(1);
    expect(screen.getAllByText('第一段，第二段。', { selector: 'p' })).toHaveLength(1);
  });
  it('restores the question when the server definitively rejects the send', async () => {
    vi.mocked(assistantApi.streamAnalysisMessage).mockRejectedValue(
      new ApiError(409, 1007, '版本冲突，请核对'),
    );
    harness();
    await ready();
    fireEvent.change(screen.getByRole('textbox', { name: '需求讨论问题' }), {
      target: { value: '保留被拒绝的问题' },
    });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await screen.findByText('版本冲突，请核对');
    expect(screen.getByRole('textbox', { name: '需求讨论问题' })).toHaveValue('保留被拒绝的问题');
    expect(screen.queryByText('保留被拒绝的问题', { selector: 'p' })).not.toBeInTheDocument();
  });
  it('restores personal history without generating automatically', async () => {
    rows = [
      {
        id: requestId,
        sequence: 2,
        role: 'assistant',
        intent: 'discussion',
        payload: null,
        contentMd: '已保存的需求说明',
        aiRequestId: requestId,
        status: 'completed',
        contextHash: 'hash',
        sourceManifest: {
          requirementVersion: 0,
          prdVersion: 0,
          mode: 'all',
          sources: [source],
          citations: [],
        },
        createdAt: '2026-11-11T00:00:00Z',
      },
    ];
    rows.push({
      id: fileId,
      sequence: 4,
      role: 'assistant',
      intent: 'discussion',
      payload: null,
      contentMd: '',
      aiRequestId: fileId,
      status: 'invalid',
      contextHash: 'hash',
      sourceManifest: null,
      createdAt: '2026-11-11T00:00:00Z',
    });
    vi.mocked(assistantApi.getAnalysisRequest).mockResolvedValue({
      ...request(),
      status: 'invalid',
      errorCode: 'SOURCE_CHANGED',
    });
    harness();
    await ready();
    expect(await screen.findByText('已保存的需求说明')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '查看失败原因' }));
    expect(await screen.findByText(/参考资料已变化，本次生成未保存/)).toBeInTheDocument();
    expect(assistantApi.streamAnalysisMessage).not.toHaveBeenCalled();
  });
  it('sends discussion independently without creating or replacing task drafts', async () => {
    harness();
    await ready();
    fireEvent.change(screen.getByRole('textbox', { name: '需求讨论问题' }), {
      target: { value: '访客可以提交吗？' },
    });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(assistantApi.streamAnalysisMessage).toHaveBeenCalled());
    expect(vi.mocked(assistantApi.streamAnalysisMessage).mock.calls[0]?.[2]).toMatchObject({
      intent: 'discussion',
      question: '访客可以提交吗？',
      conversationVersion: 1,
    });
    expect(assistantApi.confirmAssistantDrafts).not.toHaveBeenCalled();
  });
  it('previews a generation and passes only explicitly selected PRD revisions', async () => {
    let finish: (() => void) | undefined;
    vi.mocked(assistantApi.streamAnalysisMessage).mockImplementation(
      (_scope, _cid, _body, _key, _signal, progress) =>
        new Promise((resolve) => {
          progress({ type: 'started', requestId });
          progress({ type: 'preview', text: '正在核对范围' });
          finish = () => {
            data = pendingDrafts();
            resolve({ ...request(), intent: 'breakdown' });
          };
        }),
    );
    harness();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: '参考资料' }));
    fireEvent.click(screen.getByRole('checkbox', { name: '采用全部 PRD' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /业务规则.md/ }));
    fireEvent.click(screen.getByRole('button', { name: '生成任务草稿' }));
    expect(await screen.findByText('正在核对范围')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('实现登录校验')).not.toBeInTheDocument();
    expect(vi.mocked(assistantApi.streamAnalysisMessage).mock.calls[0]?.[2]).toMatchObject({
      intent: 'breakdown',
      draftVersion: 0,
      context: { mode: 'selected', documents: [{ resourceId: fileId, contentRevision: 3 }] },
    });
    await act(async () => {
      finish?.();
      await Promise.resolve();
    });
    expect(await screen.findByDisplayValue('实现登录校验')).toBeInTheDocument();
  });
  it('saves manual edits and creates the selected tasks only after confirmation', async () => {
    data = pendingDrafts();
    harness();
    await ready();
    const title = await screen.findByDisplayValue('实现登录校验');
    fireEvent.change(title, { target: { value: '人工修改的校验任务' } });
    expect(screen.getByRole('button', { name: '发送' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '保存草稿' }));
    await waitFor(() => expect(assistantApi.saveAssistantDrafts).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('button', { name: '保存草稿' })).toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: '确认创建' }));
    expect(assistantApi.confirmAssistantDrafts).not.toHaveBeenCalled();
    expect(screen.getByRole('region', { name: '任务创建确认' })).toBeInTheDocument();
    expect(screen.getByDisplayValue('人工修改的校验任务')).toBeDisabled();
    expect(screen.getByRole('button', { name: '生成任务草稿' })).toBeDisabled();
    expect(screen.queryByRole('dialog', { name: /创建选中的/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '确认创建任务' }));
    await waitFor(() => expect(assistantApi.confirmAssistantDrafts).toHaveBeenCalled());
    expect(vi.mocked(assistantApi.confirmAssistantDrafts).mock.calls[0]?.[2]).toMatchObject({
      draftVersion: 2,
      sourceRequestId: requestId,
      drafts: [{ draftId, title: '人工修改的校验任务' }],
      selectedDraftIds: [draftId],
    });
    expect(await screen.findByRole('link', { name: 'FLOW-T-9' })).toBeInTheDocument();
  });
  it('preserves dirty edits after a 409 instead of overwriting them with a refetch', async () => {
    data = pendingDrafts();
    vi.mocked(assistantApi.saveAssistantDrafts).mockRejectedValue(
      new ApiError(409, 1007, '版本冲突，请核对'),
    );
    const { client } = harness();
    await ready();
    fireEvent.change(await screen.findByDisplayValue('实现登录校验'), {
      target: { value: '本地未保存标题' },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存草稿' }));
    expect(await screen.findByText('版本冲突，请核对')).toBeInTheDocument();
    data = { ...pendingDrafts(), draftVersion: 2 };
    await act(() => client.invalidateQueries());
    expect(screen.getByDisplayValue('本地未保存标题')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: '确认创建' })).toBeDisabled());
  });
  it('blocks stale-source confirmation and validates title/estimate edits', async () => {
    data = { ...pendingDrafts(), sourceState: 'changed', changedReasons: ['来源已变化'] };
    harness();
    await ready();
    expect(await screen.findByText('来源已变化')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '确认创建' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('标题'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('估算工时（可留空）'), { target: { value: '-1' } });
    fireEvent.click(screen.getByRole('button', { name: '保存草稿' }));
    expect(await screen.findByText('请填写任务标题')).toBeInTheDocument();
    expect(assistantApi.saveAssistantDrafts).not.toHaveBeenCalled();
  });
  it('recovers a network-unknown request by its original key', async () => {
    vi.mocked(assistantApi.streamAnalysisMessage).mockRejectedValue(
      new ApiError(null, clientErrorCodes.NETWORK_ERROR, '网络结果未知'),
    );
    vi.mocked(assistantApi.getAssistantRequestByKey).mockResolvedValue(request());
    harness();
    await ready();
    fireEvent.change(screen.getByRole('textbox', { name: '需求讨论问题' }), {
      target: { value: '澄清范围' },
    });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    fireEvent.click(await screen.findByRole('button', { name: '回查原请求' }));
    await waitFor(() => expect(assistantApi.getAssistantRequestByKey).toHaveBeenCalled());
    expect(vi.mocked(assistantApi.getAssistantRequestByKey).mock.calls[0]?.[2]).toBe(
      vi.mocked(assistantApi.streamAnalysisMessage).mock.calls[0]?.[3],
    );
    expect(assistantApi.streamAnalysisMessage).toHaveBeenCalledTimes(1);
  });
  it('uses the shared leave guard for unsent discussion', async () => {
    harness();
    await ready();
    fireEvent.change(screen.getByRole('textbox', { name: '需求讨论问题' }), {
      target: { value: '尚未发送的补充' },
    });
    fireEvent.click(screen.getByRole('link', { name: '返回需求' }));
    expect(await screen.findByRole('dialog', { name: '放弃未保存的修改？' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '继续编辑' }));
    expect(screen.getByRole('textbox', { name: '需求讨论问题' })).toHaveValue('尚未发送的补充');
  });
  it('deletes a confirmed current conversation without restoring it from cached history', async () => {
    data = pendingDrafts();
    vi.mocked(assistantApi.deleteAnalysisConversation).mockImplementation(() => {
      vi.mocked(resourceApi.listAnalysisConversations).mockResolvedValue({
        items: [],
        nextCursor: null,
      });
      return Promise.resolve();
    });
    const { router } = harness();
    await ready();
    fireEvent.change(await screen.findByDisplayValue('实现登录校验'), {
      target: { value: '删除前的本地修改' },
    });
    fireEvent.click(screen.getByRole('button', { name: '删除当前会话' }));
    fireEvent.click(await screen.findByRole('button', { name: '确认删除' }));
    await waitFor(() => expect(assistantApi.deleteAnalysisConversation).toHaveBeenCalled());
    await waitFor(() => expect(router.state.location.search).not.toContain('conversationId'));
    expect(screen.queryByRole('dialog', { name: '放弃未保存的修改？' })).not.toBeInTheDocument();
  });
  it('keeps draft edits when loading the original reply moves them within the conversation', async () => {
    data = pendingDrafts();
    const message = (id: string, sequence: number, contentMd: string): AnalysisMessage => ({
      id,
      sequence,
      role: 'assistant',
      intent: 'discussion',
      payload: null,
      contentMd,
      aiRequestId: id,
      status: 'completed',
      sourceManifest: null,
      contextHash: 'hash',
      createdAt: '2026-11-11T00:00:00Z',
    });
    vi.mocked(resourceApi.getAnalysisMessages).mockImplementation((_scope, _cid, _signal, cursor) =>
      Promise.resolve({
        conversation,
        items: cursor
          ? [message(requestId, 2, '原始生成回复')]
          : [message(fileId, 4, '后续讨论回复')],
        nextCursor: cursor ? null : requestId,
      }),
    );
    harness();
    await ready();
    fireEvent.change(await screen.findByDisplayValue('实现登录校验'), {
      target: { value: '保留对话内的人工编辑' },
    });
    fireEvent.click(screen.getByRole('button', { name: '加载更早消息' }));
    expect(await screen.findByText('原始生成回复')).toBeInTheDocument();
    expect(screen.getByDisplayValue('保留对话内的人工编辑')).toBeInTheDocument();
    expect(screen.getAllByRole('region', { name: '当前任务草稿' })).toHaveLength(1);
    expect(assistantApi.saveAssistantDrafts).not.toHaveBeenCalled();
  });
  it('allows saved history reading when both model capabilities are unavailable', async () => {
    available = false;
    harness();
    await ready();
    expect(screen.getByRole('heading', { name: 'AI 助手' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '生成任务草稿' })).toBeDisabled();
  });
});
