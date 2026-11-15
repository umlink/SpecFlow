import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import * as api from './api';
import { WeeklyReportDetailPage } from './weekly-report-detail-page';
import type { ReportDetail } from './schemas';

vi.mock('./api');
vi.mock('@/lib/auth/session', () => ({
  useSession: () => ({
    status: 'authenticated',
    user: { id: '01900000-0000-7000-8000-000000000001', displayName: '演示负责人' },
    tenants: [],
    error: null,
  }),
}));
let projectStatus: 'active' | 'archived' = 'active';
let canManage = false;
let leaderId = '01900000-0000-7000-8000-000000000001';
vi.mock('@/features/projects/queries', () => ({
  projectQuery: () => ({
    queryKey: ['project'],
    queryFn: () =>
      Promise.resolve({
        id: '01900000-0000-7000-8000-000000000003',
        key: 'DEMO',
        name: '研发协作演示',
        description: null,
        startDate: null,
        endDate: null,
        status: projectStatus,
        canManage,
        leader: { id: leaderId, displayName: '项目负责人' },
        version: 1,
      }),
  }),
}));

const tenantId = '01900000-0000-7000-8000-000000000002';
const projectId = '01900000-0000-7000-8000-000000000003';
const reportId = '01900000-0000-7000-8000-000000000031';
const writeText = vi.fn();

const facts = {
  completedCount: 3,
  reopenedCount: 1,
  inProgressCount: 2,
  blockedCount: 1,
  insufficientHistoryCount: 0,
  items: [],
};
const bucket = {
  taskCount: 9,
  estimateHours: '40.00',
  actualHours: '46.50',
  deviationHours: '6.50',
  deviationApplicable: true,
};
function report(overrides: Partial<ReportDetail> = {}): ReportDetail {
  return {
    id: reportId,
    periodStart: '2026-10-23',
    periodEnd: '2026-10-29',
    generatedAt: '2026-10-29T09:30:00.000Z',
    generatedBy: { id: '01900000-0000-7000-8000-000000000001', displayName: '演示负责人' },
    providerName: 'Example AI',
    model: 'demo-model',
    timezone: 'Asia/Shanghai',
    needsHumanReview: true,
    contentMd: '## 本周概览\n\n完成了任务看板四列视图验收。',
    stats: {
      schemaVersion: 1,
      timezone: 'Asia/Shanghai',
      statsAsOf: '2026-10-29T09:30:00.000Z',
      periodStart: '2026-10-23',
      periodEnd: '2026-10-29',
      periodEndExclusiveAt: '2026-10-29T16:00:00.000Z',
      titleBasis: 'current_at_generation',
      progress: { tasks: facts, requirements: { ...facts, insufficientHistoryCount: 1 } },
      time: {
        interval: {
          totalHours: '12.50',
          taskHours: '10.00',
          nonTaskHours: '2.50',
          cancelledTaskHours: '0.00',
        },
        cumulative: {
          label: '整个任务累计',
          active: bucket,
          cancelled: { ...bucket, taskCount: 0 },
          unestimated: { ...bucket, taskCount: 1, deviationApplicable: false },
        },
      },
      risks: {
        dataAsOf: '2026-10-29T09:30:00.000Z',
        basis: 'current_at_generation',
        total: 2,
        counts: {
          overdue: 1,
          blocked: 1,
          overload: 0,
          requirement_without_tasks: 0,
          project_due: 0,
          overtime: 0,
        },
        items: [],
        thresholds: {
          overloadTaskCount: 5,
          overloadHours: '40.00',
          dueSoonDays: 7,
          completionThreshold: '0.8000',
          overtimeMultiplier: '1.20',
        },
        overloadDetails: 'omitted_member_dimension',
      },
      timeAggregationSent: true,
    },
    ...overrides,
  };
}
beforeEach(() => {
  projectStatus = 'active';
  canManage = false;
  leaderId = '01900000-0000-7000-8000-000000000001';
  vi.mocked(api.getWeeklyReport).mockReset().mockResolvedValue(report());
  vi.mocked(api.deleteWeeklyReport).mockReset().mockResolvedValue(undefined);
  writeText.mockReset().mockResolvedValue(undefined);
  Object.assign(navigator, { clipboard: { writeText } });
});
function harness() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter
        initialEntries={[`/organizations/${tenantId}/projects/${projectId}/reports/${reportId}`]}
      >
        <Routes>
          <Route
            path="/organizations/:tenantId/projects/:projectId/reports/:reportId"
            element={<WeeklyReportDetailPage />}
          />
          <Route path="*" element={<p>周报列表</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
describe('weekly report detail page', () => {
  it('renders the frozen statistics and the narrative', async () => {
    harness();
    expect(
      await screen.findByRole('heading', { name: '2026年10月23日 – 2026年10月29日' }),
    ).toBeInTheDocument();
    expect(screen.getByText('需人工核对')).toBeInTheDocument();
    expect(screen.getByText('Example AI · demo-model')).toBeInTheDocument();
    expect(screen.getByText('12.5h')).toBeInTheDocument();
    expect(screen.getByText('2.5h')).toBeInTheDocument();
    expect(screen.getByText('6.5h')).toBeInTheDocument();
    expect(screen.getByText('当前规则风险 2 项')).toBeInTheDocument();
    expect(screen.getByText('逾期任务 1')).toBeInTheDocument();
    expect(screen.getByText('完成了任务看板四列视图验收。')).toBeInTheDocument();
  });
  it('copies the markdown body', async () => {
    harness();
    const button = await screen.findByRole('button', { name: /复制 Markdown/ });
    fireEvent.click(button);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(report().contentMd));
    expect(await screen.findByRole('button', { name: /已复制 Markdown/ })).toBeInTheDocument();
  });
  it('lets the creator delete the report', async () => {
    harness();
    const remove = await screen.findByRole('button', { name: /删除/ });
    fireEvent.click(remove);
    await screen.findByText('删除这份周报？');
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
    await waitFor(() => expect(api.deleteWeeklyReport).toHaveBeenCalled());
  });
  it('explains who may delete when the viewer is neither creator nor leader', async () => {
    leaderId = '01900000-0000-7000-8000-000000000098';
    vi.mocked(api.getWeeklyReport).mockResolvedValue(
      report({
        generatedBy: { id: '01900000-0000-7000-8000-000000000099', displayName: '其他成员' },
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter
          initialEntries={[`/organizations/${tenantId}/projects/${projectId}/reports/${reportId}`]}
        >
          <Routes>
            <Route
              path="/organizations/:tenantId/projects/:projectId/reports/:reportId"
              element={<WeeklyReportDetailPage />}
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText(/其他成员/);
    expect(screen.queryByRole('button', { name: /删除/ })).not.toBeInTheDocument();
    expect(
      screen.getByText(
        '项目只读或暂无删除权限；仅生成者、项目负责人或组织管理者可在项目可写时删除。',
      ),
    ).toBeInTheDocument();
  });
});

it('allows an organization manager who is neither the generator nor the project leader to delete', async () => {
  canManage = true;
  leaderId = '01900000-0000-7000-8000-000000000098';
  vi.mocked(api.getWeeklyReport).mockResolvedValue(
    report({ generatedBy: { id: leaderId, displayName: '其他成员' } }),
  );
  harness();
  fireEvent.click(await screen.findByRole('button', { name: '删除' }));
  fireEvent.click(await screen.findByRole('button', { name: '确认删除' }));
  await waitFor(() => expect(api.deleteWeeklyReport).toHaveBeenCalledTimes(1));
});
it.each([false, true])(
  'keeps archived reports read-only even for an authorized generator or manager (%s)',
  async (manager) => {
    projectStatus = 'archived';
    canManage = manager;
    harness();
    await screen.findByRole('heading', { name: '报告正文' });
    expect(screen.queryByRole('button', { name: '删除' })).not.toBeInTheDocument();
    expect(api.deleteWeeklyReport).not.toHaveBeenCalled();
  },
);
