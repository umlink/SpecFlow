import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { MyTimePage } from './my-time-page';
import { ProjectTimePage } from './project-time-page';
import * as api from './api';
const tid = '00000000-0000-4000-8000-000000000001',
  pid = '00000000-0000-4000-8000-000000000002',
  uid = '00000000-0000-4000-8000-000000000003',
  task = '00000000-0000-4000-8000-000000000004';
vi.mock('./api');
vi.mock('@/features/tasks', () => ({
  listTasks: () =>
    Promise.resolve({ items: [], total: 0, pageInfo: { nextCursor: null, hasMore: false } }),
}));
vi.mock('@/lib/auth/session', () => ({
  useSession: () => ({ user: { id: '00000000-0000-4000-8000-000000000003' } }),
}));
vi.mock('@/features/projects', () => ({
  projectsQuery: () => ({
    queryKey: ['projects'],
    queryFn: () => Promise.resolve({ items: [], total: 0, offset: 0, limit: 20 }),
  }),
  projectCandidatesQuery: () => ({
    queryKey: ['members'],
    queryFn: () => Promise.resolve({ items: [] }),
    enabled: false,
  }),
}));
const policy = {
  today: '2026-10-29',
  timezone: 'Asia/Shanghai',
  stepHours: '0.50',
  dailyMaxHours: '24.00',
  editWindowDays: 7,
  canManage: false,
  projectArchived: false,
};
beforeEach(() => {
  vi.mocked(api.getTimePolicy).mockResolvedValue(policy);
  vi.mocked(api.getMyTime).mockImplementation((_tenant, query) =>
    Promise.resolve({
      dateRange: { startDate: query.startDate, endDate: query.endDate },
      timezone: 'Asia/Shanghai',
      rows:
        query.startDate === '2026-10-26'
          ? [
              {
                projectId: pid,
                projectName: '协作平台',
                projectArchived: false,
                taskId: task,
                taskTitle: '实现工时',
                taskCode: 'FLOW-T-1',
                hoursByDate: { '2026-10-29': '2.50' },
                totalHours: '2.50',
              },
            ]
          : [],
      totalRows: 21,
      offset: query.offset,
      limit: 20,
      dailyTotals: { '2026-10-29': '2.50' },
      totalHours: '2.50',
    }),
  );
  vi.mocked(api.getMyTimeSummary).mockImplementation((_tenant, query) =>
    Promise.resolve({
      dateRange: { startDate: query.startDate, endDate: query.endDate },
      timezone: 'Asia/Shanghai',
      dailyTotals: { '2026-10-29': '2.50' },
      totalHours: '2.50',
    }),
  );
  vi.mocked(api.getMyTimeRows).mockImplementation((_tenant, query) =>
    Promise.resolve({
      dateRange: { startDate: query.startDate, endDate: query.endDate },
      rows:
        query.startDate === '2026-10-26'
          ? [
              {
                projectId: pid,
                projectName: '协作平台',
                projectArchived: false,
                taskId: task,
                taskTitle: '实现工时',
                taskCode: 'FLOW-T-1',
                hoursByDate: { '2026-10-29': '2.50' },
                totalHours: '2.50',
              },
            ]
          : [],
      totalRows: 21,
      offset: query.offset,
      limit: query.limit,
    }),
  );
  vi.mocked(api.listTimeEntries).mockResolvedValue({
    items: [
      {
        id: uid,
        projectId: pid,
        taskId: task,
        user: { id: uid, displayName: '林沐' },
        workDate: '2026-10-29',
        hours: '0.50',
        note: '独立记录',
        version: 0,
      },
    ],
    total: 1,
    pageInfo: { nextCursor: null, hasMore: false },
  });
  vi.mocked(api.getTimeSummary)
    .mockReset()
    .mockRejectedValue(new Error('summary fixture unavailable'));
});
function show(path: string, page: 'week' | 'project') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            path={
              page === 'week'
                ? '/organizations/:tenantId/my-time'
                : '/organizations/:tenantId/projects/:projectId/time'
            }
            element={page === 'week' ? <MyTimePage /> : <ProjectTimePage />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
describe('time pages scope and weekly cells', () => {
  it('opens individual records from a weekly aggregate and pages bounded groups', async () => {
    const user = show(`/organizations/${tid}/my-time`, 'week');
    await screen.findByText('协作平台');
    const cell = screen.getByRole('button', { name: /实现工时 2026-10-29/ });
    await user.click(cell);
    await screen.findByText('独立记录');
    expect(api.listTimeEntries).toHaveBeenCalledWith(
      tid,
      pid,
      expect.objectContaining({
        taskId: task,
        userId: uid,
        startDate: '2026-10-29',
        endDate: '2026-10-29',
      }),
      expect.any(AbortSignal),
    );
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /^周表$/ }));
    expect(screen.getByRole('button', { name: /实现工时 2026-10-30/ })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /^下一页$/ }));
    await waitFor(() =>
      expect(api.getMyTimeRows).toHaveBeenCalledWith(
        tid,
        expect.objectContaining({ offset: 20, limit: 20 }),
        expect.any(AbortSignal),
      ),
    );
  });
  it('opens the complete selected week from a work item without changing the personal scope', async () => {
    const user = show(`/organizations/${tid}/my-time`, 'week');
    await user.click(await screen.findByRole('button', { name: '查看实现工时本周明细' }));
    await screen.findByText('独立记录');
    expect(api.listTimeEntries).toHaveBeenCalledWith(
      tid,
      pid,
      expect.objectContaining({
        taskId: task,
        userId: uid,
        startDate: '2026-10-26',
        endDate: '2026-11-01',
      }),
      expect.any(AbortSignal),
    );
  });
  it('ignores forged member filters for ordinary members and reads only their notes', async () => {
    show(
      `/organizations/${tid}/projects/${pid}/time?user=00000000-0000-4000-8000-000000000099`,
      'project',
    );
    await screen.findByText('独立记录');
    expect(api.getTimeSummary).toHaveBeenCalledWith(
      tid,
      pid,
      expect.objectContaining({ userId: undefined, groupBy: 'none' }),
      expect.any(AbortSignal),
    );
    expect(api.listTimeEntries).toHaveBeenCalledWith(
      tid,
      pid,
      expect.objectContaining({ userId: uid }),
      expect.any(AbortSignal),
    );
  });
  it('keeps task-filtered interval and cumulative facts distinct and archived entries read-only', async () => {
    vi.mocked(api.getTimePolicy).mockResolvedValue({ ...policy, projectArchived: true });
    const bucket = {
      taskCount: 1,
      estimateHours: '10.00',
      actualHours: '14.00',
      deviationHours: '4.00',
      deviationApplicable: true,
    };
    vi.mocked(api.getTimeSummary).mockResolvedValue({
      dateRange: { startDate: '2026-10-23', endDate: '2026-10-29' },
      timezone: 'Asia/Shanghai',
      statsAsOf: '2026-10-29T08:00:00Z',
      interval: {
        totalHours: '8.00',
        taskHours: '6.00',
        nonTaskHours: '2.00',
        cancelledTaskHours: '1.50',
        byTask: [],
        groupCount: 1,
      },
      cumulative: {
        label: '整个任务累计',
        selectionBasis: 'explicit_task',
        active: bucket,
        cancelled: { ...bucket, deviationApplicable: false },
        unestimated: { ...bucket, deviationApplicable: false },
      },
      reference: {
        memberCount: 1,
        workdayCount: 5,
        standardDailyHours: '8.00',
        capacityHours: '40.00',
        ratio: '0.2000',
        basis: 'uniform_work_schedule',
      },
      offset: 0,
      limit: 20,
    });
    const user = show(`/organizations/${tid}/projects/${pid}/time?task=${task}`, 'project');
    await screen.findByText('项目工时');
    await user.click(screen.getByRole('tab', { name: '投入分析' }));
    await screen.findByText('整个任务累计');
    expect(screen.getByText('已取消任务投入')).toBeInTheDocument();
    expect(screen.getByText('4h')).toBeInTheDocument();
    expect(api.getTimeSummary).toHaveBeenCalledWith(
      tid,
      pid,
      expect.objectContaining({ taskId: task }),
      expect.any(AbortSignal),
    );
    await user.click(screen.getByRole('tab', { name: '工时明细' }));
    await screen.findByText('独立记录');
    expect(screen.getByRole('button', { name: '记录工时' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '编辑' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '删除' })).toBeDisabled();
  });
  it('applies preset ranges and loads member distribution for managers', async () => {
    vi.mocked(api.getTimePolicy).mockResolvedValue({ ...policy, canManage: true });
    const bucket = {
      taskCount: 1,
      estimateHours: '10.00',
      actualHours: '14.00',
      deviationHours: '4.00',
      deviationApplicable: true,
    };
    vi.mocked(api.getTimeSummary).mockResolvedValue({
      dateRange: { startDate: '2026-10-26', endDate: '2026-10-29' },
      timezone: 'Asia/Shanghai',
      statsAsOf: '2026-10-29T08:00:00Z',
      interval: {
        totalHours: '8.00',
        taskHours: '6.00',
        nonTaskHours: '2.00',
        cancelledTaskHours: '0.00',
        byTask: [],
        groupCount: 1,
      },
      cumulative: {
        label: '整个任务累计',
        selectionBasis: 'project_tasks',
        active: bucket,
        cancelled: { ...bucket, deviationApplicable: false },
        unestimated: { ...bucket, deviationApplicable: false },
      },
      reference: {
        memberCount: 1,
        workdayCount: 5,
        standardDailyHours: '8.00',
        capacityHours: '40.00',
        ratio: '0.2000',
        basis: 'uniform_work_schedule',
      },
      members: [{ userId: uid, hours: '8.00' }],
      offset: 0,
      limit: 100,
    });
    const user = show(`/organizations/${tid}/projects/${pid}/time`, 'project');
    await screen.findByText('项目工时');
    await user.click(screen.getByRole('button', { name: '上周' }));
    await waitFor(() =>
      expect(api.getTimeSummary).toHaveBeenCalledWith(
        tid,
        pid,
        expect.objectContaining({ startDate: '2026-10-19', endDate: '2026-10-25' }),
        expect.any(AbortSignal),
      ),
    );
    await user.click(screen.getByRole('tab', { name: '投入分析' }));
    await waitFor(() =>
      expect(api.getTimeSummary).toHaveBeenCalledWith(
        tid,
        pid,
        expect.objectContaining({ groupBy: 'user' }),
        expect.any(AbortSignal),
      ),
    );
    expect(await screen.findByText('成员投入')).toBeInTheDocument();
  });
});

vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => 40 + count * 64,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        size: 64,
        start: 40 + index * 64,
        end: 40 + (index + 1) * 64,
      })),
  }),
}));
