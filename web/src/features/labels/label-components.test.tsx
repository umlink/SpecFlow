import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@/lib/api/client';
import * as api from './api';
import { ItemLabels, ProjectLabelsPanel } from './label-components';
vi.mock('./api');
const label = { id: 'label', name: '前端', color: 'blue' as const, version: 3 };
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.listLabels).mockResolvedValue({ items: [label], total: 1, canManage: true });
});
function harness(child: React.ReactNode) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}
    >
      {child}
    </QueryClientProvider>,
  );
}
it('keeps selected labels and the dialog open when an item version conflicts', async () => {
  const save = vi
    .fn<(_: string[]) => Promise<void>>()
    .mockRejectedValue(new ApiError(409, 1007, '版本冲突'));
  harness(
    <ItemLabels tenantId="tenant" projectId="project" labels={[]} disabled={false} onSave={save} />,
  );
  await waitFor(() => expect(screen.getByRole('button', { name: '设置标签' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '设置标签' }));
  fireEvent.click(await screen.findByRole('checkbox', { name: '前端' }));
  fireEvent.click(screen.getByRole('button', { name: '保存标签' }));
  await screen.findByText('版本冲突');
  expect(save).toHaveBeenCalledWith(['label']);
  expect(screen.getByRole('checkbox', { name: '前端' })).toBeChecked();
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});
it('sends the catalog version and retains the edited name after conflicts', async () => {
  vi.mocked(api.updateLabel).mockRejectedValue(new ApiError(409, 1007, '版本冲突'));
  harness(<ProjectLabelsPanel tenantId="tenant" projectId="project" />);
  fireEvent.change(await screen.findByLabelText('标签名称 前端'), { target: { value: '客户端' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await screen.findByText(/输入已保留/);
  expect(api.updateLabel).toHaveBeenCalledWith('tenant', 'project', 'label', {
    name: '客户端',
    color: 'blue',
    version: 3,
  });
  expect(screen.getByLabelText('标签名称 前端')).toHaveValue('客户端');
});
it('shows a read-only catalog to ordinary members', async () => {
  vi.mocked(api.listLabels).mockResolvedValue({ items: [label], total: 1, canManage: false });
  harness(<ProjectLabelsPanel tenantId="tenant" projectId="project" />);
  await screen.findByText(/标签管理只对/);
  expect(screen.queryByRole('button', { name: '添加标签' })).not.toBeInTheDocument();
});
