import { withDetailReturn } from '@/lib/detail-navigation';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import * as api from './api';
import { SearchCommand } from './search-command';
import { SearchPage } from './search-page';
import type { SearchResult } from './schemas';

vi.mock('./api');

const tenantId = '01900000-0000-7000-8000-000000000002';
const projectId = '01900000-0000-7000-8000-000000000003';
const taskId = '01900000-0000-7000-8000-000000000011';

function result(overrides: Partial<SearchResult> = {}): SearchResult {
  return {
    items: [
      {
        id: '01900000-0000-7000-8000-000000000081',
        code: 'DEMO-T-3',
        type: 'task',
        project: { id: projectId, name: '研发协作演示' },
        title: '实现任务看板四列视图',
        status: 'in_progress',
        excerpt: '看板按状态分列',
        updatedAt: '2026-10-29T10:00:00.000Z',
        documentType: 'task',
        documentId: taskId,
      },
    ],
    total: 1,
    pageInfo: { hasMore: false, nextCursor: null },
    mode: 'fulltext',
    ngramTokenSize: 2,
    ...overrides,
  };
}
beforeEach(() => {
  vi.mocked(api.searchWorkspace).mockReset().mockResolvedValue(result());
});
function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{location.pathname + location.search}</p>;
}
function TaskLocationProbe() {
  const location = useLocation();
  return new URLSearchParams(location.search).has('taskId') ? <LocationProbe /> : null;
}
function harness(entry: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route
            path="/organizations/:tenantId/search"
            element={
              <>
                <SearchPage />
                <TaskLocationProbe />
              </>
            }
          />
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
describe('search page', () => {
  it('lists hits with code, project and status', async () => {
    harness(`/organizations/${tenantId}/search?q=看板`);
    expect(await screen.findByText('实现任务看板四列视图')).toBeInTheDocument();
    expect(screen.getByText('DEMO-T-3')).toBeInTheDocument();
    expect(screen.getByText(/任务 · 研发协作演示/)).toBeInTheDocument();
    expect(screen.getAllByText(/共 1 条/).length).toBeGreaterThan(0);
  });
  it('opens the task detail from a hit', async () => {
    harness(`/organizations/${tenantId}/search?q=看板`);
    const link = await screen.findByRole('link', { name: /实现任务看板四列视图/ });
    expect(link).toHaveAttribute(
      'href',
      withDetailReturn(
        `/organizations/${tenantId}/projects/${projectId}/tasks/${taskId}`,
        `/organizations/${tenantId}/search?q=看板`,
      ),
    );
    fireEvent.click(link);
    expect(await screen.findByTestId('location')).toHaveTextContent(`taskId=${taskId}`);
  });
  it('passes the type filter from the URL to the request', async () => {
    harness(`/organizations/${tenantId}/search?q=看板&type=task`);
    await screen.findByText('实现任务看板四列视图');
    expect(api.searchWorkspace).toHaveBeenCalledWith(
      tenantId,
      { q: '看板', type: 'task', cursor: undefined, limit: 20 },
      expect.any(AbortSignal),
    );
  });
  it('keeps the keyword draft when choosing a type before submitting', async () => {
    harness(`/organizations/${tenantId}/search`);
    const keyword = screen.getByRole('textbox', { name: '搜索关键词' });
    fireEvent.change(keyword, { target: { value: '看板' } });
    fireEvent.click(screen.getByRole('button', { name: '按内容类型筛选' }));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: '任务' }));

    expect(keyword).toHaveValue('看板');
    expect(api.searchWorkspace).not.toHaveBeenCalled();

    fireEvent.click(await screen.findByRole('button', { name: '搜索' }));
    await screen.findByText('实现任务看板四列视图');
    expect(api.searchWorkspace).toHaveBeenCalledWith(
      tenantId,
      { q: '看板', type: 'task', cursor: undefined, limit: 20 },
      expect.any(AbortSignal),
    );
  });
  it('asks for a keyword before searching', async () => {
    harness(`/organizations/${tenantId}/search`);
    expect(await screen.findByText('输入关键词开始搜索。')).toBeInTheDocument();
    expect(api.searchWorkspace).not.toHaveBeenCalled();
  });
  it('explains an empty result set', async () => {
    vi.mocked(api.searchWorkspace).mockResolvedValue(result({ items: [], total: 0, mode: 'like' }));
    harness(`/organizations/${tenantId}/search?q=不存在`);
    expect(await screen.findByText(/没有匹配「不存在」的内容/)).toBeInTheDocument();
  });
});

it('rejects an overlong URL query before sending a search request', async () => {
  harness(`/organizations/${tenantId}/search?q=${'a'.repeat(101)}`);
  expect(await screen.findByText('搜索关键词过长')).toBeInTheDocument();
  expect(api.searchWorkspace).not.toHaveBeenCalled();
});

it('uses the current text when Enter precedes the next preview', async () => {
  vi.mocked(api.previewWorkspaceSearch).mockResolvedValue({ items: result().items });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <SearchCommand tenantId={tenantId} open onOpenChange={() => {}} />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const input = screen.getByRole('textbox', { name: '搜索关键词' });
  fireEvent.change(input, { target: { value: '看板' } });
  await screen.findByText('实现任务看板四列视图');
  fireEvent.change(input, { target: { value: '发布' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(screen.getByTestId('location')).toHaveTextContent('?q=' + encodeURIComponent('发布'));
});
