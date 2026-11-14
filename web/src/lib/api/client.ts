import createClient from 'openapi-fetch';
import { z } from 'zod';
import { serverErrorCodes } from './error-codes';
import { clientErrorCodes } from './error-codes';
import type { ApiErrorCode } from './error-codes';
import type { paths } from './schema';

const errorEnvelopeSchema = z.object({
  code: z.number().int(),
  data: z.null().optional(),
  message: z.string(),
  success: z.literal(false),
  requestId: z.string(),
  errors: z.array(z.object({ path: z.string(), code: z.string(), message: z.string() })).optional(),
  aiRequestId: z.uuid().optional(),
});
const successEnvelopeSchema = z.object({
  code: z.literal(0),
  data: z.unknown(),
  message: z.string(),
  success: z.literal(true),
  requestId: z.string(),
});
export class ApiError extends Error {
  readonly status: number | null;
  readonly code: ApiErrorCode;
  readonly requestId?: string;
  readonly errors?: z.infer<typeof errorEnvelopeSchema>['errors'];
  readonly aiRequestId?: string;
  constructor(
    status: number | null,
    code: ApiErrorCode,
    message: string,
    problem?: z.infer<typeof errorEnvelopeSchema>,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = problem?.requestId;
    this.errors = problem?.errors;
    this.aiRequestId = problem?.aiRequestId;
  }
}
type AuthContext = { token: string | null; scopeVersion: number; tenantId: string | null };
type AuthHandlers = {
  context: () => AuthContext;
  refresh: () => Promise<unknown>;
  denied: (error: ApiError, tenantId: string | null, projectId?: string) => void;
  expired: () => void;
};
let auth: AuthHandlers | undefined;
export function configureApiAuth(handlers: AuthHandlers): void {
  auth = handlers;
}
const requestContexts = new WeakMap<Request, AuthContext>();
const responseContexts = new WeakMap<
  Response,
  AuthContext & { method: string; signal: AbortSignal }
>();
const authPath = (url: string) => new URL(url).pathname.startsWith('/api/auth/');
const context = (): AuthContext =>
  auth?.context() ?? { token: null, tenantId: null, scopeVersion: 0 };
const requestTimeoutMs = 30_000;
const streamTimeoutMs = 180_000;
const longAiPath =
  /^\/api\/tenants\/[^/]+\/(?:ai\/(?:connection-tests|features\/[^/]+\/preview)|projects\/[^/]+\/(?:requirements\/[^/]+\/(?:breakdown-requests|confirm-breakdown|analysis-conversations\/[^/]+\/messages|test-case-generations|test-case-impact-analyses|business-modules\/generate)|weekly-report-requests|risk-advice-requests))(?:\/|$)/;
export const apiClient = createClient<paths>({
  baseUrl: window.location.origin,
  credentials: 'same-origin',
  fetch: async (request: Request) => {
    const controller = new AbortController();
    const abort = () => controller.abort(request.signal.reason);
    if (request.signal.aborted) abort();
    else request.signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(
      () => controller.abort(new DOMException('Request timed out', 'TimeoutError')),
      request.headers.get('accept')?.includes('text/event-stream') ||
        new URL(request.url).pathname.endsWith('/stream')
        ? streamTimeoutMs
        : longAiPath.test(new URL(request.url).pathname)
          ? 180_000
          : requestTimeoutMs,
    );
    try {
      return await fetch(new Request(request, { signal: controller.signal }));
    } finally {
      clearTimeout(timer);
      request.signal.removeEventListener('abort', abort);
    }
  },
});
apiClient.use({
  onRequest({ request }) {
    const current = context();
    requestContexts.set(request, current);
    if (new URL(request.url).origin !== window.location.origin)
      throw new ApiError(null, clientErrorCodes.CROSS_ORIGIN_REQUEST, '只能访问同源服务。');
    if (
      current.token &&
      !new Set([
        '/api/auth/login',
        '/api/auth/refresh',
        '/api/auth/logout',
        '/api/auth/csrf',
        '/api/auth/register',
        '/api/auth/password-resets/complete',
      ]).has(new URL(request.url).pathname)
    )
      request.headers.set('Authorization', 'Bearer ' + current.token);
    return request;
  },
  async onResponse({ request, response }) {
    const sent = requestContexts.get(request) ?? context();
    responseContexts.set(response, { ...sent, method: request.method, signal: request.signal });
    // These writes are not replayable. Restore credentials for the user's explicit retry.
    if (
      response.status === 401 &&
      auth &&
      !authPath(request.url) &&
      !['GET', 'HEAD'].includes(request.method) &&
      !request.headers.has('idempotency-key') &&
      !request.headers.get('accept')?.includes('text/event-stream')
    ) {
      if (sent.scopeVersion !== context().scopeVersion || request.signal.aborted) stale();
      if (context().token === sent.token) await auth.refresh();
      if (sent.scopeVersion !== context().scopeVersion || request.signal.aborted) stale();
    }
    if (
      (response.status === 403 || response.status === 404) &&
      !authPath(request.url) &&
      sent.scopeVersion === context().scopeVersion
    ) {
      let body: unknown;
      try {
        body = await response.clone().json();
      } catch {
        body = undefined;
      }
      const error = apiError(response.status, body);
      if (
        error.code === serverErrorCodes.TENANT_DISABLED ||
        error.code === serverErrorCodes.MEMBERSHIP_INACTIVE
      ) {
        auth?.denied(error, sent.tenantId);
      } else {
        // Only a denied project identity read proves loss of this entire project.
        // A management action's FORBIDDEN or a missing child must stay local.
        const project = /^\/api\/tenants\/([^/]+)\/projects\/([^/]+)$/.exec(
          new URL(request.url).pathname,
        );
        if (request.method === 'GET' && project?.[1] === sent.tenantId && project[2])
          auth?.denied(error, sent.tenantId, project[2]);
      }
    }
    return response;
  },
});
type ApiResult = { data?: unknown; error?: unknown; response: Response };
export function apiError(status: number, body: unknown): ApiError {
  const parsed = errorEnvelopeSchema.safeParse(body);
  return new ApiError(
    status,
    parsed.success ? parsed.data.code : clientErrorCodes.HTTP_ERROR,
    parsed.success ? parsed.data.message : '请求未能完成。',
    parsed.success ? parsed.data : undefined,
  );
}
export function expectApi<T>(result: ApiResult, schema: z.ZodType<T>): T {
  if (!result.response.ok) throw apiError(result.response.status, result.error);
  const envelope = successEnvelopeSchema.safeParse(result.data);
  if (!envelope.success)
    throw new ApiError(
      result.response.status,
      clientErrorCodes.INVALID_RESPONSE,
      '服务器返回了无法识别的数据，请重试。',
    );
  const parsed = schema.safeParse(envelope.data.data);
  if (!parsed.success)
    throw new ApiError(
      result.response.status,
      clientErrorCodes.INVALID_RESPONSE,
      '服务器返回了无法识别的数据，请重试。',
    );
  return parsed.data;
}
export function networkError(error: unknown): ApiError {
  return error instanceof ApiError
    ? error
    : new ApiError(null, clientErrorCodes.NETWORK_ERROR, '网络结果尚未确定，请手动恢复后再试。');
}
export function isAbortError(error: unknown): boolean {
  // Abort exceptions may originate from another window or the fetch runtime.
  return z.object({ name: z.literal('AbortError') }).safeParse(error).success;
}
function stale(): never {
  throw new DOMException('Session scope changed', 'AbortError');
}
/** Binary and 204 responses also belong to the session that sent the request. */
export function assertResponseScope(response: Response): void {
  const sent = responseContexts.get(response);
  if (sent && (sent.scopeVersion !== context().scopeVersion || sent.signal.aborted)) stale();
}
/** A non-replayable write: retain errors and reject responses from a previous scope. */
export async function writeApi<T>(
  operation: () => Promise<ApiResult>,
  schema: z.ZodType<T>,
): Promise<T> {
  const initial = context();
  try {
    const result = await operation();
    if (initial.scopeVersion !== context().scopeVersion) stale();
    assertResponseScope(result.response);
    return expectApi(result, schema);
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw networkError(error);
  }
}
export async function writeNoContentApi(operation: () => Promise<ApiResult>): Promise<void> {
  const initial = context();
  const result = await operation();
  if (initial.scopeVersion !== context().scopeVersion) stale();
  assertResponseScope(result.response);
  if (!result.response.ok) throw apiError(result.response.status, result.error);
}
/** Read failures worth one retry; auth, permission and contract errors are never retried. */
export function retryReadFailure(failureCount: number, error: unknown): boolean {
  return (
    failureCount < 1 &&
    error instanceof ApiError &&
    (error.code === clientErrorCodes.NETWORK_ERROR ||
      (error.status !== null && error.status >= 500))
  );
}
/**
 * Writes protected by Idempotency-Key may refresh and replay once after 401.
 * Only use this for operations whose key the server already received.
 */
export async function idempotentWriteApi<T>(
  operation: () => Promise<ApiResult>,
  schema: z.ZodType<T>,
): Promise<T> {
  const initial = context();
  try {
    let result = await operation();
    if (initial.scopeVersion !== context().scopeVersion) stale();
    if (result.response.status === 401 && auth) {
      if (context().token === initial.token) await auth.refresh();
      if (initial.scopeVersion !== context().scopeVersion) stale();
      result = await operation();
      if (initial.scopeVersion !== context().scopeVersion) stale();
    }
    if (result.response.status === 401 && auth) auth.expired();
    return expectApi(result, schema);
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw networkError(error);
  }
}
/** POST SSE uses the same auth/refresh path; after headers arrive it is never auto-replayed. */
export async function streamWriteApi<T>(
  operation: () => Promise<ApiResult>,
  schema: z.ZodType<T>,
  signal: AbortSignal,
  onEvent: (event: T) => boolean,
): Promise<void> {
  const initial = context();
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const check = () => {
    if (signal.aborted || initial.scopeVersion !== context().scopeVersion) stale();
  };
  const cancel = () => {
    void reader?.cancel().catch(() => undefined);
  };
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    cancel();
  }, streamTimeoutMs);
  try {
    check();
    let result = await operation();
    check();
    if (result.response.status === 401 && auth) {
      if (context().token === initial.token) await auth.refresh();
      check();
      result = await operation();
      check();
    }
    if (result.response.status === 401) auth?.expired();
    if (!result.response.ok) throw apiError(result.response.status, result.error);
    assertResponseScope(result.response);
    if (
      !result.response.headers.get('content-type')?.startsWith('text/event-stream') ||
      !result.response.body
    )
      throw new ApiError(null, clientErrorCodes.INVALID_RESPONSE, '服务器未返回有效的流式回答。');
    reader = result.response.body.getReader();
    signal.addEventListener('abort', cancel, { once: true });
    const decoder = new TextDecoder();
    let buffer = '',
      received = 0;
    while (true) {
      const part = await reader.read();
      check();
      if (timedOut)
        throw new ApiError(null, clientErrorCodes.NETWORK_ERROR, '回答连接超时，请先回查原请求。');
      if (part.done) break;
      received += part.value.byteLength;
      buffer = (buffer + decoder.decode(part.value, { stream: true })).replace(/\r\n/g, '\n');
      if (received > 64 * 1024 * 1024 || buffer.length > 512 * 1024)
        throw new ApiError(null, clientErrorCodes.INVALID_RESPONSE, '流式回答超过传输限制。');
      let boundary: number;
      while ((boundary = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const data = frame
          .split('\n')
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())
          .join('\n');
        if (!data) continue;
        let raw: unknown;
        try {
          raw = JSON.parse(data);
        } catch {
          throw new ApiError(null, clientErrorCodes.INVALID_RESPONSE, '流式回答格式无效。');
        }
        const event = schema.safeParse(raw);
        if (!event.success)
          throw new ApiError(null, clientErrorCodes.INVALID_RESPONSE, '流式回答格式无效。');
        check();
        if (onEvent(event.data)) return;
      }
    }
    throw new ApiError(
      null,
      clientErrorCodes.NETWORK_ERROR,
      '回答连接中断，请刷新会话回查原请求。',
    );
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw networkError(error);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
    await reader?.cancel().catch(() => undefined);
    reader?.releaseLock();
  }
}
export function streamOperationError(
  status: number,
  code: number,
  aiRequestId: string | null,
): ApiError {
  const error = new ApiError(
    status,
    code,
    status === 409
      ? '资料、会话或生成条件已变化，请刷新后重试。'
      : '本次回答未完成，请回查会话后重试。',
  );
  if (status === 403) auth?.denied(error, context().tenantId);
  if (status === 401) auth?.expired();
  // Keep request IDs available to callers without treating upstream auth failures as login failures.
  return aiRequestId ? Object.assign(error, { aiRequestId }) : error;
}
/** Only explicit GET/HEAD reads may refresh and replay, once. Writes never enter this helper. */
export async function readApi<T>(
  operation: () => Promise<ApiResult>,
  schema: z.ZodType<T>,
): Promise<T> {
  return expectApi(await readRawApi(operation), schema);
}
/** Authenticated GET/HEAD including files; no retry is attempted after a body stream starts. */
export async function readRawApi(operation: () => Promise<ApiResult>): Promise<ApiResult> {
  const initial = context();
  try {
    let result = await operation();
    const sent = responseContexts.get(result.response);
    if (initial.scopeVersion !== context().scopeVersion || sent?.signal.aborted) stale();
    if (result.response.status === 401 && auth && sent && ['GET', 'HEAD'].includes(sent.method)) {
      if (context().token === initial.token) await auth.refresh();
      if (initial.scopeVersion !== context().scopeVersion || sent.signal.aborted) stale();
      result = await operation();
      if (
        initial.scopeVersion !== context().scopeVersion ||
        responseContexts.get(result.response)?.signal.aborted
      )
        stale();
    }
    if (result.response.status === 401 && auth) auth.expired();
    assertResponseScope(result.response);
    return result;
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw networkError(error);
  }
}
