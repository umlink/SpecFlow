import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import * as api from './api';
import { RiskListPage } from './risk-list-page';
import type { RiskList } from './schemas';

vi.mock('./api');

const tenantId = '01900000-0000-7000-8000-000000000002';
const projectId = '01900000-0000-7000-8000-000000000003';
const taskId = '01900000-0000-7000-8000-000000000011';
const requirementId = '01900000-0000-7000-8000-000000000012';
const ownerId = '01900000-0000-7000-8000-000000000001';

function riskList(overrides: Partial<RiskList> = {}): RiskList {
  return {
    projectId,
    dataAsOf: '2026-10-29T10:30:00.000Z',
    timezone: 'Asia/Shanghai',
    thresholds: {
      overloadTaskCount: 5,
      overloadHours: '40.00',
      dueSoonDays: 7,
      completionThreshold: '0.8000',
      overtimeMultiplier: '1.20',
    },
    items: [
      {
        type: 'overdue',
        subject: { id: taskId, title: '接入阻塞原因必填校验', type: 'task' },
        assignee: { id: ownerId, displayName: '演示负责人' },
        dueDate: '2026-10-27',
        blockedReason: null,
        taskCount: null,
        unestimatedTaskCount: null,
        estimateHours: '3.00',
        actualHours: null,
        deviationHours: null,
      },
      {
        type: 'blocked',
        subject: { id: taskId, title: '接入阻塞原因必填校验', type: 'task' },
        assignee: { id: ownerId, displayName: '演示负责人' },
        dueDate: '2026-10-27',
        blockedReason: '等待产品确认阻塞原因的最大长度',
        taskCount: null,
        unestimatedTaskCount: null,
        estimateHours: '3.00',
        actualHours: null,
        deviationHours: null,
      },
      {
        type: 'overload',
        subject: { id: ownerId, title: '演示负责人', type: 'user' },
        assignee: { id: ownerId, displayName: '演示负责人' },
        dueDate: null,
        blockedReason: null,
        taskCount: 12,
        unestimatedTaskCount: 2,
        estimateHours: '58.00',
        actualHours: null,
        deviationHours: null,
      },
      {
        type: 'requirement_without_tasks',
        subject: { id: requirementId, title: '需求与任务看板联动', type: 'requirement' },
        assignee: null,
        dueDate: null,
        blockedReason: null,
        taskCount: null,
        unestimatedTaskCount: null,
        estimateHours: null,
        actualHours: null,
        deviationHours: null,
      },
    ],
    total: 4,
    counts: {
      overdue: 1,
      blocked: 1,
      overload: 1,
      requirement_without_tasks: 1,
      project_due: 0,
      overtime: 0,
    },
    pageInfo: { hasMore: false, nextCursor: null },
    ...overrides,
  };
}
beforeEach(() => {
  vi.mocked(api.listProjectRisks).mockReset().mockResolvedValue(riskList());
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
            path="/organizations/:tenantId/projects/:projectId/risks"
            element={
              <>
                <RiskListPage />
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
describe('risk list page', () => {
  it('groups items by rule type and shows the shared thresholds', async () => {
    harness(`/organizations/${tenantId}/projects/${projectId}/risks`);
    expect(await screen.findByRole('heading', { name: /逾期任务 1 项/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /阻塞任务 1 项/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /成员过载 1 项/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /需求无任务 1 项/ })).toBeInTheDocument();
    expect(screen.getByText('已逾期 2 天')).toBeInTheDocument();
    expect(screen.getByText('等待产品确认阻塞原因的最大长度')).toBeInTheDocument();
    expect(screen.getByText('未完成任务 12 项 · 预估 58h · 未估 2 项')).toBeInTheDocument();
    expect(screen.getByText(/剩余 ≤ 7 天且完成率 < 80%/)).toBeInTheDocument();
    expect(screen.getByText(/实际 > 预估 × 1.2/)).toBeInTheDocument();
    expect(screen.getByText(/共 4 项 · 已加载 4 项/)).toBeInTheDocument();
  });
  it('passes the URL type filter to the request', async () => {
    harness(`/organizations/${tenantId}/projects/${projectId}/risks?type=overdue`);
    await screen.findByRole('heading', { name: /逾期任务 1 项/ });
    expect(api.listProjectRisks).toHaveBeenCalledWith(
      tenantId,
      projectId,
      { type: 'overdue' },
      undefined,
      20,
      expect.any(AbortSignal),
    );
  });
  it('opens the task detail from a risk row', async () => {
    harness(`/organizations/${tenantId}/projects/${projectId}/risks`);
    const links = await screen.findAllByRole('link', { name: '接入阻塞原因必填校验' });
    expect(links[0]).toHaveAttribute(
      'href',
      `/organizations/${tenantId}/projects/${projectId}/risks?taskId=${taskId}&taskProjectId=${projectId}`,
    );
    fireEvent.click(links[0] as HTMLElement);
    expect(await screen.findByTestId('location')).toHaveTextContent(
      `/organizations/${tenantId}/projects/${projectId}/risks?taskId=${taskId}&taskProjectId=${projectId}`,
    );
  });
  it('links requirement risks to the requirement detail', async () => {
    harness(`/organizations/${tenantId}/projects/${projectId}/risks`);
    const link = await screen.findByRole('link', { name: '需求与任务看板联动' });
    expect(link).toHaveAttribute(
      'href',
      `/organizations/${tenantId}/projects/${projectId}/requirements/${requirementId}`,
    );
  });
  it('explains an empty rule result without offering a dismissal action', async () => {
    vi.mocked(api.listProjectRisks).mockResolvedValue(
      riskList({
        items: [],
        total: 0,
        counts: {
          overdue: 0,
          blocked: 0,
          overload: 0,
          requirement_without_tasks: 0,
          project_due: 0,
          overtime: 0,
        },
      }),
    );
    harness(`/organizations/${tenantId}/projects/${projectId}/risks`);
    await screen.findByText('没有命中规则风险');
    expect(screen.getByText(/规则风险不受其影响/)).toBeInTheDocument();
  });
});

// jsdom has no layout viewport; exercise every row while browser tests cover virtualization.
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => 40 + count * 56,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        size: 56,
        start: 40 + index * 56,
        end: 40 + (index + 1) * 56,
      })),
  }),
}));
