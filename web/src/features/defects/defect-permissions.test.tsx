import type { PropsWithChildren } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DefectDetailContent } from './defect-detail-content';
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

const reporter = { id: crypto.randomUUID(), displayName: 'reporter' };
const assignee = { id: crypto.randomUUID(), displayName: 'assignee' };
const defect: DefectDetail = {
  id: crypto.randomUUID(),
  code: 'DEMO-D-1',
  projectId: crypto.randomUUID(),
  title: '权限核对缺陷',
  status: 'reported',
  resolution: null,
  severity: 'medium',
  scene: 'offline',
  category: null,
  priority: 'P2',
  reporter,
  assignee,
  createdBy: reporter,
  requirement: null,

  requirementSnapshot: null,

  source: null,

  version: 1,
  createdAt: '2026-11-15T00:00:00Z',
  updatedAt: '2026-11-15T00:00:00Z',
  descriptionMd: null,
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
  ['reporter', reporter.id, false, true, true],
  ['assignee', assignee.id, false, true, true],
  ['organization manager', 'viewer', true, true, true],
  ['leaderId match under the existing defect rule', 'leader', false, true, true],
  ['archived project reporter', reporter.id, false, false, false],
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
        <DefectDetailContent
          tenantId="tenant"
          projectId={defect.projectId}
          defectId={defect.id}
          onDirtyChange={() => {}}
          onMetaChange={() => {}}
        />
      </QueryClientProvider>,
    );
    await screen.findByRole('combobox', { name: '负责人' });
    // 头部负责人与状态控件的可编辑性与 canEditDefect 一致。
    const assigneeInput = screen.getByRole('combobox', { name: '负责人' });
    expect(assigneeInput).toHaveProperty('disabled', !allowed);
    const statusTrigger = screen.getByRole('button', { name: '缺陷状态' });
    expect(statusTrigger).toHaveProperty('disabled', !allowed);
    expect(screen.getByRole('button', { name: '缺陷类型' })).toHaveProperty('disabled', !allowed);
    fireEvent.click(statusTrigger);
    if (allowed) {
      fireEvent.click(await screen.findByRole('menuitem', { name: '处理中' }));
      await waitFor(() => expect(api.transitionDefect).toHaveBeenCalledTimes(1));
    } else {
      expect(api.transitionDefect).not.toHaveBeenCalled();
    }
  },
);

it('sets the category with the current version and refreshes the displayed label', async () => {
  access.userId = defect.reporter.id;
  const updated = { ...defect, category: 'PERFORMANCE', version: 2 } as const;
  vi.mocked(api.updateDefect).mockImplementation(() => {
    vi.mocked(api.getDefect).mockResolvedValue(updated);
    return Promise.resolve(updated);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <DefectDetailContent
        tenantId="tenant"
        projectId={defect.projectId}
        defectId={defect.id}
        onDirtyChange={() => {}}
        onMetaChange={() => {}}
      />
    </QueryClientProvider>,
  );
  const trigger = await screen.findByRole('button', { name: '缺陷类型' });
  expect(trigger).toHaveTextContent('未分类');
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole('menuitemradio', { name: '性能不足' }));
  expect(api.updateDefect).toHaveBeenCalledWith('tenant', defect.projectId, defect.id, {
    version: defect.version,
    category: 'PERFORMANCE',
  });
  await waitFor(() => expect(trigger).toHaveTextContent('性能不足'));
});

it('focuses the defect title editor and saves changes on blur', async () => {
  access.userId = defect.reporter.id;
  const updated = { ...defect, title: '修改后的缺陷标题', version: 2 };
  vi.mocked(api.updateDefect)
    .mockReset()
    .mockImplementation(() => {
      vi.mocked(api.getDefect).mockResolvedValue(updated);
      return Promise.resolve(updated);
    });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <DefectDetailContent
        tenantId="tenant"
        projectId={defect.projectId}
        defectId={defect.id}
        onDirtyChange={() => {}}
        onMetaChange={() => {}}
      />
    </QueryClientProvider>,
  );

  fireEvent.click(await screen.findByRole('button', { name: defect.title }));
  const input = screen.getByRole('textbox', { name: '缺陷标题' });
  expect(input).toHaveFocus();
  expect(screen.queryByRole('button', { name: '保存标题' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '取消编辑标题' })).not.toBeInTheDocument();
  fireEvent.change(input, { target: { value: updated.title } });
  fireEvent.blur(input);

  await screen.findByRole('button', { name: updated.title });
  expect(api.updateDefect).toHaveBeenCalledExactlyOnceWith('tenant', defect.projectId, defect.id, {
    version: defect.version,
    title: updated.title,
  });
});
