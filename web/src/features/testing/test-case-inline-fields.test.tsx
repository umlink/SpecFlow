import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { ApiError } from '@/lib/api/client';
import * as defectApi from '@/features/defects/api';
import * as api from './api';
import type { TestCase } from './schemas';
import { TestCaseDetailSheet } from './test-case-detail-sheet';
import { TestCaseExecutionStatusField } from './test-case-inline-fields';
import { useTestCaseInlineEdit } from './use-test-case-inline-edit';

vi.mock('@/features/projects/use-project-access', () => ({
  useProjectAccess: () => ({ canWrite: true }),
}));
vi.mock('@/components/business/markdown-preview', () => ({ MarkdownPreview: () => null }));
vi.mock('@/components/business/markdown-editor', () => ({ MarkdownEditor: () => null }));

const id = '01900000-0000-7000-8000-000000000001';
const owner = { id, displayName: '维护者' };
const row: TestCase = {
  id,
  code: 'FIX-C-1',
  projectId: id,
  requirementId: id,
  businessModule: null,
  assignee: owner,
  title: '提交表单',
  priority: 'P1',
  method: 'manual',
  state: 'active',
  executionStatus: 'pending',
  smokeStatus: 'pending',
  smokeNote: null,
  version: 0,
  createdBy: owner,
  updatedBy: owner,
  createdAt: '2026-11-18T00:00:00Z',
  updatedAt: '2026-11-18T00:00:00Z',
  preconditionMd: null,
  steps: [{ stepId: id, action: '点击提交', expected: '成功提示' }],
  sourceRefs: [],
  applicabilityMd: null,
};

it.each([true, false])(
  'hands off failure reporting only when execution save succeeds: %s',
  async (succeeds) => {
    let finishSave = () => {};
    const saved: TestCase = { ...row, executionStatus: 'failed', version: 1 };
    const write = vi.spyOn(api, 'setTestCaseExecutionStatus').mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          finishSave = () => {
            if (succeeds) resolve(saved);
            else reject(new ApiError(409, 1007, '状态已变化'));
          };
        }),
    );
    const report = vi.fn();
    function Harness() {
      const edit = useTestCaseInlineEdit({ tenantId: id, projectId: id, canWrite: true });
      return (
        <TestCaseExecutionStatusField
          row={row}
          edit={edit}
          tenantId={id}
          projectId={id}
          onFailed={report}
        />
      );
    }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    try {
      render(
        <QueryClientProvider client={client}>
          <Harness />
        </QueryClientProvider>,
      );
      const trigger = screen.getByRole('button', { name: '修改用例 FIX-C-1 的测试状态' });
      fireEvent.click(trigger);
      fireEvent.click(await screen.findByRole('menuitemradio', { name: '测试失败' }));
      await waitFor(() =>
        expect(write).toHaveBeenCalledWith(
          id,
          id,
          id,
          { version: 0, status: 'failed' },
          expect.any(String),
        ),
      );
      expect(report).not.toHaveBeenCalled();
      finishSave();
      await waitFor(() => expect(trigger).toBeEnabled());
      if (succeeds) expect(report).toHaveBeenCalledWith(saved);
      else expect(report).not.toHaveBeenCalled();
    } finally {
      write.mockRestore();
    }
  },
);

function renderTestCaseDetail(report = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <TestCaseDetailSheet
          tenantId={id}
          projectId={id}
          caseId={id}
          onClose={() => {}}
          onCreateDefect={report}
        />
      ),
    },
  ]);
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

function mockRelatedDefects() {
  return vi.spyOn(defectApi, 'listDefects').mockResolvedValue({
    items: [],
    total: 0,
    pageInfo: { hasMore: false, nextCursor: null },
  });
}

it('asks for a fresh smoke note on status change and saves independently of formal testing', async () => {
  let current: TestCase = { ...row, smokeStatus: 'blocked', smokeNote: '缺少测试账号' };
  const read = vi.spyOn(api, 'getTestCase').mockImplementation(() => Promise.resolve(current));
  const related = mockRelatedDefects();
  const write = vi.spyOn(api, 'setTestCaseSmokeStatus').mockImplementation(() => {
    current = { ...current, smokeStatus: 'failed', smokeNote: '支付状态没有更新', version: 1 };
    return Promise.resolve(current);
  });
  const report = vi.fn();
  try {
    renderTestCaseDetail(report);
    fireEvent.click(await screen.findByRole('button', { name: '编辑冒烟状态' }));
    expect(screen.getByRole('textbox', { name: '冒烟说明' })).toHaveValue('缺少测试账号');
    fireEvent.click(screen.getByRole('button', { name: '冒烟状态' }));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: '自测失败' }));
    const note = screen.getByRole('textbox', { name: '冒烟说明' });
    expect(note).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(screen.getByText('请填写冒烟说明。')).toBeVisible();
    expect(write).not.toHaveBeenCalled();
    fireEvent.change(note, { target: { value: ' 支付状态没有更新 ' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await screen.findByRole('button', { name: '编辑冒烟状态' });
    expect(screen.getByText('支付状态没有更新')).toBeVisible();
    expect(write).toHaveBeenCalledWith(
      id,
      id,
      id,
      {
        version: row.version,
        status: 'failed',
        note: '支付状态没有更新',
      },
      expect.any(String),
    );
    expect(report).not.toHaveBeenCalled();
  } finally {
    read.mockRestore();
    related.mockRestore();
    write.mockRestore();
  }
});

it('keeps a stale smoke draft for reference and allows a fresh edit after cancel', async () => {
  const latest: TestCase = {
    ...row,
    steps: row.steps.map((step) => ({ ...step, expected: '显示支付完成' })),
    version: 1,
  };
  const read = vi
    .spyOn(api, 'getTestCase')
    .mockResolvedValue(latest)
    .mockResolvedValueOnce({
      ...row,
      smokeStatus: 'blocked',
      smokeNote: '缺少测试账号',
    });
  const related = mockRelatedDefects();
  const write = vi
    .spyOn(api, 'setTestCaseSmokeStatus')
    .mockRejectedValueOnce(new ApiError(409, 1007, '用例版本已变化'));

  try {
    renderTestCaseDetail();
    fireEvent.click(await screen.findByRole('button', { name: '编辑冒烟状态' }));
    fireEvent.change(screen.getByRole('textbox', { name: '冒烟说明' }), {
      target: { value: '已申请账号，仍在等待权限。' },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    fireEvent.click(await screen.findByRole('button', { name: '知道了' }));
    fireEvent.click(await screen.findByRole('button', { name: '查看最新内容' }));
    fireEvent.click(await screen.findByRole('button', { name: '已核对，保留我的编辑' }));

    expect(await screen.findByText(/用例验证内容已更新/)).toBeVisible();
    expect(screen.getByRole('textbox', { name: '冒烟说明' })).toHaveValue(
      '已申请账号，仍在等待权限。',
    );
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
    expect(write).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    fireEvent.click(await screen.findByRole('button', { name: '编辑冒烟状态' }));
    expect(screen.getByRole('button', { name: '冒烟状态' })).toHaveTextContent('待冒烟');
    expect(screen.getByRole('button', { name: '保存' })).toBeEnabled();
  } finally {
    read.mockRestore();
    related.mockRestore();
    write.mockRestore();
  }
});
