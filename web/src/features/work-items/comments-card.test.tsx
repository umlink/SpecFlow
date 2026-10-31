import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { DocumentCommentsCard } from './comments-card';
import * as api from './api';
import { project, projectA, tenantA } from '@/features/projects/project-fixtures.test-support';

const viewer = vi.hoisted(() => ({ role: 'member', id: '00000000-0000-4000-8000-000000000090' }));
vi.mock('./api');
vi.mock('@/lib/auth/session', () => ({
  useSession: () => ({
    user: { id: viewer.id },
    tenants: [{ id: tenantA, role: viewer.role, status: 'active', membershipStatus: 'active' }],
  }),
}));
vi.mock('@/features/projects', () => ({
  projectQuery: () => ({
    queryKey: ['project', tenantA, projectA],
    queryFn: () => Promise.resolve(project()),
  }),
}));
const comment = {
  id: '00000000-0000-4000-8000-000000000081',
  projectId: projectA,
  documentType: 'task' as const,
  documentId: '00000000-0000-4000-8000-000000000080',
  author: { id: '00000000-0000-4000-8000-000000000091', displayName: '其他成员' },
  bodyMd: '待检查评论',
  mentions: [],
  attachments: { mountIds: ['00000000-0000-4000-8000-000000000082'] },
  version: 0,
  createdAt: '2026-10-31T00:00:00Z',
  updatedAt: '2026-10-31T00:00:00Z',
};
beforeEach(() => {
  viewer.role = 'member';
  vi.resetAllMocks();
  vi.mocked(api.listComments).mockResolvedValue({
    items: [comment],
    total: 1,
    pageInfo: { hasMore: false, nextCursor: null },
  });
  vi.mocked(api.deleteComment).mockResolvedValue(undefined);
});
function mount() {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}
    >
      <DocumentCommentsCard
        tenantId={tenantA}
        projectId={projectA}
        documentType="task"
        documentId={comment.documentId}
      />
    </QueryClientProvider>,
  );
}
it('does not grant another author a delete button merely because their comment has an attachment', async () => {
  mount();
  await screen.findByText('待检查评论');
  expect(screen.queryByRole('button', { name: '删除 其他成员 的评论' })).not.toBeInTheDocument();
});
it('allows a project administrator to delete an attachment-free comment only after confirmation', async () => {
  viewer.role = 'admin';
  vi.mocked(api.listComments).mockResolvedValue({
    items: [{ ...comment, attachments: { mountIds: [] } }],
    total: 1,
    pageInfo: { hasMore: false, nextCursor: null },
  });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: '删除 其他成员 的评论' }));
  expect(api.deleteComment).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '确认删除评论' }));
  await waitFor(() => expect(api.deleteComment).toHaveBeenCalledTimes(1));
});
it('shows a retryable load error instead of an empty comment list', async () => {
  vi.mocked(api.listComments).mockRejectedValue(
    new ApiError(400, serverErrorCodes.FIELD_VALIDATION, 'invalid'),
  );
  mount();
  await screen.findByText('评论加载失败');
  expect(screen.queryByText('还没有评论。')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '重新加载评论' })).toBeEnabled();
});
