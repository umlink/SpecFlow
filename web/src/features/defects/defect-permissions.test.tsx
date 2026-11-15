import type { PropsWithChildren } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { DefectDetailPage } from './defect-detail-page';
import { canEditDefect } from './permissions';
import type { DefectDetail } from './schemas';
import * as api from './api';

vi.mock('./api');
const access = vi.hoisted(() => ({
  canWrite: true,
  canManage: false,
  userId: 'viewer',
  leaderId: 'leader',
}));
vi.mock('@/features/projects/use-project-access', () => ({ useProjectAccess: () => access }));
vi.mock('@/features/work-items/comments-card', () => ({ DocumentCommentsCard: () => null }));
vi.mock('@/features/work-items/attachment-media', () => ({
  WorkItemAttachmentMedia: ({ children }: PropsWithChildren) => children,
}));
vi.mock('@/components/business/markdown-preview', () => ({ MarkdownPreview: () => null }));
vi.mock('@/components/business/markdown-editor', () => ({ MarkdownEditor: () => null }));
vi.mock('@/components/common/option-dropdown', () => ({
  Select: ({
    children,
    value,
    disabled,
    onValueChange,
  }: PropsWithChildren<{
    value: string;
    disabled?: boolean;
    onValueChange: (value: string) => void;
  }>) => (
    <select value={value} disabled={disabled} onChange={(e) => onValueChange(e.target.value)}>
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: PropsWithChildren) => children,
  SelectItem: ({ children, value }: PropsWithChildren<{ value: string }>) => (
    <option value={value}>{children}</option>
  ),
}));

const person = (id: string) => ({ id, displayName: id });
const defect: DefectDetail = {
  id: 'defect',
  code: 'DEMO-D-1',
  projectId: 'project',
  title: '权限核对缺陷',
  status: 'reported',
  resolution: null,
  severity: 'medium',
  scene: 'offline',
  priority: 'P2',
  reporter: person('reporter'),
  assignee: person('assignee'),
  createdBy: person('reporter'),
  requirement: null,
  iteration: null,
  requirementSnapshot: null,
  iterationSnapshot: null,
  source: null,
  relatedTaskId: null,
  version: 1,
  createdAt: '2026-11-15T00:00:00Z',
  updatedAt: '2026-11-15T00:00:00Z',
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
beforeEach(() => {
  Object.assign(access, { canWrite: true, canManage: false, userId: 'viewer', leaderId: 'leader' });
  vi.mocked(api.getDefect).mockReset().mockResolvedValue(defect);
  vi.mocked(api.listDefectHistory)
    .mockReset()
    .mockResolvedValue({
      items: [],
      total: 0,
      pageInfo: { hasMore: false, nextCursor: null },
    });
  vi.mocked(api.transitionDefect)
    .mockReset()
    .mockResolvedValue({ ...defect, status: 'in_progress' });
});

it.each([
  ['unrelated member', 'viewer', false, true, false],
  ['reporter', 'reporter', false, true, true],
  ['assignee', 'assignee', false, true, true],
  ['organization manager', 'viewer', true, true, true],
  ['leaderId match under the existing defect rule', 'leader', false, true, true],
  ['archived project reporter', 'reporter', false, false, false],
  ['archived project manager', 'viewer', true, false, false],
] as const)(
  '%s: row editing and status submission agree',
  async (_, userId, canManage, canWrite, allowed) => {
    Object.assign(access, { userId, canManage, canWrite });
    // The same predicate guards each inline-edit cell in the defect list.
    expect(canEditDefect(defect, access)).toBe(allowed);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/organizations/tenant/projects/project/defects/defect']}>
          <Routes>
            <Route
              path="/organizations/:tenantId/projects/:projectId/defects/:defectId"
              element={<DefectDetailPage />}
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByRole('heading', { name: defect.title });
    const select = screen.getByRole('combobox');
    expect(select).toHaveProperty('disabled', !allowed);
    fireEvent.change(select, { target: { value: 'in_progress' } });
    const save = screen.getByRole('button', { name: '保存状态' });
    expect(save).toHaveProperty('disabled', !allowed);
    fireEvent.click(save);
    if (allowed) await waitFor(() => expect(api.transitionDefect).toHaveBeenCalledTimes(1));
    else expect(api.transitionDefect).not.toHaveBeenCalled();
  },
);
