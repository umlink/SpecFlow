import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/client';
import * as api from './api';
import type { TestCase } from './schemas';
import { TestCaseExecutionStatusField } from './test-case-inline-fields';
import { useTestCaseInlineEdit } from './use-test-case-inline-edit';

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
