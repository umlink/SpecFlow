import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { MyTimePage } from './my-time-page';
import { ProjectTimePage } from './project-time-page';
import * as api from './api';
import { ApiError } from '@/lib/api/client';
import { timeScope } from './queries';
import { shiftDate } from './calendar';
import { myTimeSummarySchema } from './schemas';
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
  vi.mocked(api.createTimeEntry).mockImplementation((_tenant, projectId, body) =>
    Promise.resolve({
      id: uid,
      projectId,
      taskId: body.taskId ?? null,
      workDate: body.workDate,
      hours: body.hours,
      note: body.note ?? null,
      user: { id: uid, displayName: '成员' },
      version: 0,
    }),
  );
  vi.mocked(api.getTimePolicy).mockResolvedValue(policy);
  vi.mocked(api.getWorkCalendar).mockImplementation((_tenant, range) => {
    const days = [];
    for (let date = range.startDate; date <= range.endDate; date = shiftDate(date, 1)) {
      const weekday = new Date(date + 'T00:00:00Z').getUTCDay() || 7;
      days.push({
        date,
        festivals: date === '2026-10-01' ? [{ id: 'national_day', name: '国庆节' }] : [],
        lunarDateText: '八月廿一',
        festivalStatus: 'calculated' as const,
        isWorkday: weekday <= 5,
        scheduleSource: 'tenant_workdays' as const,
      });
      if (date === range.endDate) break;
    }
    return Promise.resolve({
      dateRange: range,
      calendarCode: 'CN',
      timezone: policy.timezone,
      days,
    });
  });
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
function show(
  path: string,
  page: 'week' | 'project',
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  const router = createMemoryRouter(
    [
      {
        path:
          page === 'week'
            ? '/organizations/:tenantId/my-time'
            : '/organizations/:tenantId/projects/:projectId/time',
        element: page === 'week' ? <MyTimePage /> : <ProjectTimePage />,
      },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
describe('time pages scope and weekly cells', () => {
  it('rejects unsupported hour precision before a month summary reaches the calendar', () => {
    const summary = {
      dateRange: { startDate: '2026-10-01', endDate: '2026-10-31' },
      timezone: policy.timezone,
      dailyTotals: { '2026-10-29': '7.999' },
      totalHours: '8.00',
    };
    expect(myTimeSummarySchema.safeParse(summary).success).toBe(false);
  });
  it('refreshes all visible periods after a monthly access denial', async () => {
    let recovered = false;
    vi.mocked(api.getMyTimeSummary).mockImplementation((_tenant, range) => {
      if (!recovered && range.startDate === '2026-10-01')
        return Promise.reject(new ApiError(403, 1003, '月汇总访问已变更'));
      const hours = recovered ? '0.00' : '8.00';
      return Promise.resolve({
        dateRange: range,
        timezone: policy.timezone,
        dailyTotals: { [range.startDate]: hours },
        totalHours: hours,
      });
    });
    const user = show(`/organizations/${tid}/my-time?month=2026-10`, 'week');
    const feedback = await screen.findByRole('alertdialog');
    await user.click(within(feedback).getByRole('button', { name: '知道了' }));
    recovered = true;
    await user.click(screen.getByRole('button', { name: '重新加载' }));
    expect(await screen.findByText(/月总工时 0 小时/)).toBeVisible();
    expect(await screen.findByRole('button', { name: '2026-09-28 未记录工时' })).toBeVisible();
    expect(screen.queryByRole('button', { name: '2026-09-28 8 小时明细' })).toBeNull();
  });
  it('shows festival names and lunar dates while keeping hours, details and add available', async () => {
    vi.mocked(api.getMyTimeSummary).mockResolvedValue({
      dateRange: { startDate: '2026-10-01', endDate: '2026-10-31' },
      timezone: policy.timezone,
      dailyTotals: { '2026-10-01': '8.00' },
      totalHours: '8.00',
    });
    vi.mocked(api.listMyDayEntries).mockResolvedValue({ items: [], nextCursor: null });
    const user = show(`/organizations/${tid}/my-time?month=2026-10`, 'week');
    const festival = await screen.findByRole('button', { name: '2026-10-01 国庆节 八月廿一' });
    expect(festival).toHaveClass('text-destructive');
    const cell = festival.closest('td');
    if (!cell) throw new Error('Missing festival cell');
    expect(cell.querySelector('time')).toHaveClass('text-destructive');
    expect(within(cell).getByRole('button', { name: '2026-10-01 8 小时明细' })).toHaveClass(
      'text-emerald-500',
    );
    await user.click(within(cell).getByRole('button', { name: '2026-10-01 8 小时明细' }));
    expect(await screen.findByRole('table', { name: '当日工时记录' })).toBeVisible();
    await user.keyboard('{Escape}');
    await user.click(within(cell).getByRole('button', { name: '添加 2026-10-01 工时' }));
    expect(await screen.findByRole('dialog', { name: '这笔工时记在哪个项目？' })).toBeVisible();
  });
  it('retries calendar metadata without discarding hours or reloading summaries', async () => {
    vi.mocked(api.getWorkCalendar).mockRejectedValueOnce(new ApiError(400, 1001, '日历读取失败'));
    const user = show(`/organizations/${tid}/my-time?month=2026-10`, 'week');
    const feedback = await screen.findByRole('alertdialog');
    expect(within(feedback).getByText('工作日历暂不可用')).toBeVisible();
    await user.click(within(feedback).getByRole('button', { name: '知道了' }));
    expect(await screen.findByRole('button', { name: '2026-10-29 2.5 小时明细' })).toBeVisible();
    const summaryCalls = vi.mocked(api.getMyTimeSummary).mock.calls.length;
    await user.click(screen.getByRole('button', { name: '重新加载' }));
    expect(await screen.findByRole('button', { name: '2026-10-01 国庆节 八月廿一' })).toBeVisible();
    expect(api.getMyTimeSummary).toHaveBeenCalledTimes(summaryCalls);
  });
  it('prepares the project list on add intent without querying it on calendar load', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user = show(`/organizations/${tid}/my-time?month=2026-10`, 'week', client);
    const button = await screen.findByRole('button', { name: '添加 2026-10-29 工时' });
    expect(client.getQueryState(['projects'])).toBeUndefined();
    await user.hover(button);
    await waitFor(() => expect(client.getQueryState(['projects'])?.status).toBe('success'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(button);
    expect(await screen.findByRole('dialog', { name: '这笔工时记在哪个项目？' })).toBeVisible();
  });
  it('keeps failed monthly totals unknown and retries the selected month without weekly rows', async () => {
    vi.mocked(api.getMyTimeRows).mockClear();
    vi.mocked(api.getMyTimeSummary).mockRejectedValueOnce(
      new ApiError(400, 1001, '月汇总读取失败'),
    );
    const user = show(`/organizations/${tid}/my-time?month=2026-10`, 'week');
    const feedback = await screen.findByRole('alertdialog');
    expect(within(feedback).getByText('月汇总读取失败')).toBeVisible();
    expect(screen.queryByText('未记录', { exact: true })).not.toBeInTheDocument();
    await user.click(within(feedback).getByRole('button', { name: '知道了' }));
    await user.click(screen.getByRole('button', { name: '重新加载' }));
    expect(await screen.findByRole('button', { name: '2026-10-29 2.5 小时明细' })).toBeVisible();
    expect(api.getMyTimeSummary).toHaveBeenLastCalledWith(
      tid,
      { startDate: '2026-10-01', endDate: '2026-10-31' },
      expect.any(AbortSignal),
    );
    expect(api.getMyTimeRows).not.toHaveBeenCalled();
  });
  it('retains day entries on a paging error and restarts at page one after access is lost', async () => {
    const item = {
      id: uid,
      projectName: '先前可见项目',
      taskTitle: null,
      hours: '2.50',
      note: null,
    };
    vi.mocked(api.listMyDayEntries)
      .mockResolvedValueOnce({ items: [item], nextCursor: 'next' })
      .mockRejectedValueOnce(new ApiError(400, 1001, '明细分页失败'))
      .mockRejectedValueOnce(new ApiError(403, 1003, '访问已变更'))
      .mockResolvedValueOnce({ items: [], nextCursor: null });
    const user = show(`/organizations/${tid}/my-time?month=2026-10`, 'week');
    await user.click(await screen.findByRole('button', { name: '2026-10-29 2.5 小时明细' }));
    await user.click(await screen.findByRole('button', { name: '加载更多' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: '知道了' }),
    );
    expect(screen.getByText('先前可见项目')).toBeVisible();
    await user.click(screen.getByRole('button', { name: '重新加载' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: '知道了' }),
    );
    expect(screen.queryByText('先前可见项目')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '重新加载' }));
    await screen.findByText('当天暂无工时记录');
    expect(api.listMyDayEntries).toHaveBeenLastCalledWith(
      tid,
      '2026-10-29',
      undefined,
      expect.any(AbortSignal),
    );
  });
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
      `/organizations/${tid}/projects/${pid}/time?tab=detail&user=00000000-0000-4000-8000-000000000099`,
      'project',
    );
    await screen.findByText('独立记录');
    expect(screen.queryByRole('button', { name: '导出工时 Excel' })).not.toBeInTheDocument();
    expect(api.getTimeSummary).not.toHaveBeenCalled();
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
        taskHours: '4.50',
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
      offset: 0,
      limit: 20,
    });
    const user = show(`/organizations/${tid}/projects/${pid}/time?task=${task}`, 'project');
    await screen.findByRole('button', { name: '统计区间' });
    const tabs = within(screen.getByRole('tablist', { name: '工时视图' })).getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['投入分析', '工时明细']);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    await screen.findByText('任务全周期估算对照');
    expect(screen.queryByRole('region', { name: '工时概览' })).not.toBeInTheDocument();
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
    expect(screen.getByRole('button', { name: '编辑工时' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '删除工时' })).toBeDisabled();
    const table = screen.getByRole('table', { name: '工时记录' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['成员', '实际投入', '工作内容', '日期', '操作']);
    expect(table.querySelector('[data-slot="avatar-fallback"]')).toBeVisible();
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
      members: [{ userId: uid, displayName: '林沐', hours: '8.00' }],
      offset: 0,
      limit: 100,
    });
    vi.mocked(api.listTimeEntries).mockResolvedValue({
      items: [],
      total: 0,
      pageInfo: { hasMore: false, nextCursor: null },
    });
    const client = new QueryClient();
    const requirementId = '00000000-0000-4000-8000-000000000005';
    const iterationId = '00000000-0000-4000-8000-000000000006';
    const user = show(
      `/organizations/${tid}/projects/${pid}/time?tab=detail&task=${task}&requirement=${requirementId}&iteration=${iterationId}`,
      'project',
      client,
    );
    await screen.findByText('暂无工时记录');
    expect(screen.getAllByRole('button', { name: '记录工时' })).toHaveLength(1);
    const exportButton = screen.getByRole('button', { name: '导出工时 Excel' });
    expect(exportButton).toBeEnabled();
    expect(exportButton.textContent).toBe('Excel');
    await user.hover(exportButton);
    expect(await screen.findByRole('tooltip', { name: '导出工时' })).toBeVisible();
    await user.unhover(exportButton);
    expect(screen.queryByRole('heading', { name: '项目工时' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '统计区间' }));
    await user.click(await screen.findByRole('menuitemradio', { name: '本周' }));
    await waitFor(() =>
      expect(api.listTimeEntries).toHaveBeenCalledWith(
        tid,
        pid,
        expect.objectContaining({
          startDate: '2026-10-26',
          endDate: '2026-10-29',
          requirementId,
          iterationId,
        }),
        expect.any(AbortSignal),
      ),
    );
    expect(screen.getByRole('button', { name: '统计区间' })).toHaveTextContent(
      '本周：2026-10-26至2026-10-29',
    );
    await user.click(screen.getByRole('tab', { name: '投入分析' }));
    await waitFor(() =>
      expect(api.getTimeSummary).toHaveBeenCalledWith(
        tid,
        pid,
        expect.objectContaining({ groupBy: 'user', requirementId, iterationId }),
        expect.any(AbortSignal),
      ),
    );
    expect(await screen.findByText('成员投入')).toBeInTheDocument();
    const chart = await screen.findByRole('group', { name: '成员投入柱状图' });
    const member = within(chart).getByRole('listitem');
    expect(within(member).getByText('林沐')).toBeVisible();
    expect(within(member).getByText('8h')).toBeVisible();
    vi.mocked(api.getTimeSummary).mockRejectedValueOnce(new ApiError(403, 1003, '权限已变更'));
    await act(() =>
      client.refetchQueries({
        queryKey: [...timeScope(tid), pid, 'summary', { groupBy: 'user' }],
      }),
    );
    await screen.findByRole('alertdialog', { name: '成员投入加载失败' });
    expect(screen.queryByText('林沐')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '知道了' }));
    await user.click(screen.getByRole('tab', { name: '工时明细' }));
    await user.click(screen.getByRole('button', { name: '记录工时' }));
    await user.type(screen.getByLabelText('实际工时（小时）'), '1.50');
    await user.click(screen.getByRole('button', { name: '保存工时' }));
    await waitFor(() =>
      expect(api.createTimeEntry).toHaveBeenCalledWith(
        tid,
        pid,
        expect.objectContaining({ taskId: task, workDate: '2026-10-29' }),
        expect.any(String),
      ),
    );
  });
  it('applies custom dates on dialog confirmation and task filters only when queried', async () => {
    const user = show(
      `/organizations/${tid}/projects/${pid}/time?tab=detail&task=${task}`,
      'project',
    );
    await screen.findByText('独立记录');
    const trigger = screen.getByRole('button', { name: '统计区间' });
    expect(trigger).toHaveTextContent('近 7 天：2026-10-23至2026-10-29');
    await user.click(trigger);
    await user.click(await screen.findByRole('menuitemradio', { name: '自定义' }));
    const dialog = within(await screen.findByRole('dialog', { name: '自定义统计区间' }));
    expect(dialog.getByRole('button', { name: '开始日期' })).toBeVisible();
    expect(dialog.getByRole('button', { name: '结束日期' })).toBeVisible();
    expect(trigger).toHaveTextContent('近 7 天：2026-10-23至2026-10-29');
    await user.click(dialog.getByRole('button', { name: '确认' }));
    await waitFor(() => expect(trigger).toHaveTextContent('自定义：2026-10-23至2026-10-29'));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '自定义统计区间' })).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole('button', { name: '查看区间' })).not.toBeInTheDocument();
    vi.mocked(api.listTimeEntries).mockClear();
    await user.click(screen.getByRole('combobox', { name: '关联任务筛选' }));
    await user.click(await screen.findByRole('option', { name: '全部任务及非任务投入' }));
    expect(api.listTimeEntries).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: '查询' }));
    await waitFor(() => expect(api.listTimeEntries).toHaveBeenCalled());
    expect(vi.mocked(api.listTimeEntries).mock.lastCall?.[2].taskId).toBeUndefined();
  });
  it('reopens an already selected custom range and keeps it when cancelled', async () => {
    const user = show(
      `/organizations/${tid}/projects/${pid}/time?tab=detail&period=custom&startDate=2026-10-24&endDate=2026-10-28`,
      'project',
    );
    await screen.findByText('独立记录');
    const trigger = screen.getByRole('button', { name: '统计区间' });
    await user.click(trigger);
    await user.click(await screen.findByRole('menuitemradio', { name: '自定义' }));
    const dialog = within(await screen.findByRole('dialog', { name: '自定义统计区间' }));
    await user.click(dialog.getByRole('button', { name: '取消' }));
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(trigger).toHaveTextContent('自定义：2026-10-24至2026-10-28');
  });
  it('keeps filters and real table headers visible while project entries load', async () => {
    let finish: (() => void) | undefined;
    const pending = new Promise<Awaited<ReturnType<typeof api.listTimeEntries>>>((resolve) => {
      finish = () =>
        resolve({ items: [], total: 0, pageInfo: { nextCursor: null, hasMore: false } });
    });
    vi.mocked(api.listTimeEntries).mockReturnValueOnce(pending);
    show(`/organizations/${tid}/projects/${pid}/time?tab=detail`, 'project');
    expect(await screen.findByRole('button', { name: '统计区间' })).toBeVisible();
    const table = screen.getByRole('table', { name: '工时记录' });
    expect(table).toHaveAttribute('aria-busy', 'true');
    expect(within(table).getByText('实际投入')).toBeVisible();
    expect(screen.queryByText('暂无工时记录')).not.toBeInTheDocument();
    await act(async () => {
      finish?.();
      await pending;
    });
    expect(await screen.findByText('暂无工时记录')).toBeVisible();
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
