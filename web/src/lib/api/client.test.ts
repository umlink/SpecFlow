import { describe, expect, it, vi } from 'vitest';
import { apiClient } from './client';

describe('generated HTTP client', () => {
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
      type: 'about:blank',
      title: 'Bad Request',
      status: 400,
      detail: 'The request was rejected.',
      instance: '/api/health/live',
      code: 'FIELD_VALIDATION',
      requestId: 'test-request',
    };
    const result = await apiClient.GET('/api/health/live', {
      baseUrl: window.location.origin,
      fetch: vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify(problem), {
          status: 400,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      ),
    });
    expect(result.data).toBeUndefined();
    expect(result.error).toMatchObject({ code: 'FIELD_VALIDATION', requestId: 'test-request' });
  });
});
