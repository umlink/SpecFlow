import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { createProject, getProjectDashboard, listProjects } from './api';
import { dashboard, project, projectA, tenantA } from './project-fixtures.test-support';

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
describe('projects HTTP boundary', () => {
  it('uses the tenant-scoped generated path and validates unknown list bodies', async () => {
    fetchMock.mockResolvedValueOnce(json({ items: [project()], total: 1, offset: 0, limit: 12 }));
    const page = await listProjects(
      tenantA,
      { status: 'archived', offset: 12, limit: 12 },
      new AbortController().signal,
    );
    expect(page.items[0]?.key).toBe('FLOW');
    const request = fetchMock.mock.calls[0]?.[0];
    if (!(request instanceof Request)) throw new Error('Expected Request');
    const url = new URL(request.url);
    expect(url.pathname).toBe(`/api/tenants/${tenantA}/projects`);
    expect(url.searchParams.get('status')).toBe('archived');
    expect(url.searchParams.get('offset')).toBe('12');
    expect(url.searchParams.get('limit')).toBe('12');
    fetchMock.mockResolvedValueOnce(
      json({ items: [{ ...project(), status: 'unknown' }], total: 1, offset: 0, limit: 12 }),
    );
    await expect(
      listProjects(
        tenantA,
        { status: 'active', offset: 0, limit: 12 },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
  it('reads the dashboard with bounded load paging and rejects malformed aggregates', async () => {
    fetchMock.mockResolvedValueOnce(json(dashboard()));
    const data = await getProjectDashboard(
      tenantA,
      projectA,
      { offset: 0, limit: 100 },
      new AbortController().signal,
    );
    expect(data.completion.rate).toBe('0.3000');
    const request = fetchMock.mock.calls[0]?.[0];
    if (!(request instanceof Request)) throw new Error('Expected Request');
    const url = new URL(request.url);
    expect(url.pathname).toBe(`/api/tenants/${tenantA}/projects/${projectA}/dashboard`);
    expect(url.searchParams.get('loadLimit')).toBe('100');
    fetchMock.mockResolvedValueOnce(
      json({ ...dashboard(), completion: { ...dashboard().completion, rate: 'n/a' } }),
    );
    await expect(
      getProjectDashboard(
        tenantA,
        projectA,
        { offset: 0, limit: 20 },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
  it('creates with an idempotency key, normalizes empty optional fields and keeps server conflicts', async () => {
    fetchMock.mockResolvedValueOnce(json(project(), 201));
    const created = await createProject(
      tenantA,
      { key: 'FLOW', name: '协作平台', description: '  ', startDate: '', endDate: '' },
      'fixture-key',
    );
    expect(created.id).toBe(projectA);
    const request = fetchMock.mock.calls[0]?.[0];
    if (!(request instanceof Request)) throw new Error('Expected Request');
    expect(request.method).toBe('POST');
    expect(request.headers.get('Idempotency-Key')).toBe('fixture-key');
    expect(await request.json()).toEqual({
      key: 'FLOW',
      name: '协作平台',
      description: null,
      startDate: null,
      endDate: null,
    });
    fetchMock.mockResolvedValueOnce(
      json(
        {
          code: serverErrorCodes.STATE_CONFLICT,
          data: null,
          message: 'Project key already exists.',
          success: false,
          requestId: 'fixture-request',
        },
        409,
      ),
    );
    await expect(
      createProject(
        tenantA,
        { key: 'FLOW', name: '协作平台', description: '', startDate: '', endDate: '' },
        'fixture-key-2',
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: serverErrorCodes.STATE_CONFLICT,
    });
  });
});
