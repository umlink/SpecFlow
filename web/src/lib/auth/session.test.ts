import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { serverErrorCodes } from '@/lib/api/error-codes';
const tenantId = '00000000-0000-4000-8000-000000000001';
const otherId = '00000000-0000-4000-8000-000000000002';
const user = {
  id: '00000000-0000-4000-8000-000000000003',
  email: 'member@test.invalid',
  username: 'member',
  displayName: '测试成员',
  platformRole: 'none',
};
const tenants = [tenantId, otherId].map((id) => ({
  id,
  name: id === tenantId ? '组织一' : '组织二',
  status: 'active',
  membershipStatus: 'active',
  role: 'member',
  version: 1,
}));
const fetchMock = vi.fn<typeof fetch>();
const requests: Request[] = [];
class TestChannel {
  static instances: TestChannel[] = [];
  messages: unknown[] = [];
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  closed = false;
  readonly name: string;
  constructor(name: string) {
    this.name = name;
    TestChannel.instances.push(this);
  }
  postMessage(value: unknown) {
    this.messages.push(value);
  }
  close() {
    this.closed = true;
  }
}
const originalLocks = Object.getOwnPropertyDescriptor(navigator, 'locks');
let lockTail: Promise<unknown>;
let refreshes: number;
let handler: ((request: Request) => Response | Promise<Response> | undefined) | undefined;
function json(value: unknown, status = 200) {
  const body =
    status >= 400
      ? value
      : { code: 0, data: value, message: 'OK', success: true, requestId: 'fixture-request' };
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
function authResponse() {
  return { accessToken: 'access-only-in-memory', expiresIn: 900, user, tenants };
}
beforeEach(() => {
  vi.resetModules();
  requests.length = 0;
  refreshes = 0;
  handler = undefined;
  lockTail = Promise.resolve();
  TestChannel.instances = [];
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal('BroadcastChannel', TestChannel);
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: {
      request: (_name: string, _options: unknown, action: () => Promise<unknown>) => {
        const run = lockTail.then(action);
        lockTail = run.catch(() => undefined);
        return run;
      },
    },
  });
  fetchMock.mockReset().mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    requests.push(request);
    const custom = handler?.(request);
    if (custom !== undefined) return custom;
    switch (new URL(request.url).pathname) {
      case '/api/auth/csrf':
        return json({ csrfToken: 'fixture-csrf' });
      case '/api/auth/login':
        return json(authResponse());
      case '/api/auth/refresh':
        refreshes++;
        return json(authResponse());
      case '/api/auth/switch-tenant':
        return json({ accessToken: 'access-for-scope', expiresIn: 900 });
      case '/api/auth/logout':
        return new Response(null, { status: 204 });
      case '/api/me':
        return json(user);
      case '/api/me/tenants':
        return json(tenants);
      default:
        throw new Error('Unexpected fixture request');
    }
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  if (originalLocks) Object.defineProperty(navigator, 'locks', originalLocks);
  else Reflect.deleteProperty(navigator, 'locks');
});
async function login() {
  const session = await import('./session');
  await session.loginSession({ identifier: '  MEMBER  ', password: 'preserve spaces  ' });
  return session;
}
describe('session coordination and authenticated request boundary', () => {
  it('sends normalized identity, preserves password, uses CSRF and keeps bearer tokens out of browser storage', async () => {
    const session = await login();
    const request = requests.find((item) => new URL(item.url).pathname === '/api/auth/login');
    expect(request?.headers.get('X-CSRF-Token')).toBe('fixture-csrf');
    expect(request?.headers.get('Origin')).toBe(window.location.origin);
    expect(await request?.clone().json()).toEqual({
      identifier: 'MEMBER',
      password: 'preserve spaces  ',
    });
    expect(session.getSessionSnapshot()).toMatchObject({
      status: 'authenticated',
      user,
      tenantId: null,
    });
    expect(
      requests
        .find((item) => new URL(item.url).pathname === '/api/me')
        ?.headers.get('Authorization'),
    ).toBe('Bearer access-only-in-memory');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(JSON.stringify(TestChannel.instances[0]?.messages)).toBe(
      '[{"type":"credentials-changed"}]',
    );
  });
  it('single-flights two expired reads and replays each read only once', async () => {
    await login();
    const { apiClient, readApi } = await import('../api/client');
    let expiredReads = 0;
    handler = (request) =>
      new URL(request.url).pathname === '/api/me' && expiredReads++ < 2
        ? json(
            {
              code: serverErrorCodes.AUTH_EXPIRED,
              data: null,
              message: 'Expired',
              success: false,
              requestId: 'fixture-request',
            },
            401,
          )
        : undefined;
    const read = () => readApi(() => apiClient.GET('/api/me'), z.object({ id: z.uuid() }));
    expect(await Promise.all([read(), read()])).toEqual([{ id: user.id }, { id: user.id }]);
    expect(refreshes).toBe(1);
  });
  it('keeps ordinary forbidden content local without clearing the organization cache', async () => {
    const session = await login();
    const events: unknown[] = [];
    session.subscribeSessionEvents((event) => events.push(event));
    const { apiClient, readApi } = await import('../api/client');
    handler = (request) =>
      new URL(request.url).pathname === '/api/me/tenants'
        ? json(
            {
              code: serverErrorCodes.FORBIDDEN,
              data: null,
              message: 'Denied',
              success: false,
              requestId: 'fixture-request',
            },
            403,
          )
        : undefined;
    await expect(
      readApi(() => apiClient.GET('/api/me/tenants'), z.array(z.unknown())),
    ).rejects.toMatchObject({ status: 403 });
    expect(session.getSessionSnapshot().status).toBe('authenticated');
    expect(refreshes).toBe(0);
    expect(events).toEqual([]);
  });
  it('never automatically rotates a refresh token again after an unknown network result', async () => {
    const session = await login();
    const { apiClient, readApi } = await import('../api/client');
    let refreshAttempts = 0;
    handler = (request) => {
      const path = new URL(request.url).pathname;
      if (path === '/api/me/tenants')
        return json(
          {
            code: serverErrorCodes.AUTH_EXPIRED,
            data: null,
            message: 'Expired',
            success: false,
            requestId: 'fixture-request',
          },
          401,
        );
      if (path === '/api/auth/refresh') {
        refreshAttempts++;
        return Promise.reject(new TypeError('offline'));
      }
      return undefined;
    };
    const read = () => readApi(() => apiClient.GET('/api/me/tenants'), z.array(z.unknown()));
    await expect(read()).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    await expect(read()).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    expect(refreshAttempts).toBe(1);
    expect(session.getSessionSnapshot()).toMatchObject({ status: 'unavailable', user });
  });
  it('discards a delayed old-scope result after a successful organization switch', async () => {
    const session = await login();
    const { apiClient, readApi } = await import('../api/client');
    let resolve: (response: Response) => void = () => {
      throw new Error('Deferred not initialized');
    };
    handler = (request) =>
      new URL(request.url).pathname === '/api/health/live'
        ? new Promise<Response>((done) => {
            resolve = done;
          })
        : undefined;
    const old = readApi(() => apiClient.GET('/api/health/live'), z.object({ status: z.string() }));
    const rejected = expect(old).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() =>
      expect(requests.some((item) => new URL(item.url).pathname === '/api/health/live')).toBe(true),
    );
    await session.switchTenantSession(otherId);
    resolve(json({ status: 'old restricted data' }));
    await rejected;
    expect(session.getSessionSnapshot().tenantId).toBe(otherId);
  });
  it('ends the local session on cross-tab exit without broadcasting a token', async () => {
    const session = await login();
    TestChannel.instances[0]?.onmessage?.(
      new MessageEvent('message', { data: { type: 'signed-out' } }),
    );
    expect(session.getSessionSnapshot()).toMatchObject({
      status: 'anonymous',
      user: null,
      tenants: [],
    });
    expect(JSON.stringify(TestChannel.instances[0]?.messages)).not.toContain(
      'access-only-in-memory',
    );
  });
  it('does not retry logout as refresh when logout network completion is unknown', async () => {
    const session = await login();
    let attempts = 0;
    handler = (request) => {
      if (new URL(request.url).pathname !== '/api/auth/logout') return undefined;
      attempts++;
      return attempts === 1
        ? Promise.reject(new TypeError('offline'))
        : new Response(null, { status: 204 });
    };
    await expect(session.logoutSession()).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    expect(session.getSessionSnapshot().status).toBe('unavailable');
    await session.recoverSession();
    expect(attempts).toBe(2);
    expect(refreshes).toBe(0);
    expect(session.getSessionSnapshot().status).toBe('anonymous');
  });
  it('refuses unsupported cookie coordination instead of sending unsafe concurrent authentication', async () => {
    Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
    const session = await import('./session');
    await expect(
      session.loginSession({ identifier: 'member', password: 'password' }),
    ).rejects.toMatchObject({ code: 'BROWSER_UNSUPPORTED' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(session.getSessionSnapshot().status).toBe('unavailable');
  });
});

it('installs the new password-change token before the next non-replayable write', async () => {
  const session = await login();
  const { changePassword } = await import('@/features/account/api');
  const { apiClient, expectApi } = await import('@/lib/api/client');
  handler = (request) => {
    const path = new URL(request.url).pathname;
    if (path === '/api/auth/change-password')
      return json({ ...authResponse(), accessToken: 'new-password-token' });
    if (path === '/api/fixture')
      return request.headers.get('Authorization') === 'Bearer new-password-token'
        ? json({ saved: true })
        : json({ code: 1001, success: false, message: 'expired', requestId: 'r' }, 401);
    return undefined;
  };
  await session.changePasswordSession((csrf) =>
    changePassword(
      {
        currentPassword: 'old-password',
        newPassword: 'new-password',
        confirmPassword: 'new-password',
      },
      csrf,
    ),
  );
  // Exercise the transport with a known generated PATCH route rather than bypassing its auth middleware.
  handler = (request) =>
    request.method === 'PATCH'
      ? (expect(request.headers.get('Authorization')).toBe('Bearer new-password-token'),
        json({ saved: true }))
      : undefined;
  const result = await apiClient.PATCH('/api/tenants/{tenantId}/projects/{projectId}', {
    params: { path: { tenantId, projectId: otherId } },
    body: { version: 0, name: 'updated' },
  });
  expect(expectApi(result, z.object({ saved: z.boolean() }))).toEqual({ saved: true });
  expect(refreshes).toBe(0);
  expect(JSON.stringify(TestChannel.instances[0]?.messages)).not.toContain('new-password-token');
});
