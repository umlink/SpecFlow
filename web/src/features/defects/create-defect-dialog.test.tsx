import type { ComponentProps } from 'react';
import type { RichDocument } from '@/lib/rich-text';
import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { ApiError } from '@/lib/api/client';
import { clientErrorCodes } from '@/lib/api/error-codes';
import { CreateDefectDialog } from './create-defect-dialog';
import { createDefect } from './api';

vi.mock('./api', () => ({ createDefect: vi.fn() }));
const access = vi.hoisted(() => ({ canWrite: true }));
vi.mock('@/features/projects', () => ({
  useProjectAccess: () => access,
  ProjectMemberSearchSelect: () => null,
}));
vi.mock('@/features/requirements', () => ({
  requirementDetailQuery: (tenantId: string, projectId: string, requirementId: string) => ({
    queryKey: ['requirements', tenantId, projectId, requirementId],
    queryFn: () => Promise.resolve({ code: 'FIX-R-1', title: '来源需求名称' }),
  }),
}));
vi.mock('@/components/business/markdown-editor', () => ({
  MarkdownEditor: ({
    value,
    onChange,
    ariaLabel,
    disabled,
  }: {
    value: string;
    onChange: (value: string, document: RichDocument) => void;
    ariaLabel: string;
    disabled: boolean;
  }) => (
    <textarea
      aria-label={ariaLabel}
      value={value}
      disabled={disabled}
      onChange={(e) =>
        onChange(e.target.value, {
          version: 1,
          content: {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: e.target.value }] }],
          },
        })
      }
    />
  ),
}));

const id = '01900000-0000-7000-8000-000000000001';
const actor = { id, displayName: '报告人' };
const created: Awaited<ReturnType<typeof createDefect>> = {
  id,
  code: 'FIX-D-1',
  projectId: id,
  title: '网络重试缺陷',
  status: 'reported',
  resolution: null,
  severity: 'medium',
  scene: 'offline',
  category: 'FUNCTIONAL',
  priority: 'P2',
  reporter: actor,
  assignee: null,
  requirement: null,

  requirementSnapshot: null,

  source: null,

  version: 0,
  createdBy: actor,
  createdAt: '2026-11-03T00:00:00Z',
  updatedAt: '2026-11-03T00:00:00Z',
  descriptionMd: null,
  resolutionReasonMd: null,
  latestFix: null,
  startedAt: null,
  fixedAt: null,
  closedAt: null,
};
function harness(props: Partial<ComponentProps<typeof CreateDefectDialog>> = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <CreateDefectDialog tenantId={id} projectId={id} initialRequirementId={id} {...props} />
      ),
    },
  ]);
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}
async function submit() {
  fireEvent.click(screen.getByRole('button', { name: '新建缺陷' }));
  fireEvent.change(await screen.findByLabelText('标题'), { target: { value: created.title } });
  fireEvent.change(screen.getByLabelText('缺陷问题描述'), {
    target: { value: '提交后页面没有响应' },
  });
  fireEvent.click(screen.getByRole('button', { name: '提交缺陷' }));
}
beforeEach(() => {
  access.canWrite = true;
  vi.mocked(createDefect).mockReset();
});

it('opens the shared one-editor form with the requirement picker after priority', async () => {
  harness({ open: true, onOpenChange: () => {} });
  expect(await screen.findByRole('dialog', { name: '新建缺陷' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '新建缺陷' })).not.toBeInTheDocument();
  const priority = screen.getByRole('button', { name: '优先级' });
  const requirement = screen.getByRole('combobox', { name: '关联需求' });
  expect(requirement.parentElement).toContainElement(priority);
  expect(priority.compareDocumentPosition(requirement) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
  expect(screen.getByRole('textbox', { name: '缺陷问题描述' })).toHaveProperty(
    'value',
    expect.stringContaining('### 4. 环境信息'),
  );
  expect(screen.getAllByRole('textbox')).toHaveLength(2);
});

it.each([
  ['defect list', undefined],
  ['test case', id],
] as const)(
  'submits the default category when creating from the %s',
  async (_, sourceTestCaseId) => {
    vi.mocked(createDefect).mockResolvedValue(created);
    harness({ open: true, onOpenChange: () => {}, sourceTestCaseId, initialTitle: created.title });
    const trigger = await screen.findByRole('button', { name: '缺陷类型' });
    expect(trigger).toHaveTextContent('功能异常');
    fireEvent.click(screen.getByRole('button', { name: '提交缺陷' }));
    await waitFor(() => expect(createDefect).toHaveBeenCalledTimes(1));
    expect(vi.mocked(createDefect).mock.calls[0]?.[2]).toMatchObject({ category: 'FUNCTIONAL' });
  },
);

it.each([
  new ApiError(null, clientErrorCodes.NETWORK_ERROR, '网络结果未知'),
  new ApiError(408, 1016, '请求超时'),
  new ApiError(503, 1016, '服务暂时不可用'),
  new ApiError(200, clientErrorCodes.INVALID_RESPONSE, '响应格式无效'),
])('replays a committed create with the original body and key after $code', async (failure) => {
  const persisted = new Map<string, typeof created>();
  let loseResponse = true;
  vi.mocked(createDefect).mockImplementation((_tenant, _project, body, key) => {
    if (!persisted.has(key)) persisted.set(key, { ...created, title: body.title });
    if (loseResponse) {
      loseResponse = false;
      return Promise.reject(failure);
    }
    const result = persisted.get(key);
    if (!result) throw new Error('Missing committed defect');
    return Promise.resolve(result);
  });
  const router = harness();
  await submit();
  await screen.findByText(/请重试原提交确认结果/);
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  expect(screen.getByLabelText('标题')).toBeDisabled();
  expect(screen.getByLabelText('缺陷问题描述')).toBeDisabled();
  // Closing and reopening the dialog retains the unresolved request.
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  fireEvent.click(screen.getByRole('button', { name: '新建缺陷' }));
  fireEvent.click(await screen.findByRole('button', { name: '重试原提交' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(router.state.location.search).toBe('');
  const [first, retry] = vi.mocked(createDefect).mock.calls;
  expect(retry?.[2]).toEqual(first?.[2]);
  expect(retry?.[3]).toBe(first?.[3]);
  expect(persisted.size).toBe(1);
});

it('unlocks an explicitly rejected request and uses a new key for corrected input', async () => {
  vi.mocked(createDefect)
    .mockRejectedValueOnce(new ApiError(400, 1005, '标题不被接受'))
    .mockResolvedValue(created);
  harness();
  await submit();
  await screen.findByText('标题不被接受');
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  expect(screen.getByLabelText('标题')).toBeEnabled();
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: '修正后的缺陷标题' } });
  fireEvent.click(screen.getByRole('button', { name: '提交缺陷' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  const [first, corrected] = vi.mocked(createDefect).mock.calls;
  expect(corrected?.[2].title).toBe('修正后的缺陷标题');
  expect(corrected?.[3]).not.toBe(first?.[3]);
});

it('keeps a failed submission scoped to its original source and initializes a different source independently', async () => {
  const firstSource = '01900000-0000-7000-8000-000000000002';
  const secondSource = '01900000-0000-7000-8000-000000000003';
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  vi.mocked(createDefect)
    .mockRejectedValueOnce(new ApiError(null, clientErrorCodes.NETWORK_ERROR, '网络结果未知'))
    .mockResolvedValue(created);
  const onOpenChange = vi.fn();
  function DifferentSources() {
    const location = useLocation();
    const second = location.search === '?case=B';
    const source = second ? secondSource : firstSource;
    return (
      <CreateDefectDialog
        tenantId={id}
        projectId={id}
        initialRequirementId={source}
        sourceTestCaseId={source}
        initialTitle={second ? '来源 B' : '来源 A'}
        initialReproStepsMd={second ? '1. 打开 B' : '1. 打开 A'}
        initialExpectedMd="1. 正常展示页面"
        open={location.search !== '?closed'}
        onOpenChange={onOpenChange}
        keepRequestsOnSearchChange
      />
    );
  }
  const router = createMemoryRouter([
    { path: '/', element: <DifferentSources /> },
    { path: '/other', element: <p>另一页面</p> },
  ]);
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const requirement = (await screen.findByText('来源需求名称')).closest('dl');
  expect(requirement).toHaveTextContent(/^需求：来源需求名称$/);
  expect(requirement?.parentElement).toContainElement(
    screen.getByRole('button', { name: '优先级' }),
  );
  expect(screen.queryByLabelText('关联需求')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('缺陷实际结果')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('缺陷复现步骤')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('缺陷环境信息')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('缺陷期望结果')).not.toBeInTheDocument();
  const originalDescription = [
    '### 1. 复现步骤',
    '> 通过哪些步骤触发问题',
    '1. 打开 A',
    '### 2. 实际结果',
    '> 缺陷的具体现象',
    '### 3. 期望结果',
    '> 正常的表现和功能要求是什么',
    '1. 正常展示页面',
    '### 4. 环境信息',
    '> 当前出现缺陷的设备信息以及附带的特殊前提调整等',
  ].join('\n\n');
  const firstDescription = originalDescription.replace(
    '> 缺陷的具体现象',
    '> 缺陷的具体现象\n\n仅 A 的结果',
  );
  expect(screen.getByLabelText('缺陷问题描述')).toHaveValue(originalDescription);
  fireEvent.change(screen.getByLabelText('缺陷问题描述'), {
    target: { value: firstDescription },
  });
  fireEvent.click(screen.getByRole('button', { name: '缺陷类型' }));
  fireEvent.click(await screen.findByRole('menuitemradio', { name: '体验问题' }));
  fireEvent.click(screen.getByRole('button', { name: '提交缺陷' }));
  await screen.findByRole('alertdialog');
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  await screen.findByRole('button', { name: '重试原提交' });
  await act(() => router.navigate('/?closed'));
  await act(() => router.navigate('/?case=B'));
  expect(await screen.findByLabelText('标题')).toHaveValue('来源 B');
  expect(screen.getByRole('button', { name: '缺陷类型' })).toHaveTextContent('功能异常');
  expect(screen.getByLabelText('缺陷问题描述')).toHaveValue(
    originalDescription.replace('1. 打开 A', '1. 打开 B'),
  );
  expect(screen.queryByRole('button', { name: '重试原提交' })).not.toBeInTheDocument();
  await act(() => router.navigate('/other'));
  fireEvent.click(await screen.findByRole('button', { name: '继续编辑' }));
  expect(router.state.location.search).toBe('?case=B');
  await act(() => router.navigate('/?case=A'));
  expect(await screen.findByLabelText('缺陷问题描述')).toHaveValue(firstDescription);
  expect(screen.getByRole('button', { name: '缺陷类型' })).toHaveTextContent('体验问题');
  fireEvent.click(await screen.findByRole('button', { name: '重试原提交' }));
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  expect(vi.mocked(createDefect).mock.calls[1]).toEqual(vi.mocked(createDefect).mock.calls[0]);
  expect(vi.mocked(createDefect).mock.calls[0]?.[2]).toMatchObject({
    sourceTestCaseId: firstSource,
    requirementId: firstSource,
    category: 'EXPERIENCE',
    descriptionMd: firstDescription,
  });
  for (const key of ['expectedMd', 'actualMd', 'reproStepsMd', 'environmentMd']) {
    expect(vi.mocked(createDefect).mock.calls[0]?.[2]).not.toHaveProperty(key);
  }
});

it('disables creation for read-only projects', () => {
  access.canWrite = false;
  harness();
  expect(screen.getByRole('button', { name: '新建缺陷' })).toBeDisabled();
});
it('blocks a controlled read-only form even when submitted directly', async () => {
  access.canWrite = false;
  harness({ open: true, initialTitle: created.title, sourceTestCaseId: id });
  const button = await screen.findByRole('button', { name: '提交缺陷' });
  expect(button).toBeDisabled();
  await act(async () => {
    fireEvent.submit(button.closest('form')!);
    await Promise.resolve();
  });
  expect(createDefect).not.toHaveBeenCalled();
});
