import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/client';
import { importTestCases } from './test-case-import-api';
import { TestCaseImportDialog } from './test-case-import-dialog';

vi.mock('./test-case-import-api', () => ({
  importTestCases: vi.fn(),
  downloadTestCaseImportTemplate: vi.fn(),
}));

it('recovers an uncertain import with the original file, scope and key', async () => {
  const original = new File(['cases'], 'original.xlsx');
  const api = vi.mocked(importTestCases);
  api.mockRejectedValueOnce(new ApiError(502, 1006, 'gateway')).mockResolvedValueOnce({
    importedCount: 2,
    duplicateCount: 1,
    skippedCount: 1,
    invalidCount: 0,
    errors: [],
  });
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <TestCaseImportDialog
        tenantId="t"
        projectId="p"
        canImport
        requirementId="r"
        open
        onOpenChange={vi.fn()}
      />
    </QueryClientProvider>,
  );
  const picker = screen.getByRole('button', { name: '选择导入文件' });
  fireEvent.drop(picker, { dataTransfer: { files: [original] } });
  fireEvent.click(screen.getByRole('button', { name: '开始导入' }));
  await screen.findByRole('alertdialog', { name: '导入结果待核实' });
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(picker).toHaveAttribute('aria-disabled', 'true');
  fireEvent.drop(picker, { dataTransfer: { files: [new File(['other'], 'replacement.xlsx')] } });
  expect(api).toHaveBeenCalledTimes(1);
  expect(api).toHaveBeenCalledWith('t', 'p', 'r', 'xlsx', original, expect.any(String));
  fireEvent.click(screen.getByRole('button', { name: '核对原导入结果' }));
  await screen.findByLabelText('导入报告');
  expect(api.mock.calls[1]).toEqual(api.mock.calls[0]);
  expect(screen.getByLabelText('导入报告')).toHaveTextContent('新增 2 条，重复跳过 1 条');
  expect(picker).toHaveAttribute('aria-disabled', 'false');
  expect(screen.getByRole('button', { name: '已导入' })).toBeDisabled();
  fireEvent.drop(picker, { dataTransfer: { files: [new File(['new'], 'new.xlsx')] } });
  expect(screen.getByRole('button', { name: '开始导入' })).toBeEnabled();
  expect(api).toHaveBeenCalledTimes(2);
});

it('blocks importing if the project becomes read-only after file selection', () => {
  const client = new QueryClient();
  const view = (canImport: boolean) => (
    <QueryClientProvider client={client}>
      <TestCaseImportDialog
        tenantId="t"
        projectId="p"
        requirementId="r"
        canImport={canImport}
        open
        onOpenChange={vi.fn()}
      />
    </QueryClientProvider>
  );
  const { rerender } = render(view(true));
  fireEvent.drop(screen.getByRole('button', { name: '选择导入文件' }), {
    dataTransfer: { files: [new File(['data'], 'file.xlsx')] },
  });
  const button = screen.getByRole('button', { name: '开始导入' });
  expect(button).toBeEnabled();
  rerender(view(false));
  expect(button).toBeDisabled();
});
