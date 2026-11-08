import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RequirementSearchSelect } from './requirement-search-select';
import * as api from './api';

vi.mock('./api');

const tenantId = '00000000-0000-4000-8000-000000000001';
const projectId = '00000000-0000-4000-8000-000000000010';
const activeId = '00000000-0000-4000-8000-000000000020';
const cancelledId = '00000000-0000-4000-8000-000000000021';

beforeEach(() => {
  vi.mocked(api.listRequirements)
    .mockReset()
    .mockResolvedValue({
      items: [
        { id: activeId, code: 'FLOW-R-1', title: '登录需求', status: 'in_progress' },
        { id: cancelledId, code: 'FLOW-R-2', title: '已取消需求', status: 'cancelled' },
      ],
      total: 2,
      pageInfo: { nextCursor: null, hasMore: false },
    } as never);
});

function mount(mode: 'filter' | 'assign') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <RequirementSearchSelect
        tenantId={tenantId}
        projectId={projectId}
        value=""
        mode={mode}
        onChange={() => {}}
      />
    </QueryClientProvider>,
  );
}

describe('requirement search select modes', () => {
  it('offers all/unlinked in filter mode and keeps cancelled requirements selectable', async () => {
    mount('filter');
    fireEvent.click(screen.getByLabelText('按需求筛选', { exact: true }));
    expect(await screen.findByRole('option', { name: '全部需求' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: '未关联需求' })).toBeInTheDocument();
    expect(
      await screen.findByRole('option', { name: 'FLOW-R-2 · 已取消需求' }),
    ).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('keeps the create-dialog default with cancelled requirements disabled', async () => {
    mount('assign');
    fireEvent.click(screen.getByLabelText('关联需求', { exact: true }));
    expect(await screen.findByRole('option', { name: '不关联需求' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: '未关联需求' })).not.toBeInTheDocument();
    expect(await screen.findByRole('option', { name: 'FLOW-R-2 · 已取消需求' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });
});
