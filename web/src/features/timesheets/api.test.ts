import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createTimeEntry,
  getMyTime,
  getMyTimeRows,
  getMyTimeSummary,
  getTimePolicy,
  listTimeEntries,
  updateTimeEntry,
} from './api';
import { tenantA, projectA, memberA } from '@/features/tasks/task-fixtures.test-support';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());
const json = (data: unknown) =>
  new Response(JSON.stringify({ code: 0, data, message: 'OK', success: true, requestId: 'test' }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
const entry = {
  id: memberA,
  projectId: projectA,
  taskId: null,
  user: { id: memberA, displayName: '林沐' },
  workDate: '2026-10-29',
  hours: '0.50',
  note: null,
  version: 0,
};
function sent(): Request {
  const value = fetchMock.mock.calls.at(-1)?.[0];
  if (!(value instanceof Request)) throw new Error('Expected Request');
  return value;
}
function sentAt(index: number): Request {
  const value = fetchMock.mock.calls[index]?.[0];
  if (!(value instanceof Request)) throw new Error('Expected Request');
  return value;
}
describe('timesheets generated HTTP boundary', () => {
  it('scopes policy and non-task cell queries and validates unknown bodies', async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        today: '2026-10-29',
        timezone: 'Asia/Shanghai',
        stepHours: '0.50',
        dailyMaxHours: '24.00',
        editWindowDays: 7,
        canManage: false,
        projectArchived: false,
      }),
    );
    expect((await getTimePolicy(tenantA, projectA, new AbortController().signal)).canManage).toBe(
      false,
    );
    expect(new URL(sent().url).searchParams.get('projectId')).toBe(projectA);
    fetchMock.mockResolvedValueOnce(
      json({ items: [entry], total: 1, pageInfo: { nextCursor: null, hasMore: false } }),
    );
    await listTimeEntries(
      tenantA,
      projectA,
      {
        startDate: '2026-10-29',
        endDate: '2026-10-29',
        nonTask: 'true',
        userId: memberA,
        limit: 20,
      },
      new AbortController().signal,
    );
    expect(new URL(sent().url).searchParams.get('nonTask')).toBe('true');
    expect(new URL(sent().url).searchParams.get('userId')).toBe(memberA);
    fetchMock.mockResolvedValueOnce(json({ rows: [] }));
    await expect(
      getMyTime(
        tenantA,
        { startDate: '2026-10-26', endDate: '2026-11-01', offset: 0, limit: 20 },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
  it('sends decimal strings, object version and stable idempotency keys', async () => {
    fetchMock.mockResolvedValueOnce(json(entry));
    await createTimeEntry(
      tenantA,
      projectA,
      { taskId: null, workDate: entry.workDate, hours: '0.50', note: null },
      'same-request',
    );
    expect(sent().headers.get('idempotency-key')).toBe('same-request');
    expect(await sent().json()).toMatchObject({ hours: '0.50', taskId: null });
    fetchMock.mockResolvedValueOnce(json({ ...entry, version: 1 }));
    await updateTimeEntry(
      tenantA,
      projectA,
      entry.id,
      { hours: '1.00', version: 0 },
      'edit-request',
    );
    expect(sent().method).toBe('PATCH');
    expect(await sent().json()).toMatchObject({ hours: '1.00', version: 0 });
  });
  it('uses separate weekly summary and row paths', async () => {
    fetchMock
      .mockResolvedValueOnce(
        json({
          dateRange: { startDate: '2026-10-26', endDate: '2026-11-01' },
          timezone: 'Asia/Shanghai',
          dailyTotals: {},
          totalHours: '0.00',
        }),
      )
      .mockResolvedValueOnce(
        json({
          dateRange: { startDate: '2026-10-26', endDate: '2026-11-01' },
          rows: [],
          totalRows: 0,
          offset: 0,
          limit: 20,
        }),
      );
    await Promise.all([
      getMyTimeSummary(
        tenantA,
        { startDate: '2026-10-26', endDate: '2026-11-01' },
        new AbortController().signal,
      ),
      getMyTimeRows(
        tenantA,
        { startDate: '2026-10-26', endDate: '2026-11-01', offset: 0, limit: 20 },
        new AbortController().signal,
      ),
    ]);
    expect(new URL(sentAt(0).url).pathname).toBe(`/api/tenants/${tenantA}/my-time/summary`);
    expect(new URL(sentAt(1).url).pathname).toBe(`/api/tenants/${tenantA}/my-time/rows`);
  });
});
