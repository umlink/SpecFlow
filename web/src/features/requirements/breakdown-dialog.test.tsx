import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as aiApi from '@/features/ai/api';
import { BreakdownDialog } from './breakdown-button';
import * as resourceApi from './resource-api';
import { ApiError } from '@/lib/api/client';
import { clientErrorCodes } from '@/lib/api/error-codes';

vi.mock('@/features/ai/api');
vi.mock('./resource-api', () => ({
  getResourceTree: vi.fn().mockResolvedValue({
    treeVersion: 0,
    prdVersion: 0,
    previewAvailable: false,
    canManage: true,
    items: [],
  }),
}));
vi.mock('./queries', () => ({
  invalidateRequirementScope: vi.fn().mockResolvedValue(undefined),
}));

const tenantId = '01900000-0000-7000-8000-000000000002';
const projectId = '01900000-0000-7000-8000-000000000003';
const requirementId = '01900000-0000-7000-8000-0000000000e1';

function drafts() {
  return [
    {
      title: '拆出看板列配置',
      descriptionMd: '支持自定义列',
      priority: 'P1' as const,
      estimateHours: '4.00',
    },
    {
      title: '补看板空态',
      descriptionMd: null,
      priority: 'P2' as const,
      estimateHours: null,
    },
  ];
}
function harness() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <BreakdownDialog
          tenantId={tenantId}
          projectId={projectId}
          requirementId={requirementId}
          requirementVersion={7}
          open
          onOpenChange={() => {}}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
async function generate() {
  harness();
  await waitFor(() => expect(screen.getByRole('button', { name: /开始拆解/ })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: /开始拆解/ }));
  await screen.findByLabelText('草稿 1 标题');
}

beforeEach(() => {
  vi.mocked(aiApi.getBreakdownRequest)
    .mockReset()
    .mockRejectedValue(new ApiError(404, 1004, 'not found'));
  vi.mocked(aiApi.cancelBreakdownRequest).mockReset().mockResolvedValue({
    requestId: '01900000-0000-7000-8000-0000000000f1',
    status: 'invalid',
    errorCode: 'AI_CANCELLED',
    resultUnavailable: false,
  });
  vi.mocked(aiApi.generateBreakdown)
    .mockReset()
    .mockResolvedValue({
      requestId: '01900000-0000-7000-8000-0000000000f1',
      sourceVersion: 7,
      status: 'success',
      drafts: drafts().map((draft) => ({ ...draft, sourceIds: ['brief'] })),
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
      sources: [
        {
          sourceId: 'brief',
          name: '需求简要说明',
          category: 'brief',
          resourceId: null,
          contentRevision: 7,
        },
      ],
      contextHash: 'a'.repeat(64),
      staticPrototypeOnly: true,
    });
  vi.mocked(aiApi.confirmBreakdown)
    .mockReset()
    .mockResolvedValue({ createdTasks: [{ id: '01900000-0000-7000-8000-0000000000g1' }] });
});

describe('requirement breakdown drafts', () => {
  it('streams a read-only task preview before allowing edits and task creation', async () => {
    const fixture = await vi.mocked(aiApi.generateBreakdown).getMockImplementation()?.(
      tenantId,
      projectId,
      requirementId,
      7,
      'fixture',
    );
    if (!fixture) throw new Error('Missing fixture');
    let finish: (() => void) | undefined;
    vi.mocked(aiApi.generateBreakdown).mockImplementation((_t, _p, _r, _v, _k, _docs, stream) => {
      stream?.onProgress({ type: 'started', requestId: fixture.requestId });
      stream?.onProgress({
        type: 'preview',
        progress: {
          assessment: [{ requirement: '确认登录边界', explanation: '逐步评估覆盖' }],
          questions: ['是否需要验证码？'],
          drafts: [{ title: '校验登录输入', descriptionMd: '逐步补全的任务描述' }],
        },
      });
      return new Promise((resolve) => {
        finish = () => resolve(fixture);
      });
    });
    harness();
    await waitFor(() => expect(screen.getByRole('button', { name: '开始拆解' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: '开始拆解' }));
    expect(await screen.findByLabelText('拆解流式进度')).toHaveTextContent('校验登录输入');
    expect(screen.getByLabelText('拆解流式进度')).toHaveTextContent('是否需要验证码？');
    expect(screen.queryByLabelText('草稿 1 标题')).toBeNull();
    expect(screen.queryByRole('button', { name: /确认创建/ })).toBeNull();
    expect(aiApi.confirmBreakdown).not.toHaveBeenCalled();
    await act(() => Promise.resolve(finish?.()));
    await screen.findByLabelText('草稿 1 标题');
    expect(screen.queryByLabelText('拆解流式进度')).toBeNull();
  });
  it.each([false, true])(
    'stops an in-flight stream and preserves unknown cancellation state: %s',
    async (unknownCancellation) => {
      if (unknownCancellation)
        vi.mocked(aiApi.cancelBreakdownRequest).mockRejectedValueOnce(
          new ApiError(null, clientErrorCodes.NETWORK_ERROR, 'unknown'),
        );
      let signal: AbortSignal | undefined;
      vi.mocked(aiApi.generateBreakdown).mockImplementation((_t, _p, _r, _v, _k, _docs, stream) => {
        signal = stream?.signal;
        stream?.onProgress({ type: 'started', requestId: '01900000-0000-7000-8000-0000000000f1' });
        return new Promise((_resolve, reject) =>
          stream?.signal.addEventListener(
            'abort',
            () => reject(new DOMException('stopped', 'AbortError')),
            { once: true },
          ),
        );
      });
      harness();
      await waitFor(() => expect(screen.getByRole('button', { name: '开始拆解' })).toBeEnabled());
      fireEvent.click(screen.getByRole('button', { name: '开始拆解' }));
      fireEvent.click(await screen.findByRole('button', { name: '停止拆解' }));
      await waitFor(() => expect(signal?.aborted).toBe(true));
      expect(aiApi.cancelBreakdownRequest).toHaveBeenCalledTimes(1);
      await waitFor(() =>
        expect(
          screen.getByRole('button', { name: unknownCancellation ? '检查上次请求' : '开始拆解' }),
        ).toBeEnabled(),
      );
      expect(screen.queryByRole('button', { name: /确认创建/ })).toBeNull();
    },
  );
  it('sends only the manually selected PRD revision', async () => {
    const a = '01900000-0000-7000-8000-0000000000a1',
      b = '01900000-0000-7000-8000-0000000000b1';
    const node = (id: string, name: string) => ({
      id,
      name,
      category: 'prd' as const,
      nodeType: 'file' as const,
      parentId: null,
      sortOrder: 0,
      attachmentId: id,
      contentRevision: 3,
      version: 1,
      createdBy: id,
      uploaderId: id,
      updatedAt: '2026-10-30T00:00:00Z',
      mimeType: 'text/markdown',
      sizeBytes: 10,
    });
    vi.mocked(resourceApi.getResourceTree).mockResolvedValueOnce({
      treeVersion: 1,
      prdVersion: 1,
      previewAvailable: false,
      canManage: true,
      items: [node(a, '选定文档'), node(b, '未选文档')],
    });
    harness();
    fireEvent.click(await screen.findByLabelText('选定文档'));
    fireEvent.click(screen.getByRole('button', { name: '开始拆解' }));
    await screen.findByLabelText('草稿 1 标题');
    expect(vi.mocked(aiApi.generateBreakdown).mock.calls[0]?.[5]).toEqual([
      { resourceId: a, contentRevision: 3 },
    ]);
  });
  it('shows a zero-draft assessment without offering task creation', async () => {
    const base = await vi.mocked(aiApi.generateBreakdown).getMockImplementation()?.(
      tenantId,
      projectId,
      requirementId,
      7,
      'test',
    );
    if (!base || base.status !== 'success') throw new Error('Missing success fixture');
    vi.mocked(aiApi.generateBreakdown).mockResolvedValueOnce({ ...base, drafts: [] });
    harness();
    await waitFor(() => expect(screen.getByRole('button', { name: '开始拆解' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: '开始拆解' }));
    await screen.findByText('本次无需新增任务，或需要先澄清');
    expect(screen.queryByRole('button', { name: /确认创建/ })).not.toBeInTheDocument();
    expect(aiApi.confirmBreakdown).not.toHaveBeenCalled();
  });
  it('preserves edited drafts after a source conflict', async () => {
    vi.mocked(aiApi.confirmBreakdown).mockRejectedValueOnce(
      new ApiError(409, 1012, 'Source changed'),
    );
    await generate();
    fireEvent.change(screen.getByLabelText('草稿 1 标题'), { target: { value: '保留我的修改' } });
    fireEvent.click(screen.getByRole('button', { name: '确认创建 2 个任务' }));
    await screen.findByText('参考资料或已有任务已变化，请重新评估。本人草稿已保留。');
    expect(screen.getByLabelText('草稿 1 标题')).toHaveValue('保留我的修改');
  });
  it('explains a rejected request in Chinese', async () => {
    vi.mocked(aiApi.generateBreakdown).mockRejectedValueOnce(
      new ApiError(400, 1005, 'The request was rejected.'),
    );
    harness();
    await waitFor(() => expect(screen.getByRole('button', { name: '开始拆解' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: '开始拆解' }));
    await screen.findByText(
      '拆解参数未被接受，请刷新页面后重新选择参考资料；若仍失败，请联系管理员。',
    );
    expect(screen.queryByText('The request was rejected.')).not.toBeInTheDocument();
  });
  it('uses the original operation key to check an unknown generation result', async () => {
    vi.mocked(aiApi.generateBreakdown).mockRejectedValueOnce(
      new ApiError(null, clientErrorCodes.NETWORK_ERROR, 'Network unknown'),
    );
    harness();
    await waitFor(() => expect(screen.getByRole('button', { name: '开始拆解' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: '开始拆解' }));
    fireEvent.click(await screen.findByRole('button', { name: '检查上次请求' }));
    await screen.findByLabelText('草稿 1 标题');
    const attempts = vi.mocked(aiApi.generateBreakdown).mock.calls;
    expect(attempts[0]?.[4]).toBe(attempts[1]?.[4]);
    expect(attempts[0]?.[5]).toEqual(attempts[1]?.[5]);
  });
  it('queries a stream failure before permitting regeneration even when a request ID is known', async () => {
    const requestId = '01900000-0000-7000-8000-0000000000f1';
    vi.mocked(aiApi.generateBreakdown).mockRejectedValueOnce(
      Object.assign(new ApiError(500, 1017, 'Unknown commit'), { aiRequestId: requestId }),
    );
    vi.mocked(aiApi.getBreakdownRequest).mockResolvedValueOnce({
      requestId,
      status: 'processing',
      errorCode: null,
      resultUnavailable: false,
    });
    harness();
    await waitFor(() => expect(screen.getByRole('button', { name: '开始拆解' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: '开始拆解' }));
    fireEvent.click(await screen.findByRole('button', { name: '检查上次请求' }));
    await screen.findByText('原请求仍在处理中，可等待或停止；不会重复生成。');
    expect(aiApi.generateBreakdown).toHaveBeenCalledTimes(1);
    expect(aiApi.getBreakdownRequest).toHaveBeenCalledTimes(1);
  });
  it('starts from the generated drafts with every row selected', async () => {
    await generate();
    expect(screen.getByLabelText('草稿 1 标题')).toHaveValue('拆出看板列配置');
    expect(screen.getByLabelText('草稿 2 标题')).toHaveValue('补看板空态');
    expect(screen.getByRole('button', { name: /确认创建 2 个任务/ })).toBeEnabled();
  });

  it('sends edited titles, priority and estimate instead of the model output', async () => {
    await generate();
    fireEvent.change(screen.getByLabelText('草稿 1 标题'), {
      target: { value: '  自定义看板列  ' },
    });
    fireEvent.change(screen.getByLabelText('草稿 1 预估工时'), { target: { value: '6' } });
    fireEvent.change(screen.getByLabelText('草稿 1 描述'), { target: { value: '按列拖拽排序' } });
    // 第二条取消勾选，确认时不应出现
    fireEvent.click(screen.getByLabelText('选择草稿 2'));
    fireEvent.click(screen.getByRole('button', { name: /确认创建 1 个任务/ }));
    await waitFor(() => expect(aiApi.confirmBreakdown).toHaveBeenCalledTimes(1));
    const [, , , body] = vi.mocked(aiApi.confirmBreakdown).mock.calls[0]!;
    expect(body.tasks).toEqual([
      {
        title: '自定义看板列',
        descriptionMd: '按列拖拽排序',
        priority: 'P1',
        estimateHours: '6.00',
      },
    ]);
  });

  it('blocks confirmation while a selected draft has an empty title', async () => {
    await generate();
    fireEvent.change(screen.getByLabelText('草稿 1 标题'), { target: { value: '   ' } });
    expect(screen.getByText(/选中的草稿还有 1 条待修正/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /确认创建 2 个任务/ })).toBeDisabled();
  });

  it('rejects a non-positive estimate instead of silently dropping it', async () => {
    await generate();
    fireEvent.change(screen.getByLabelText('草稿 1 预估工时'), { target: { value: '0' } });
    expect(screen.getByText('预估工时需为大于 0 的数字')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /确认创建 2 个任务/ })).toBeDisabled();
  });
});
