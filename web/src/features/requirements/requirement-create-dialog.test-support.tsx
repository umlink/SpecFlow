import { vi } from 'vitest';
import { z } from 'zod';
import { createElement, useSyncExternalStore, type ComponentProps, type ReactNode } from 'react';
import { render, fireEvent, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { CreateRequirementDialog } from './requirement-create-dialog';
import type { RequirementDetail } from './schemas';
import { configureApiAuth } from '@/lib/api/client';
import { UnsavedNavigationProvider } from '@/hooks/use-unsaved-navigation';

const identity = vi.hoisted(
  (): {
    userId: string;
    tenantId: string;
    status: 'authenticated' | 'initializing' | 'anonymous';
    revision: number;
    listeners: Set<() => void>;
  } => ({
    userId: '',
    tenantId: '',
    status: 'authenticated',
    revision: 0,
    listeners: new Set(),
  }),
);
function publishIdentity() {
  identity.revision++;
  identity.listeners.forEach((listener) => listener());
}
export function setIdentity(userId: string, tenant = tenantId) {
  identity.userId = userId;
  identity.tenantId = tenant;
  identity.status = 'authenticated';
  publishIdentity();
}
vi.mock('@/lib/auth/session', () => {
  const snapshot = () => ({
    user: identity.status === 'anonymous' ? null : { id: identity.userId },
    tenantId: identity.tenantId,
    status: identity.status,
  });
  return {
    useSession: () => {
      useSyncExternalStore(
        (listener) => {
          identity.listeners.add(listener);
          return () => {
            identity.listeners.delete(listener);
          };
        },
        () => identity.revision,
      );
      return snapshot();
    },
    getSessionSnapshot: snapshot,
  };
});
// Authentication/access and unrelated media/editor are adapters; component, RHF,
// selectors, query, API, client, validation and numeric wire errors remain real.
vi.mock('@/features/projects', async () => ({
  ...(await import('@/features/projects/queries')),
  useProjectAccess: () => ({ canWrite: true }),
  priorityLabels: { P2: '普通' },
  requirementStatusLabels: { draft: '草案' },
}));
vi.mock('@/features/work-items/attachment-media', () => ({
  WorkItemAttachmentMedia: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@/components/business/markdown-editor', () => ({
  MarkdownEditor: ({
    value,
    disabled,
    onChange,
    ariaLabel,
  }: ComponentProps<typeof import('@/components/business/markdown-editor').MarkdownEditor>) =>
    createElement('textarea', {
      'aria-label': ariaLabel,
      value,
      disabled,
      onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => {
        const text = event.target.value;
        onChange(text, {
          version: 1,
          content: {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
          },
        });
      },
    }),
}));

export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const tenantId = uuid(1),
  projectId = uuid(2);
let actor = 10000;
const now = '2026-11-19T00:00:00Z';
export const envelope = (data: unknown, status = 200) =>
  Response.json(
    { code: 0, data, success: true, message: 'ok', requestId: 'create-test' },
    { status },
  );
export const failure = (status: number, code: number, message: string) =>
  Response.json(
    { code, success: false, data: null, message, requestId: 'create-test' },
    { status },
  );
export function installServer(
  options: {
    mode?: 'network' | '500' | 'invalid' | 'malformed' | '401';
    members?: number;
    published?: number;
    trailingOpen?: boolean;
    rejectWrite?: (attempt: number) => Response | undefined;
    readFailure?: boolean;
    gate?: Promise<void>;
    refreshGate?: Promise<void>;
  } = {},
) {
  setIdentity(uuid(actor++));
  const userId = identity.userId;
  const rows: Record<string, unknown>[] = [];
  const map = new Map<string, { hash: string; result: Record<string, unknown> }>();
  const writes: { key: string; body: Record<string, unknown> }[] = [];
  const reads: URL[] = [];
  let first = true,
    failRead = options.readFailure;
  const members = Array.from({ length: options.members ?? 0 }, (_, n) => ({
    id: uuid(1000 + n),
    userId: uuid(2000 + n),
    displayName: `成员${n + 1}`,
    role: 'member',
    status: 'active',
    joinedAt: now,
  }));
  const iterations = Array.from(
    { length: (options.published ?? 0) + Number(!!options.trailingOpen) },
    (_, n) => ({
      id: uuid(3000 + n),
      code: `I${n + 1}`,
      name: `迭代${n + 1}`,
      status: n < (options.published ?? 0) ? 'published' : 'not_started',
      plannedStartDate: '2026-11-19',
      plannedEndDate: '2026-11-20',
      actualStartedAt: null,
      actualEndedAt: null,
      version: 0,
      currentExecution: null,
      requirementCount: 0,
      taskCount: 0,
    }),
  );
  let token = 'before';
  const refresh = vi.fn(async () => {
    token = 'after';
    if (options.refreshGate) {
      // The real session publishes this phase while re-reading /me after refresh.
      identity.status = 'initializing';
      publishIdentity();
      await options.refreshGate;
      identity.status = 'authenticated';
      publishIdentity();
    }
  });
  const expired = vi.fn(() => {
    identity.status = 'anonymous';
    publishIdentity();
  });
  configureApiAuth({
    context: () => ({ token, scopeVersion: 0, tenantId: identity.tenantId }),
    refresh,
    expired,
    denied: vi.fn(),
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url);
      if (request.method === 'GET') {
        reads.push(url);
        if (failRead) {
          failRead = false;
          return failure(500, 1017, '读取失败');
        }
        const data = url.pathname.endsWith('/member-candidates') ? members : iterations;
        const q = url.searchParams.get('q') ?? '';
        const filtered = data.filter((item) =>
          ('displayName' in item ? item.displayName : item.name).includes(q),
        );
        const offset = Number(url.searchParams.get('offset') ?? 0),
          limit = Number(url.searchParams.get('limit') ?? 100);
        return envelope({
          items: filtered.slice(offset, offset + limit),
          total: filtered.length,
          offset,
          limit,
        });
      }
      const key = request.headers.get('idempotency-key') ?? '';
      // Test-only wire boundary; fixtures generate this JSON from the real API.
      const body = z.record(z.string(), z.unknown()).parse(await request.json());
      writes.push({ key, body });
      await options.gate;
      const rejection = options.rejectWrite?.(writes.length);
      if (rejection) return rejection;
      if (options.mode === '401' && first) {
        first = false;
        return failure(401, 1002, '认证过期');
      }
      const hash = JSON.stringify(body);
      const existing = map.get(key);
      if (existing)
        return existing.hash === hash
          ? envelope(existing.result)
          : failure(409, 1009, '同键请求体冲突');
      const result = {
        id: uuid(4000 + rows.length),
        projectId,
        title: body.title,
        code: `R${rows.length + 1}`,
        priority: body.priority,
        status: 'draft',
        assignee: null,
        iterationId: body.iterationId,
        version: 0,
        createdBy: { id: uuid(3), displayName: '创建者' },
        createdAt: now,
        updatedAt: now,
        documents: {},
        descriptionMd: body.descriptionMd,
        acceptanceCriteriaMd: body.acceptanceCriteriaMd,
      };
      rows.push(result);
      map.set(key, { hash, result }); // Commit BEFORE losing/corrupting response.
      if (first) {
        first = false;
        switch (options.mode) {
          case 'network':
            throw new TypeError('response lost after commit');
          case '500':
            return failure(500, 1017, '提交后网关异常');
          case 'invalid':
            return envelope({ id: result.id });
          case 'malformed':
            return new Response('{broken', {
              status: 201,
              headers: { 'Content-Type': 'application/json' },
            });
        }
      }
      return envelope(result, 201);
    }),
  );
  return { rows, map, writes, reads, refresh, expired, userId };
}
export async function openCreate(
  options: { project?: string; tenant?: string; navigateOnCreated?: boolean; fill?: boolean } = {},
) {
  const onCreated = vi.fn<(requirement: RequirementDetail) => void>(() => {
    if (options.navigateOnCreated) void router.navigate('/created');
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const router = createMemoryRouter([
    { path: '/away', element: createElement('p', null, '其他页面') },
    {
      path: '*',
      element: createElement(
        QueryClientProvider,
        { client },
        createElement(
          UnsavedNavigationProvider,
          null,
          createElement(CreateRequirementDialog, {
            tenantId: options.tenant ?? tenantId,
            projectId: options.project ?? projectId,
            onCreated,
          }),
        ),
      ),
    },
  ]);
  const view = render(createElement(RouterProvider, { router }));
  fireEvent.click(screen.getByRole('button', { name: '新建需求' }));
  const title = await screen.findByLabelText('标题');
  if (options.fill !== false) fireEvent.change(title, { target: { value: '原始创建' } });
  return { onCreated, client, view, router };
}
export const submit = () => fireEvent.click(screen.getByRole('button', { name: '创建需求' }));
export const recover = () =>
  fireEvent.click(screen.getByRole('button', { name: '重试原请求/找回结果' }));
