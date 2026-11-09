import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { UnsavedNavigationProvider } from '@/hooks/use-unsaved-navigation';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as aiApi from '@/features/ai/api';
import { BreakdownPage } from './breakdown-page';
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
import type { BreakdownResult } from '@/features/ai/schemas';

vi.mock('@/components/business/markdown-editor', () => ({
  MarkdownEditor: ({
    value,
    onChange,
    ariaLabel,
    disabled,
  }: {
    value: string;
    onChange: (value: string) => void;
    ariaLabel: string;
    disabled?: boolean;
  }) => (
    <textarea
      aria-label={ariaLabel}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));

vi.mock('@/features/ai/api');
vi.mock('./api', () => ({
  getRequirement: vi.fn(),
  getRequirementTaskSummary: vi.fn(),
  listRequirementHistory: vi.fn(),
  listRequirements: vi.fn(),
}));
vi.mock('./resource-api', () => ({
  getResourceTree: vi.fn(),
  getResourceMarkdown: vi.fn(),
  listAnalysisConversations: vi.fn(),
  getAnalysisMessages: vi.fn(),
}));
vi.mock('@/features/projects', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/projects')>();
  return {
    ...actual,
    projectQuery: () => ({
      queryKey: ['project', 'breakdown-test'],
      queryFn: () => Promise.resolve(project()),
    }),
  };
});
let available = true;
vi.mock('@/features/ai/availability', () => ({
  aiAvailabilityQuery: () => ({
    queryKey: ['ai-availability', 'breakdown-test'],
    queryFn: () =>
      Promise.resolve({
        features: [{ feature: 'breakdown', available: true, reason: null }],
      }),
  }),
  featureAvailability: () => ({
    available,
    reason: available ? null : 'AI_FEATURE_DISABLED',
  }),
}));

const requestId = '01900000-0000-7000-8000-0000000000f1';
const firstDraft = {
  title: '拆出看板列配置',
  descriptionMd: '支持自定义列',
  priority: 'P1' as const,
  estimateHours: '4.00',
};
const secondDraft = {
  title: '补看板空态',
  descriptionMd: null,
  priority: 'P2' as const,
  estimateHours: null,
};
const sources = [
  {
    sourceId: 'brief',
    name: '需求简要说明',
    category: 'brief' as const,
    resourceId: null,
    contentRevision: 7,
  },
];
function success(overrides: Partial<Extract<BreakdownResult, { status: 'success' }>> = {}) {
  const result: Extract<BreakdownResult, { status: 'success' }> = {
    requestId,
    sourceVersion: 7,
    status: 'success',
    answerMd: '当前缺少看板配置与空态任务。',
    drafts: [
      { ...firstDraft, sourceIds: ['brief'] },
      { ...secondDraft, sourceIds: ['brief'] },
    ],
    assessment: [
      {
        requirement: '看板配置',
        coverage: 'uncovered',
        taskIds: [],
        sourceIds: ['brief'],
        explanation: '缺少开发任务',
      },
    ],
    questions: [],
    sources,
    contextHash: 'a'.repeat(64),
    staticPrototypeOnly: true,
    ...overrides,
  };
  return result;
}
function resourceTree(items: unknown[] = []) {
  return {
    treeVersion: 0,
    prdVersion: 0,
    previewAvailable: false,
    canManage: true,
    items,
  } as never;
}
function resourceFile(id: string, name: string) {
  return {
    id,
    category: 'prd' as const,
    nodeType: 'file' as const,
    parentId: null,
    name,
    sortOrder: 0,
    attachmentId: id,
    contentRevision: 3,
    version: 1,
    createdBy: tenantA,
    uploaderId: tenantA,
    updatedAt: '2026-10-30T00:00:00Z',
    mimeType: 'text/markdown',
    sizeBytes: 10,
  };
}
function harness() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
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
            element: <div>需求详情已打开</div>,
          },
        ],
      },
    ],
    {
      initialEntries: [
        `/organizations/${tenantA}/projects/${projectA}/requirements/${requirementA}/breakdown`,
      ],
    },
  );
  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}
async function ask(text = '请拆解当前需求') {
  const input = await screen.findByLabelText('输入拆解对话消息');
  fireEvent.change(input, { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  await screen.findByLabelText('草稿 1 标题');
}
beforeEach(() => {
  available = true;
  vi.mocked(requirementApi.getRequirement)
    .mockReset()
    .mockResolvedValue(requirementDetailFixture({ version: 7 }));
  vi.mocked(resourceApi.getResourceTree)
    .mockReset()
    .mockImplementation(() => Promise.resolve(resourceTree()));
  vi.mocked(aiApi.sendBreakdownMessage).mockReset().mockResolvedValue(success());
  vi.mocked(aiApi.getBreakdownRequest)
    .mockReset()
    .mockRejectedValue(new ApiError(404, 1004, 'not found'));
  vi.mocked(aiApi.cancelBreakdownRequest).mockReset().mockResolvedValue({
    requestId,
    status: 'invalid',
    errorCode: 'AI_CANCELLED',
    resultUnavailable: false,
  });
  vi.mocked(aiApi.confirmBreakdown)
    .mockReset()
    .mockResolvedValue({ createdTasks: [{ id: '01900000-0000-7000-8000-0000000000f2' }] });
});

describe('conversational requirement breakdown page', () => {
  it('guards in-app navigation and preserves edited drafts when continuing', async () => {
    harness();
    await ask();
    fireEvent.change(screen.getByLabelText('草稿 1 标题'), {
      target: { value: '保留编辑后的标题' },
    });
    fireEvent.click(screen.getByRole('link', { name: '返回需求详情' }));
    expect(await screen.findByRole('dialog', { name: '放弃未保存的修改？' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '继续编辑' }));
    expect(screen.getByLabelText('草稿 1 标题')).toHaveValue('保留编辑后的标题');
    fireEvent.click(screen.getByRole('link', { name: '返回需求详情' }));
    fireEvent.click(await screen.findByRole('button', { name: '放弃并离开' }));
    expect(await screen.findByText('需求详情已打开')).toBeInTheDocument();
    expect(aiApi.confirmBreakdown).not.toHaveBeenCalled();
  });

  it('guards unsent input and refresh through the shared navigation protection', async () => {
    harness();
    fireEvent.change(await screen.findByLabelText('输入拆解对话消息'), {
      target: { value: '未发送的问题' },
    });
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    fireEvent.click(screen.getByRole('link', { name: '返回需求详情' }));
    expect(await screen.findByRole('dialog', { name: '放弃未保存的修改？' })).toBeInTheDocument();
  });

  it('allows navigation after task creation has cleared the unconfirmed drafts', async () => {
    harness();
    await ask();
    fireEvent.click(screen.getByRole('button', { name: '确认创建 2 个任务' }));
    await waitFor(() => expect(screen.queryByLabelText('草稿 1 标题')).not.toBeInTheDocument());
    const returnLink = screen.getAllByRole('link', { name: '返回需求详情' })[0];
    if (!returnLink) throw new Error('Missing return link');
    fireEvent.click(returnLink);
    expect(await screen.findByText('需求详情已打开')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('shows a streamed answer before validated drafts and sends only the selected PRD revision', async () => {
    const prdA = '01900000-0000-7000-8000-0000000000a1';
    const prdB = '01900000-0000-7000-8000-0000000000b1';
    vi.mocked(resourceApi.getResourceTree).mockImplementation((_scope, category) =>
      Promise.resolve(
        resourceTree(
          category === 'prd'
            ? [resourceFile(prdA, '选定文档'), resourceFile(prdB, '未选文档')]
            : [],
        ),
      ),
    );
    let finish: ((value: BreakdownResult) => void) | undefined;
    vi.mocked(aiApi.sendBreakdownMessage).mockImplementation(
      (_tenant, _project, _requirement, _input, _key, stream) => {
        stream?.onProgress({ type: 'started', requestId });
        stream?.onProgress({ type: 'preview', text: '正在评估覆盖…' });
        return new Promise((resolve) => {
          finish = (value) => resolve(value);
        });
      },
    );
    harness();
    fireEvent.click(await screen.findByRole('checkbox', { name: '选定文档' }));
    const message = await screen.findByLabelText('输入拆解对话消息');
    fireEvent.change(message, { target: { value: '结合选定 PRD 拆解' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(await screen.findByLabelText('流式回答预览')).toHaveTextContent('正在评估覆盖…');
    expect(screen.queryByLabelText('草稿 1 标题')).toBeNull();
    expect(aiApi.confirmBreakdown).not.toHaveBeenCalled();
    act(() => {
      finish?.(success());
    });
    await screen.findByLabelText('草稿 1 标题');
    expect(screen.queryByLabelText('流式回答预览')).toBeNull();
    const input = vi.mocked(aiApi.sendBreakdownMessage).mock.calls[0]?.[3];
    expect(input?.selectedPrds).toEqual([{ resourceId: prdA, contentRevision: 3 }]);
    expect(input?.messages).toEqual([{ role: 'user', contentMd: '结合选定 PRD 拆解' }]);
  });

  it('creates only the edited, selected drafts after explicit confirmation', async () => {
    harness();
    await ask();
    fireEvent.change(screen.getByLabelText('草稿 1 标题'), {
      target: { value: '  自定义看板列  ' },
    });
    fireEvent.change(screen.getByLabelText('草稿 1 预估工时'), { target: { value: '6' } });
    fireEvent.change(screen.getByLabelText('草稿 1 描述'), {
      target: { value: '按列拖拽排序' },
    });
    fireEvent.click(screen.getByLabelText('选择草稿 2'));
    fireEvent.click(screen.getByRole('button', { name: '确认创建 1 个任务' }));
    await waitFor(() => expect(aiApi.confirmBreakdown).toHaveBeenCalledTimes(1));
    const [, , , body] = vi.mocked(aiApi.confirmBreakdown).mock.calls[0]!;
    expect(body).toEqual({
      requestId,
      sourceVersion: 7,
      tasks: [
        {
          title: '自定义看板列',
          descriptionMd: '按列拖拽排序',
          priority: 'P1',
          estimateHours: '6.00',
        },
      ],
    });
    expect(await screen.findByText('已创建 1 个任务')).toBeInTheDocument();
  });

  it('carries the assistant draft set into the next turn history', async () => {
    harness();
    await ask();
    const input = screen.getByLabelText('输入拆解对话消息');
    fireEvent.change(input, { target: { value: '把第二个任务合并进第一个' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(aiApi.sendBreakdownMessage).toHaveBeenCalledTimes(2));
    const messages = vi.mocked(aiApi.sendBreakdownMessage).mock.calls[1]?.[3]?.messages;
    expect(messages?.[0]).toEqual({ role: 'user', contentMd: '请拆解当前需求' });
    expect(messages?.[1]).toMatchObject({
      role: 'assistant',
      drafts: [
        { title: '拆出看板列配置', priority: 'P1', estimateHours: '4.00' },
        { title: '补看板空态', priority: 'P2', estimateHours: null },
      ],
    });
    expect(messages?.[2]).toEqual({
      role: 'user',
      contentMd: '把第二个任务合并进第一个',
    });
  });

  it('shows a zero-draft turn without offering task creation', async () => {
    vi.mocked(aiApi.sendBreakdownMessage).mockResolvedValue(
      success({ answerMd: '需求已被现有任务覆盖，无需新增。', drafts: [] }),
    );
    harness();
    const input = await screen.findByLabelText('输入拆解对话消息');
    fireEvent.change(input, { target: { value: '检查是否已覆盖' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(await screen.findByText('需求已被现有任务覆盖，无需新增。')).toBeInTheDocument();
    expect(
      screen.getByText('尚未生成草稿。可以继续对话澄清，再让 AI 输出任务建议。'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /确认创建/ })).not.toBeInTheDocument();
  });

  it('preserves edited drafts after a source conflict at confirmation', async () => {
    vi.mocked(aiApi.confirmBreakdown).mockRejectedValueOnce(
      new ApiError(409, 1012, 'Source changed'),
    );
    harness();
    await ask();
    fireEvent.change(screen.getByLabelText('草稿 1 标题'), {
      target: { value: '保留我的修改' },
    });
    fireEvent.click(screen.getByRole('button', { name: '确认创建 2 个任务' }));
    await screen.findByText(
      '参考资料或已有任务已变化，本次草稿不能创建。已保留你的编辑，请重新评估后确认。',
    );
    expect(screen.getByLabelText('草稿 1 标题')).toHaveValue('保留我的修改');
  });

  it('blocks confirmation while a selected draft has an empty title', async () => {
    harness();
    await ask();
    fireEvent.change(screen.getByLabelText('草稿 1 标题'), { target: { value: '   ' } });
    expect(screen.getByText(/选中的草稿还有 1 条待修正/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '确认创建 2 个任务' })).toBeDisabled();
  });

  it('rejects a non-positive estimate instead of silently dropping it', async () => {
    harness();
    await ask();
    fireEvent.change(screen.getByLabelText('草稿 1 预估工时'), { target: { value: '0' } });
    expect(screen.getByText('预估工时需为大于 0 的数字')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '确认创建 2 个任务' })).toBeDisabled();
  });

  it('checks the original request with its idempotency key after an unknown network result', async () => {
    vi.mocked(aiApi.sendBreakdownMessage).mockRejectedValueOnce(
      new ApiError(null, clientErrorCodes.NETWORK_ERROR, 'Network unknown'),
    );
    vi.mocked(aiApi.getBreakdownRequest).mockResolvedValueOnce({
      requestId,
      status: 'success',
      errorCode: null,
      resultUnavailable: true,
    });
    harness();
    const input = await screen.findByLabelText('输入拆解对话消息');
    fireEvent.change(input, { target: { value: '请拆解登录边界' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    fireEvent.click(await screen.findByRole('button', { name: '检查上次请求' }));
    await screen.findByText(/上次回答已完成，但临时内容无法恢复/);
    const key = vi.mocked(aiApi.sendBreakdownMessage).mock.calls[0]?.[4];
    expect(vi.mocked(aiApi.getBreakdownRequest).mock.calls[0]?.[3]).toBe(key);
    expect(aiApi.sendBreakdownMessage).toHaveBeenCalledTimes(1);
  });

  it('keeps the send action unavailable when the AI capability is disabled', async () => {
    available = false;
    harness();
    const input = await screen.findByLabelText('输入拆解对话消息');
    fireEvent.change(input, { target: { value: '请拆解' } });
    expect(screen.getByRole('button', { name: '发送' })).toBeDisabled();
    expect(await screen.findByText('AI 当前不可用')).toBeInTheDocument();
  });
});
