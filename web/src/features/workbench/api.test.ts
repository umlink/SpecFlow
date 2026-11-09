import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import {
  getMyTasks,
  getWorkbench,
  getWorkbenchDefects,
  getWorkbenchOverview,
  getWorkbenchRecent,
  getWorkbenchRecentRequirements,
  getWorkbenchRecentTasks,
  getWorkbenchRequirements,
  getWorkItemDetail,
} from './api';
import { fixtureTask, fixtureWorkbench, project, tenantA } from './workbench-fixtures.test-support';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());
function json(value: unknown, status = 200): Response {
  const body =
    status >= 400
      ? value
      : { code: 0, data: value, message: 'OK', success: true, requestId: 'fixture-request' };
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
describe('workbench HTTP boundary', () => {
  it('uses generated tenant paths, bounded page parameters and validates unknown success bodies', async () => {
    fetchMock.mockResolvedValueOnce(json(fixtureWorkbench()));
    expect((await getWorkbench(tenantA, new AbortController().signal)).allTasksTotal).toBe(99);
    const request = fetchMock.mock.calls[0]?.[0];
    if (!(request instanceof Request)) throw new Error('Expected Request');
    expect(new URL(request.url).pathname).toBe(`/api/tenants/${tenantA}/workbench`);
    fetchMock.mockResolvedValueOnce(
      json({ items: [fixtureTask()], total: 99, pageInfo: { hasMore: true, nextCursor: 'next' } }),
    );
    await getMyTasks(tenantA, 'bound-cursor', 20, new AbortController().signal);
    const pageRequest = fetchMock.mock.calls[1]?.[0];
    if (!(pageRequest instanceof Request)) throw new Error('Expected Request');
    const url = new URL(pageRequest.url);
    expect(url.searchParams.get('cursor')).toBe('bound-cursor');
    expect(url.searchParams.get('limit')).toBe('20');
    fetchMock.mockResolvedValueOnce(json({ ...fixtureWorkbench(), timezone: 'not/a/timezone' }));
    await expect(getWorkbench(tenantA, new AbortController().signal)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });
  it('uses independent paths for the workbench modules', async () => {
    const fixture = fixtureWorkbench();
    fetchMock
      .mockResolvedValueOnce(
        json({
          today: fixture.today,
          timezone: fixture.timezone,
          allTasksTotal: fixture.allTasksTotal,
          groups: fixture.groups,
        }),
      )
      .mockResolvedValueOnce(json(fixture.requirements))
      .mockResolvedValueOnce(json(fixture.defects))
      .mockResolvedValueOnce(json({ timezone: fixture.timezone, recent: fixture.recent }));
    await Promise.all([
      getWorkbenchOverview(tenantA, new AbortController().signal),
      getWorkbenchRequirements(tenantA, new AbortController().signal),
      getWorkbenchDefects(tenantA, new AbortController().signal),
      getWorkbenchRecent(tenantA, new AbortController().signal),
    ]);
    expect(
      fetchMock.mock.calls
        .map(([request]) => (request as Request).url)
        .map((url) => new URL(url).pathname),
    ).toEqual([
      `/api/tenants/${tenantA}/workbench/overview`,
      `/api/tenants/${tenantA}/workbench/requirements`,
      `/api/tenants/${tenantA}/workbench/defects`,
      `/api/tenants/${tenantA}/workbench/recent`,
    ]);
  });
  it('uses independent recent task and requirement paths', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ timezone: 'Asia/Shanghai', recent: [] }))
      .mockResolvedValueOnce(json({ timezone: 'Asia/Shanghai', recent: [] }));
    await Promise.all([
      getWorkbenchRecentTasks(tenantA, new AbortController().signal),
      getWorkbenchRecentRequirements(tenantA, new AbortController().signal),
    ]);
    expect(
      fetchMock.mock.calls
        .map(([request]) => (request as Request).url)
        .map((url) => new URL(url).pathname),
    ).toEqual([
      `/api/tenants/${tenantA}/workbench/recent/tasks`,
      `/api/tenants/${tenantA}/workbench/recent/requirements`,
    ]);
  });
  it('preserves HTTP and network failures without converting them to empty work', async () => {
    fetchMock.mockResolvedValueOnce(
      json(
        {
          code: serverErrorCodes.FORBIDDEN,
          data: null,
          message: 'Denied',
          success: false,
          requestId: 'fixture-request',
        },
        403,
      ),
    );
    await expect(getWorkbench(tenantA, new AbortController().signal)).rejects.toMatchObject({
      status: 403,
      code: serverErrorCodes.FORBIDDEN,
    });
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    await expect(getWorkbench(tenantA, new AbortController().signal)).rejects.toBeInstanceOf(
      ApiError,
    );
  });
  it('propagates cancellation to the actual request', async () => {
    fetchMock.mockImplementation((request) => {
      if (!(request instanceof Request)) throw new Error('Expected Request');
      return new Promise<Response>((_resolve, reject) => {
        request.signal.addEventListener(
          'abort',
          () => reject(new DOMException('Cancelled', 'AbortError')),
          { once: true },
        );
      });
    });
    const controller = new AbortController(),
      result = getWorkbench(tenantA, controller.signal);
    const rejected = expect(result).rejects.toMatchObject({ name: 'AbortError' });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    controller.abort();
    await rejected;
  });
  it('preserves existing rich documents when validating workbench details', async () => {
    const task = fixtureTask();
    const user = { id: tenantA, displayName: '测试成员' };
    const documents = {
      descriptionMd: {
        version: 1,
        content: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'JSON 正文' }] }],
        },
      },
    };
    fetchMock.mockResolvedValueOnce(
      json({
        ...task,
        projectId: project.id,
        assignee: user,
        createdBy: user,
        createdAt: task.updatedAt,
        descriptionMd: 'Markdown 投影',
        documents,
        version: 0,
        iterationId: null,
        hasCloseSnapshot: false,
        blockedReason: null,
        estimateHours: null,
        requirementId: null,
      }),
    );
    const detail = await getWorkItemDetail(
      tenantA,
      { type: 'task', id: task.id, project },
      new AbortController().signal,
    );
    expect(detail.documents).toEqual(documents);
  });
  it('scopes read-only details to tenant/project and rejects a mismatched object', async () => {
    const t = fixtureTask();
    const user = { id: tenantA, displayName: '测试成员' };
    fetchMock.mockResolvedValueOnce(
      json({
        ...t,
        projectId: tenantA,
        assignee: user,
        createdBy: user,
        createdAt: t.updatedAt,
        descriptionMd: null,
        version: 0,
        iterationId: null,
        hasCloseSnapshot: false,
        blockedReason: null,
        estimateHours: null,
        requirementId: null,
      }),
    );
    await expect(
      getWorkItemDetail(tenantA, { type: 'task', id: t.id, project }, new AbortController().signal),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    const request = fetchMock.mock.calls[0]?.[0];
    if (!(request instanceof Request)) throw new Error('Expected Request');
    expect(new URL(request.url).pathname).toBe(
      `/api/tenants/${tenantA}/projects/${project.id}/tasks/${t.id}`,
    );
  });
});
