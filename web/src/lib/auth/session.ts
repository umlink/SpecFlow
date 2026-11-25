import { useSyncExternalStore } from 'react';
import { z } from 'zod';
import {
  apiClient,
  ApiError,
  configureApiAuth,
  expectApi,
  isAbortError,
  networkError,
} from '@/lib/api/client';
import { clientErrorCodes, serverErrorCodes } from '@/lib/api/error-codes';
import {
  authResponseSchema,
  csrfSchema,
  loginInputSchema,
  tenantSchema,
  tokenResponseSchema,
  userSchema,
} from './schemas';
import type { LoginInput, SessionTenant, SessionUser } from './schemas';
import { CookieLockUnavailableError, withHttpCookieLock } from './http-cookie-lock';
export type { LoginInput, SessionTenant, SessionUser } from './schemas';
export type SessionEvent =
  | { type: 'access-denied'; tenantId: string | null; projectId?: string; error: ApiError }
  | { type: 'scope-changed'; tenantId: string | null }
  | { type: 'signed-out'; reason: 'logout' | 'expired' | 'credentials-changed' };
export type SessionSnapshot = {
  status: 'initializing' | 'authenticated' | 'anonymous' | 'unavailable';
  user: SessionUser | null;
  tenants: SessionTenant[];
  tenantId: string | null;
  tenantUnavailable: boolean;
  scopeVersion: number;
  error: ApiError | null;
  coordination: 'supported' | 'unsupported';
};
let snapshot: SessionSnapshot = {
  status: 'initializing',
  user: null,
  tenants: [],
  tenantId: null,
  tenantUnavailable: false,
  scopeVersion: 0,
  error: null,
  coordination: 'unsupported',
};
let accessToken: string | null = null,
  desiredTenantId: string | null = null,
  epoch = 0;
let refreshFlight: Promise<SessionSnapshot> | null = null;
let channel: BroadcastChannel | null = null;
let recovery: 'refresh' | 'logout' = 'refresh';
let acceptedFlow = -1;
const listeners = new Set<() => void>(),
  eventListeners = new Set<(event: SessionEvent) => void>();
const broadcastSchema = z.strictObject({ type: z.enum(['signed-out', 'credentials-changed']) });
export function getSessionSnapshot(): SessionSnapshot {
  return snapshot;
}
export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function subscribeSessionEvents(listener: (event: SessionEvent) => void): () => void {
  eventListeners.add(listener);
  return () => eventListeners.delete(listener);
}
export function useSession(): SessionSnapshot {
  return useSyncExternalStore(subscribeSession, getSessionSnapshot, getSessionSnapshot);
}
function publish(next: SessionSnapshot): void {
  snapshot = next;
  listeners.forEach((listener) => listener());
}
function emit(event: SessionEvent): void {
  eventListeners.forEach((listener) => listener(event));
}
function clear(reason: 'logout' | 'expired' | 'credentials-changed'): void {
  epoch++;
  accessToken = null;
  publish({
    ...snapshot,
    status: 'anonymous',
    user: null,
    tenants: [],
    tenantId: null,
    tenantUnavailable: false,
    scopeVersion: snapshot.scopeVersion + 1,
    error: null,
  });
  emit({ type: 'signed-out', reason });
}
function unsupportedCoordination(): never {
  const error = new ApiError(
    null,
    clientErrorCodes.BROWSER_UNSUPPORTED,
    '当前浏览器暂不支持安全登录，请更新浏览器后重试。',
  );
  publish({ ...snapshot, status: 'unavailable', coordination: 'unsupported', error });
  throw error;
}
function coordination(): void {
  const hasCookieLock =
    typeof navigator.locks?.request === 'function' || typeof window.indexedDB?.open === 'function';
  if (!hasCookieLock || typeof window.BroadcastChannel !== 'function') {
    unsupportedCoordination();
  }
  if (!channel) {
    channel = new BroadcastChannel('krflow-auth-session-v1');
    channel.onmessage = (event: MessageEvent<unknown>) => {
      const parsed = broadcastSchema.safeParse(event.data);
      if (parsed.success)
        clear(parsed.data.type === 'signed-out' ? 'logout' : 'credentials-changed');
    };
  }
  if (snapshot.coordination !== 'supported') publish({ ...snapshot, coordination: 'supported' });
}
async function locked<T>(action: () => Promise<T>): Promise<T> {
  coordination();
  if (navigator.locks?.request)
    return navigator.locks.request('krflow-auth-cookie-v1', { mode: 'exclusive' }, action);
  try {
    return await withHttpCookieLock(action);
  } catch (error) {
    if (error instanceof CookieLockUnavailableError) {
      epoch++;
      unsupportedCoordination();
    }
    throw error;
  }
}
export function tenantIdFromPath(pathname = window.location.pathname): string | null {
  const value = /^\/organizations\/([^/]+)(?:\/|$)/.exec(pathname)?.[1];
  const parsed = z.uuid().safeParse(value);
  return parsed.success ? parsed.data : null;
}
function active(flow: number): void {
  if (flow !== epoch) throw new DOMException('Session changed', 'AbortError');
}
async function csrf(): Promise<string> {
  return expectApi(await apiClient.GET('/api/auth/csrf'), csrfSchema).csrfToken;
}
/** Registration needs the same CSRF/Origin pair as login before a session exists. */
export function csrfToken(): Promise<string> {
  return csrf();
}
async function identity(flow: number, tenants: SessionTenant[]): Promise<void> {
  const user = expectApi(await apiClient.GET('/api/me'), userSchema);
  active(flow);
  publish({ ...snapshot, status: 'authenticated', user, tenants, error: null });
}
async function acceptAuth(
  data: z.infer<typeof authResponseSchema>,
  target: string | null,
  flow: number,
): Promise<void> {
  active(flow);
  accessToken = data.accessToken;
  acceptedFlow = flow;
  const tenantId = data.tenantUnavailable ? null : target;
  const changed = snapshot.user?.id !== data.user.id || snapshot.tenantId !== tenantId;
  publish({
    ...snapshot,
    status: 'initializing',
    tenantId,
    tenantUnavailable: data.tenantUnavailable ?? false,
    user: data.user,
    tenants: data.tenants,
    error: null,
    scopeVersion: snapshot.scopeVersion + (changed ? 1 : 0),
  });
  if (changed) emit({ type: 'scope-changed', tenantId });
  await identity(flow, data.tenants);
}
function failure(
  error: unknown,
  flow: number,
  kind: 'login' | 'refresh' | 'logout' | 'switch',
): never {
  if (flow !== epoch || isAbortError(error)) throw error;
  const parsed = networkError(error);
  if (kind === 'login' && acceptedFlow !== flow && parsed.status !== null && parsed.status < 500) {
    publish({ ...snapshot, status: snapshot.user ? 'authenticated' : 'anonymous', error: parsed });
  } else if (parsed.status === 401) clear('expired');
  else if (kind === 'switch' && parsed.status === 403)
    publish({ ...snapshot, status: 'authenticated', error: parsed });
  else publish({ ...snapshot, status: 'unavailable', error: parsed });
  throw parsed;
}
function refreshSession(explicit = false): Promise<SessionSnapshot> {
  if (refreshFlight) return refreshFlight;
  if (!explicit && snapshot.status === 'unavailable')
    return Promise.reject(
      snapshot.error ??
        new ApiError(null, clientErrorCodes.SESSION_UNAVAILABLE, '请先手动恢复会话。'),
    );
  const flow = epoch;
  recovery = 'refresh';
  const run = locked(async () => {
    active(flow);
    // Read this page's desired scope inside the shared lock, never another tab's selection.
    const target = desiredTenantId;
    try {
      const csrfToken = await csrf();
      active(flow);
      const result = await apiClient.POST('/api/auth/refresh', {
        body: target ? { tenantId: target } : {},
        params: { header: { Origin: window.location.origin, 'X-CSRF-Token': csrfToken } },
      });
      await acceptAuth(expectApi(result, authResponseSchema), target, flow);
      return snapshot;
    } catch (error) {
      return failure(error, flow, 'refresh');
    }
  });
  refreshFlight = run.finally(() => {
    refreshFlight = null;
  });
  return refreshFlight;
}
export function bootstrapSession(
  tenantId: string | null = tenantIdFromPath(),
): Promise<SessionSnapshot> {
  desiredTenantId = tenantId === null ? null : z.uuid().parse(tenantId);
  if (snapshot.status === 'unavailable' || snapshot.status === 'anonymous')
    return Promise.resolve(snapshot);
  if (snapshot.status === 'authenticated')
    return desiredTenantId && desiredTenantId !== snapshot.tenantId
      ? switchTenantSession(desiredTenantId)
      : Promise.resolve(snapshot);
  return refreshSession(true).catch(() => snapshot);
}
export function recoverSession(): Promise<SessionSnapshot> {
  return recovery === 'logout' ? logoutSession() : refreshSession(true).catch(() => snapshot);
}
export async function loginSession(input: LoginInput): Promise<SessionSnapshot> {
  const body = loginInputSchema.parse(input),
    flow = ++epoch;
  recovery = 'refresh';
  publish({ ...snapshot, status: 'initializing', error: null });
  try {
    return await locked(async () => {
      active(flow);
      const csrfToken = await csrf();
      active(flow);
      const result = await apiClient.POST('/api/auth/login', {
        body,
        params: { header: { Origin: window.location.origin, 'X-CSRF-Token': csrfToken } },
      });
      const data = expectApi(result, authResponseSchema);
      active(flow);
      channel?.postMessage({ type: 'credentials-changed' });
      await acceptAuth(data, null, flow);
      return snapshot;
    });
  } catch (error) {
    return failure(error, flow, 'login');
  }
}
/** Password changes rotate the same cookie as refresh, so use the shared auth lock. */
export async function changePasswordSession(
  operation: (csrfToken: string) => Promise<z.infer<typeof authResponseSchema>>,
): Promise<void> {
  const flow = epoch;
  await locked(async () => {
    active(flow);
    const csrfToken = await csrf();
    active(flow);
    const data = await operation(csrfToken);
    active(flow);
    accessToken = data.accessToken;
    channel?.postMessage({ type: 'credentials-changed' });
    publish({ ...snapshot, user: data.user, tenants: data.tenants, error: null });
  });
}
export async function logoutSession(): Promise<SessionSnapshot> {
  clear('logout');
  const flow = epoch;
  recovery = 'logout';
  try {
    return await locked(async () => {
      active(flow);
      channel?.postMessage({ type: 'signed-out' });
      const csrfToken = await csrf();
      active(flow);
      const result = await apiClient.POST('/api/auth/logout', {
        body: {},
        params: { header: { Origin: window.location.origin, 'X-CSRF-Token': csrfToken } },
      });
      if (!result.response.ok) expectApi(result, z.undefined());
      active(flow);
      return snapshot;
    });
  } catch (error) {
    return failure(error, flow, 'logout');
  }
}
export async function switchTenantSession(tenantId: string): Promise<SessionSnapshot> {
  const target = z.uuid().parse(tenantId),
    flow = ++epoch;
  desiredTenantId = target;
  try {
    return await locked(async () => {
      active(flow);
      const data = expectApi(
        await apiClient.POST('/api/auth/switch-tenant', { body: { tenantId: target } }),
        tokenResponseSchema,
      );
      active(flow);
      accessToken = data.accessToken;
      publish({
        ...snapshot,
        status: 'initializing',
        tenantId: target,
        tenantUnavailable: false,
        scopeVersion: snapshot.scopeVersion + 1,
        error: null,
      });
      emit({ type: 'scope-changed', tenantId: target });
      const tenants = expectApi(await apiClient.GET('/api/me/tenants'), z.array(tenantSchema));
      await identity(flow, tenants);
      return snapshot;
    });
  } catch (error) {
    if (flow === epoch) desiredTenantId = snapshot.tenantId;
    return failure(error, flow, 'switch');
  }
}
configureApiAuth({
  context: () => ({
    token: accessToken,
    tenantId: snapshot.tenantId,
    scopeVersion: snapshot.scopeVersion,
  }),
  refresh: () =>
    snapshot.status === 'anonymous'
      ? Promise.reject(new ApiError(401, serverErrorCodes.AUTH_REQUIRED, '请先登录。'))
      : refreshSession(),
  expired: () => clear('expired'),
  denied: (error, tenantId, projectId) => {
    publish({ ...snapshot, error });
    emit({ type: 'access-denied', tenantId, ...(projectId ? { projectId } : {}), error });
  },
});

if (import.meta.hot)
  import.meta.hot.dispose(() => {
    channel?.close();
  });
