import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadExport } from './api';
import { taskFilterQuery } from '../tasks/api';
import { requirementFilterQuery } from '../requirements/api';
const tenantId = '01900000-0000-7000-8000-000000000002',
  projectId = '01900000-0000-7000-8000-000000000003';
const urls: URL[] = [];
const createUrl = vi.fn(() => 'blob:export');
const revokeUrl = vi.fn<(url: string) => void>();
const anchorClick = vi.fn<() => void>();
function excelResponse() {
  const response = new Response('workbook', {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    },
  });
  // Node fetch and jsdom use different Blob constructors; adapt the HTTP boundary.
  vi.spyOn(response, 'blob').mockResolvedValue(new Blob(['workbook']));
  return response;
}
beforeEach(() => {
  urls.length = 0;
  createUrl.mockClear();
  revokeUrl.mockClear();
  anchorClick.mockClear();
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => {
      urls.push(new URL(request.url));
      return Promise.resolve(excelResponse());
    }),
  );
  vi.spyOn(URL, 'createObjectURL').mockImplementation(createUrl);
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(revokeUrl);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(anchorClick);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe('filtered workbook downloads', () => {
  it('uses the task list serializer, preserves explicit empty-assignment filters, and omits pagination', async () => {
    const filters = taskFilterQuery({
      status: 'todo',
      priority: 'P1',
      labelId: projectId,
      unassigned: true,
      unplanned: true,
      code: ' FIXTURE-T-1 ',
    });
    await downloadExport(tenantId, projectId, { kind: 'tasks', filters });
    expect(Object.fromEntries(urls[0]?.searchParams ?? [])).toEqual({
      status: 'todo',
      priority: 'P1',
      labelId: projectId,
      unassigned: 'true',
      unplanned: 'true',
      code: 'FIXTURE-T-1',
    });
    expect(urls[0]?.searchParams.has('cursor')).toBe(false);
    expect(urls[0]?.searchParams.has('limit')).toBe(false);
    expect(anchorClick).toHaveBeenCalledOnce();
    expect(revokeUrl).toHaveBeenCalledWith('blob:export');
  });
  it('uses requirement filters and keeps time entry date-range exports unchanged', async () => {
    const filters = requirementFilterQuery({
      status: 'confirmed',
      priority: 'P2',
      assigneeId: tenantId,
      iterationId: projectId,
      labelId: projectId,
      code: ' FIXTURE-R-1 ',
    });
    await downloadExport(tenantId, projectId, { kind: 'requirements', filters });
    expect(Object.fromEntries(urls[0]?.searchParams ?? [])).toEqual({ ...filters });
    await downloadExport(tenantId, projectId, {
      kind: 'time-entries',
      range: { startDate: '2026-10-01', endDate: '2026-10-31' },
    });
    expect(Object.fromEntries(urls[1]?.searchParams ?? [])).toEqual({
      startDate: '2026-10-01',
      endDate: '2026-10-31',
    });
  });
  it('does not save a workbook when cancellation wins over a delayed response', async () => {
    const controller = new AbortController();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        controller.abort();
        return Promise.resolve(new Response('workbook'));
      }),
    );
    await expect(
      downloadExport(tenantId, projectId, { kind: 'tasks' }, controller.signal),
    ).rejects.toBeDefined();
    expect(createUrl).not.toHaveBeenCalled();
    expect(anchorClick).not.toHaveBeenCalled();
  });
});
