import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  apiClient,
  configureApiAuth,
  idempotentWriteApi,
  writeApi,
  writeNoContentApi,
  readRawApi,
} from './client';
import { serverErrorCodes } from './error-codes';

describe('generated HTTP client', () => {
  it('refreshes an unsafe write for the next explicit attempt without replaying it', async () => {
    let token = 'expired';
    const refresh = vi.fn(() => {
      token = 'renewed';
      return Promise.resolve();
    });
    configureApiAuth({
      context: () => ({ token, scopeVersion: 1, tenantId: null }),
      refresh,
      denied: () => undefined,
      expired: () => undefined,
    });
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('{}', { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const operation = () =>
        apiClient.POST('/api/tenants/{tenantId}/notifications/{id}/read', {
          params: { path: { tenantId: 'tenant', id: 'notice' } },
        });
      await expect(writeNoContentApi(operation)).rejects.toMatchObject({ status: 401 });
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await writeNoContentApi(operation);
      const request = fetchMock.mock.calls[1]?.[0];
      expect(request instanceof Request && request.headers.get('Authorization')).toBe(
        'Bearer renewed',
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('refreshes file GETs once and keeps the binary body', async () => {
    let token = 'expired';
    const refresh = vi.fn(() => {
      token = 'renewed';
      return Promise.resolve();
    });
    configureApiAuth({
      context: () => ({ token, scopeVersion: 2, tenantId: null }),
      refresh,
      denied: () => undefined,
      expired: () => undefined,
    });
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('{}', { status: 401 }))
      .mockResolvedValueOnce(
        new Response('file', { headers: { 'Content-Type': 'application/octet-stream' } }),
      );
    vi.stubGlobal('fetch', fetchMock);
    try {
      const result = await readRawApi(() => apiClient.GET('/api/health/live', { parseAs: 'blob' }));
      expect(result.data).toMatchObject({ size: 4, type: 'application/octet-stream' });
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it.each([
    { kind: 'ordinary HTTP', sse: false, timeout: 30_000 },
    { kind: 'SSE headers', sse: true, timeout: 180_000 },
  ])('uses the configured deadline for $kind', async ({ sse, timeout }) => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input) => {
        if (!(input instanceof Request)) throw new Error('Expected Request');
        return new Promise<Response>((_resolve, reject) => {
          input.signal.addEventListener('abort', () => reject(new Error('Transport timed out')), {
            once: true,
          });
        });
      }),
    );
    try {
      let settled = false;
      const result = idempotentWriteApi(
        () =>
          apiClient.GET('/api/health/live', {
            ...(sse ? { headers: { Accept: 'text/event-stream' } } : {}),
          }),
        z.unknown(),
      ).then(
        () => {
          settled = true;
          return null;
        },
        (error: unknown) => {
          settled = true;
          return error;
        },
      );
      await vi.advanceTimersByTimeAsync(timeout - 1);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await result).toMatchObject({ code: 'NETWORK_ERROR' });
      expect(settled).toBe(true);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
  it.each(['generation', 'impact analysis'] as const)(
    'waits for a 40-second testing AI %s response instead of reporting an unknown network result',
    async (phase) => {
      vi.useFakeTimers();
      const requestId = '00000000-0000-4000-8000-000000000091';
      const delayedFetch = vi.fn<typeof fetch>((input) => {
        if (!(input instanceof Request)) throw new Error('Expected request');
        return new Promise<Response>((resolve, reject) => {
          const timer = setTimeout(
            () =>
              resolve(
                new Response(
                  JSON.stringify({
                    code: 0,
                    success: true,
                    message: 'OK',
                    requestId: 'delayed',
                    data: { requestId },
                  }),
                  { headers: { 'Content-Type': 'application/json' } },
                ),
              ),
            40_000,
          );
          input.signal.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              reject(
                input.signal.reason instanceof Error
                  ? input.signal.reason
                  : new Error('Request aborted'),
              );
            },
            { once: true },
          );
        });
      });
      vi.stubGlobal('fetch', delayedFetch);
      try {
        const params = {
          path: {
            tenantId: '01900000-0000-7000-8000-000000000002',
            projectId: '01900000-0000-7000-8000-000000000003',
            id: '01900000-0000-7000-8000-000000000004',
          },
          header: { 'idempotency-key': 'delayed-test' },
        };
        const operation = () =>
          phase === 'generation'
            ? apiClient.POST(
                '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/test-case-generations',
                { params, body: { mode: 'initial' } },
              )
            : apiClient.POST(
                '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/test-case-impact-analyses',
                { params },
              );
        const result = idempotentWriteApi(operation, z.object({ requestId: z.uuid() })).then(
          (data) => ({ data }),
          (error: unknown) => ({ error }),
        );
        await vi.advanceTimersByTimeAsync(40_000);
        expect(await result).toEqual({ data: { requestId } });
        expect(delayedFetch).toHaveBeenCalledTimes(1);
      } finally {
        vi.unstubAllGlobals();
        vi.useRealTimers();
      }
    },
  );
  it('discards completed writes after the session scope changes', async () => {
    let scopeVersion = 11;
    configureApiAuth({
      context: () => ({ token: 'current', scopeVersion, tenantId: null }),
      refresh: () => Promise.resolve(),
      denied: () => undefined,
      expired: () => undefined,
    });
    const result = writeApi(
      () => {
        scopeVersion += 1;
        return Promise.resolve({
          data: { code: 0, data: { ok: true }, success: true, message: 'OK', requestId: 'stale' },
          response: new Response('{}', { status: 200 }),
        });
      },
      z.object({ ok: z.literal(true) }),
    );
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    await expect(
      writeNoContentApi(() => {
        scopeVersion += 1;
        return Promise.resolve({ response: new Response(null, { status: 204 }) });
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('does not refresh or replay a non-idempotent write after 401', async () => {
    const refresh = vi.fn(() => Promise.resolve());
    configureApiAuth({
      context: () => ({ token: 'expired', scopeVersion: 20, tenantId: null }),
      refresh,
      denied: () => undefined,
      expired: () => undefined,
    });
    const operation = vi.fn(() =>
      Promise.resolve({ response: new Response(null, { status: 401 }) }),
    );
    await expect(writeApi(operation, z.object({ ok: z.boolean() }))).rejects.toMatchObject({
      status: 401,
    });
    expect(operation).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
  });
  it('uses the same-origin API prefix once and passes cancellation to fetch', async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ status: 'ok' }), {
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const result = await apiClient.GET('/api/health/live', {
      baseUrl: window.location.origin,
      signal: controller.signal,
      fetch: fetchMock,
    });
    const request = fetchMock.mock.calls[0]?.[0];
    expect(request).toBeInstanceOf(Request);
    if (!(request instanceof Request)) throw new Error('Expected a Request');
    expect(new URL(request.url).pathname).toBe('/api/health/live');
    expect(request.credentials).toBe('same-origin');
    controller.abort();
    expect(request.signal.aborted).toBe(true);
    expect(result.data).toEqual({ status: 'ok' });
  });

  it('preserves an HTTP failure instead of treating it as successful data', async () => {
    const problem = {
      code: serverErrorCodes.FIELD_VALIDATION,
      data: null,
      message: 'The request was rejected.',
      success: false,
      requestId: 'test-request',
    };
    const result = await apiClient.GET('/api/health/live', {
      baseUrl: window.location.origin,
      fetch: vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify(problem), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    });
    expect(result.data).toBeUndefined();
    expect(result.error).toMatchObject({
      code: serverErrorCodes.FIELD_VALIDATION,
      requestId: 'test-request',
    });
  });

  it('refreshes once and replays an idempotent write after 401', async () => {
    let token = 'expired';
    let refreshes = 0;
    let expirations = 0;
    let attempts = 0;
    configureApiAuth({
      context: () => ({ token, scopeVersion: 0, tenantId: null }),
      refresh: () => {
        refreshes += 1;
        token = 'fresh';
        return Promise.resolve();
      },
      denied: () => undefined,
      expired: () => {
        expirations += 1;
      },
    });
    const result = await idempotentWriteApi(
      () => {
        attempts += 1;
        if (attempts === 1)
          return Promise.resolve({
            response: new Response(
              JSON.stringify({
                code: serverErrorCodes.AUTH_REQUIRED,
                data: null,
                message: 'Expired',
                success: false,
                requestId: 'test-request',
              }),
              { status: 401, headers: { 'Content-Type': 'application/json' } },
            ),
          });
        return Promise.resolve({
          data: {
            code: 0,
            data: { ok: true },
            message: 'OK',
            success: true,
            requestId: 'test-request',
          },
          response: new Response('{}', { status: 201 }),
        });
      },
      z.object({ ok: z.literal(true) }),
    );
    expect(result).toEqual({ ok: true });
    expect(refreshes).toBe(1);
    expect(attempts).toBe(2);
    expect(expirations).toBe(0);
  });
});

describe('scope-specific access failures', () => {
  const tenantId = '01900000-0000-7000-8000-000000000002',
    projectId = '01900000-0000-7000-8000-000000000003';
  function setup(code: number, status = 403) {
    const denied = vi.fn();
    configureApiAuth({
      context: () => ({ token: 'test', scopeVersion: 100, tenantId }),
      refresh: () => Promise.resolve(),
      denied,
      expired: () => undefined,
    });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          code,
          data: null,
          message: 'Denied',
          success: false,
          requestId: 'scope',
        }),
        { status, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    return { denied, fetcher };
  }
  it('keeps management FORBIDDEN local and clears the whole organization only for explicit membership denial', async () => {
    const normal = setup(serverErrorCodes.FORBIDDEN);
    await apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/management', {
      params: { path: { tenantId, projectId } },
      baseUrl: window.location.origin,
      fetch: normal.fetcher,
    });
    expect(normal.denied).not.toHaveBeenCalled();
    const revoked = setup(serverErrorCodes.MEMBERSHIP_INACTIVE);
    await apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/management', {
      params: { path: { tenantId, projectId } },
      baseUrl: window.location.origin,
      fetch: revoked.fetcher,
    });
    expect(revoked.denied).toHaveBeenCalledWith(
      expect.objectContaining({ code: serverErrorCodes.MEMBERSHIP_INACTIVE }),
      tenantId,
    );
  });
  it('limits a denied project identity to that project instead of the entire tenant', async () => {
    const { denied, fetcher } = setup(serverErrorCodes.NOT_FOUND, 404);
    await apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}', {
      params: { path: { tenantId, projectId } },
      baseUrl: window.location.origin,
      fetch: fetcher,
    });
    expect(denied).toHaveBeenCalledWith(
      expect.objectContaining({ status: 404 }),
      tenantId,
      projectId,
    );
  });
});
