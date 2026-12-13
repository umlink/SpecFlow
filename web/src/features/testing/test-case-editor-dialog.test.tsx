import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/client';
import * as api from './api';
import { TestCaseEditorDialog } from './test-case-editor-dialog';
import type { TestCase } from './schemas';

const access = vi.hoisted(() => ({
  canWrite: true,
  userId: '01900000-0000-7000-8000-000000000001',
}));
vi.mock('@/features/projects/use-project-access', () => ({ useProjectAccess: () => access }));
vi.mock('@/lib/auth/session', () => ({
  useSession: () => ({ user: { id: access.userId, displayName: '成员' } }),
}));
vi.mock('./test-case-module-select', () => ({
  TestCaseModuleSelect: ({
    onChange,
  }: {
    onChange: (option: { value: string; label: string }) => void;
  }) => (
    <button type="button" onClick={() => onChange({ value: access.userId, label: '表单' })}>
      选择模块
    </button>
  ),
}));
const id = access.userId;
const user = { id, displayName: '成员' };
const saved: TestCase = {
  id,
  code: 'APP-C-1',
  projectId: id,
  requirementId: id,
  businessModule: { id, name: '表单' },
  assignee: user,
  title: '提交表单',
  priority: 'P2',
  method: 'manual',
  state: 'active',
  executionStatus: 'pending',
  smokeStatus: 'pending',
  smokeNote: null,
  version: 1,
  createdBy: user,
  updatedBy: user,
  createdAt: '2026-12-12T00:00:00Z',
  updatedAt: '2026-12-12T00:00:00Z',
  preconditionMd: null,
  basisText: null,
  steps: [{ stepId: id, action: '点击提交', expected: '提交成功' }],
  sourceRefs: [],
};

function harness() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const close = vi.fn();
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <TestCaseEditorDialog
          tenantId={id}
          projectId={id}
          requirementId={id}
          open
          onOpenChange={close}
        />
      ),
    },
  ]);
  const view = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...view, close };
}
function fillForm() {
  fireEvent.change(screen.getByLabelText('用例名称'), { target: { value: saved.title } });
  fireEvent.click(screen.getByRole('button', { name: '选择模块' }));
  fireEvent.change(screen.getByLabelText('步骤 1 操作'), { target: { value: '点击提交' } });
  fireEvent.change(screen.getByLabelText('步骤 1 预期'), { target: { value: '提交成功' } });
}
function fill() {
  fillForm();
  fireEvent.click(screen.getByRole('button', { name: '保存用例' }));
}
beforeEach(() => {
  sessionStorage.clear();
  access.canWrite = true;
  vi.restoreAllMocks();
});

it('holds the original request across a reload and a rejected replay', async () => {
  const create = vi
    .spyOn(api, 'createTestCase')
    .mockRejectedValueOnce(new ApiError(502, 1006, 'gateway'))
    .mockRejectedValueOnce(new ApiError(409, 1007, 'conflict'))
    .mockResolvedValueOnce(saved);
  const first = harness();
  fill();
  fireEvent.click(await screen.findByRole('button', { name: '知道了' }));
  expect(screen.getByLabelText('用例名称')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '收起' }));
  expect(first.close).toHaveBeenCalledWith(false);
  first.unmount();
  const second = harness();
  expect(screen.getByLabelText('用例名称')).toHaveValue(saved.title);
  expect(screen.getByLabelText('步骤 1 预期')).toBeDisabled();
  expect(create).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '重试原提交' }));
  fireEvent.click(await screen.findByRole('button', { name: '知道了' }));
  fireEvent.click(screen.getByRole('button', { name: '重试原提交' }));
  await waitFor(() => expect(second.close).toHaveBeenCalledWith(false));
  expect(create.mock.calls).toEqual([
    create.mock.calls[0],
    create.mock.calls[0],
    create.mock.calls[0],
  ]);
});
it('keeps a rejected draft editable and assigns a new key after correction', async () => {
  const create = vi
    .spyOn(api, 'createTestCase')
    .mockRejectedValueOnce(new ApiError(400, 1005, '请修改标题'))
    .mockResolvedValueOnce(saved);
  const { close } = harness();
  fill();
  await screen.findByText('请修改标题');
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  expect(screen.getByLabelText('用例名称')).toHaveValue(saved.title);
  fireEvent.change(screen.getByLabelText('用例名称'), { target: { value: '另一条用例' } });
  fireEvent.click(screen.getByRole('button', { name: '保存用例' }));
  await waitFor(() => expect(close).toHaveBeenCalledWith(false));
  expect(create.mock.calls[1]?.[4]).not.toEqual(create.mock.calls[0]?.[4]);
  expect(create.mock.calls[1]?.[3].title).toEqual('另一条用例');
});
it('does not submit an expired request or clear it on dismissal', async () => {
  const create = vi
    .spyOn(api, 'createTestCase')
    .mockRejectedValueOnce(new ApiError(408, 1006, 'timeout'));
  const first = harness();
  fill();
  fireEvent.click(await screen.findByRole('button', { name: '知道了' }));
  first.unmount();
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 8 * 86400000);
  try {
    const { close } = harness();
    fireEvent.click(screen.getByRole('button', { name: '核对过期记录' }));
    fireEvent.click(await screen.findByRole('button', { name: '返回' }));
    expect(screen.getByLabelText('用例名称')).toHaveValue(saved.title);
    fireEvent.click(screen.getByRole('button', { name: '核对过期记录' }));
    fireEvent.click(await screen.findByRole('button', { name: '已核对，清除本地记录' }));
    expect(close).toHaveBeenCalledWith(false);
    expect(create).toHaveBeenCalledTimes(1);
  } finally {
    now.mockRestore();
  }
});
it('prevents writes in a read-only project', async () => {
  const create = vi.spyOn(api, 'createTestCase');
  harness();
  fillForm();
  access.canWrite = false;
  fireEvent.click(screen.getByRole('button', { name: '全屏查看' }));
  const button = screen.getByRole('button', { name: '保存用例' });
  expect(button).toBeDisabled();
  expect(screen.getByLabelText('用例名称')).toBeDisabled();
  await act(async () => {
    fireEvent.submit(button.closest('form')!);
    await Promise.resolve();
  });
  expect(create).not.toHaveBeenCalled();
});
