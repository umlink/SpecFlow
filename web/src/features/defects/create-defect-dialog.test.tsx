import type { ComponentProps } from 'react';
import type { RichDocument } from '@/lib/rich-text';
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { ApiError } from '@/lib/api/client';
import { clientErrorCodes } from '@/lib/api/error-codes';
import { CreateDefectDialog } from './create-defect-dialog';
import { createDefect } from './api';

vi.mock('./api', () => ({ createDefect: vi.fn() }));
vi.mock('@/features/projects', () => ({
  ProjectMemberSearchSelect: () => null,
}));
vi.mock('@/features/requirements', () => ({
  requirementDetailQuery: () => ({
    queryKey: ['requirements'],
    queryFn: () => Promise.resolve(null),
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
  priority: 'P2',
  reporter: actor,
  assignee: null,
  requirement: null,
  iteration: null,
  requirementSnapshot: null,
  iterationSnapshot: null,
  source: null,
  relatedTaskId: null,
  version: 0,
  createdBy: actor,
  createdAt: '2026-11-03T00:00:00Z',
  updatedAt: '2026-11-03T00:00:00Z',
  descriptionMd: null,
  expectedMd: null,
  actualMd: null,
  reproStepsMd: null,
  environmentMd: null,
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
  const onCreated = vi.fn();
  const router = createMemoryRouter([
    {
      path: '/',
      element: <CreateDefectDialog tenantId={id} projectId={id} onCreated={onCreated} {...props} />,
    },
  ]);
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return onCreated;
}
async function submit() {
  fireEvent.click(screen.getByRole('button', { name: '新建缺陷' }));
  fireEvent.change(await screen.findByLabelText('标题'), { target: { value: created.title } });
  fireEvent.change(screen.getByLabelText('缺陷实际结果'), {
    target: { value: '提交后页面没有响应' },
  });
  fireEvent.click(screen.getByRole('button', { name: '提交缺陷' }));
}
beforeEach(() => {
  vi.mocked(createDefect).mockReset();
});

it('opens from parent state without rendering an extra trigger button', async () => {
  harness({ open: true, onOpenChange: () => {} });
  expect(await screen.findByRole('dialog', { name: '新建缺陷' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '新建缺陷' })).not.toBeInTheDocument();
});

it.each([
  new ApiError(null, clientErrorCodes.NETWORK_ERROR, '网络结果未知'),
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
  const onCreated = harness();
  await submit();
  await screen.findByText(/请重试原提交确认结果/);
  expect(screen.getByLabelText('标题')).toBeDisabled();
  expect(screen.getByLabelText('缺陷实际结果')).toBeDisabled();
  // Closing and reopening the dialog retains the unresolved request.
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  fireEvent.click(screen.getByRole('button', { name: '新建缺陷' }));
  fireEvent.click(await screen.findByRole('button', { name: '重试原提交' }));
  await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
  const [first, retry] = vi.mocked(createDefect).mock.calls;
  expect(retry?.[2]).toEqual(first?.[2]);
  expect(retry?.[3]).toBe(first?.[3]);
  expect(persisted.size).toBe(1);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

it('unlocks an explicitly rejected request and uses a new key for corrected input', async () => {
  vi.mocked(createDefect)
    .mockRejectedValueOnce(new ApiError(400, 1005, '标题不被接受'))
    .mockResolvedValue(created);
  const onCreated = harness();
  await submit();
  await screen.findByText('标题不被接受');
  expect(screen.getByLabelText('标题')).toBeEnabled();
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: '修正后的缺陷标题' } });
  fireEvent.click(screen.getByRole('button', { name: '提交缺陷' }));
  await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
  const [first, corrected] = vi.mocked(createDefect).mock.calls;
  expect(corrected?.[2].title).toBe('修正后的缺陷标题');
  expect(corrected?.[3]).not.toBe(first?.[3]);
});
