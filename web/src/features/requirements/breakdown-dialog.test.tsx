import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as aiApi from '@/features/ai/api';
import { BreakdownDialog } from './breakdown-button';

vi.mock('@/features/ai/api');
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
      <BreakdownDialog
        tenantId={tenantId}
        projectId={projectId}
        requirementId={requirementId}
        requirementVersion={7}
        open
        onOpenChange={() => {}}
      />
    </QueryClientProvider>,
  );
}
async function generate() {
  harness();
  fireEvent.click(screen.getByRole('button', { name: /开始拆解/ }));
  await screen.findByLabelText('草稿 1 标题');
}

beforeEach(() => {
  vi.mocked(aiApi.generateBreakdown).mockReset().mockResolvedValue({
    requestId: '01900000-0000-7000-8000-0000000000f1',
    sourceVersion: 7,
    status: 'success',
    drafts: drafts(),
  });
  vi.mocked(aiApi.confirmBreakdown)
    .mockReset()
    .mockResolvedValue({ createdTasks: [{ id: '01900000-0000-7000-8000-0000000000g1' }] });
});

describe('requirement breakdown drafts', () => {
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
