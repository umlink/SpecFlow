/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unnecessary-type-assertion -- vi.fn 无法精确类型化 openapi-fetch 的泛型方法签名；mock 值均为本文件内联字面量。 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as api from './api';
import { projectA, taskA, taskDetailFixture, tenantA } from './task-fixtures.test-support';

function envelope(data: unknown) {
  return { code: 0, data, message: 'OK', success: true, requestId: 'test' };
}
function okResponse(status = 200) {
  return { ok: true, status } as Response;
}
afterEach(() => {
  vi.restoreAllMocks();
});
describe('tasks api', () => {
  it('sends only the changed title and accepts a minimal write result', async () => {
    const mod = await import('@/lib/api/client');
    const updated = { id: taskA, version: 1, updatedAt: '2026-11-16T05:00:00Z', title: '新标题' };
    const PATCH = vi
      .fn(mod.apiClient.PATCH)
      .mockResolvedValue({ response: okResponse(), data: envelope(updated) } as never);
    vi.spyOn(mod.apiClient, 'PATCH').mockImplementation(PATCH);
    const previous = { title: '旧标题', descriptionMd: '没有变化的长正文' };
    await expect(
      api.updateTask(tenantA, projectA, taskA, { ...previous, title: ' 新标题 ' }, 0, previous),
    ).resolves.toEqual(updated);
    expect(PATCH).toHaveBeenCalledWith(
      '/api/tenants/{tenantId}/projects/{projectId}/tasks/{id}',
      expect.objectContaining({ body: { version: 0, title: '新标题' } }),
    );
  });
  it('lists tasks with filters and validates the page shape', async () => {
    const mod = await import('@/lib/api/client');
    const GET = vi.fn(mod.apiClient.GET).mockResolvedValue({
      response: okResponse(),
      data: envelope({
        items: [taskDetailFixture()],
        total: 1,
        pageInfo: { nextCursor: 'next', hasMore: true },
      }),
    } as never);
    vi.spyOn(mod.apiClient, 'GET').mockImplementation(GET);
    const page = await api.listTasks(
      tenantA,
      projectA,
      { status: 'todo', priority: 'P1', unplanned: false },
      'cursor-1',
      30,
      new AbortController().signal,
    );
    expect(page.items).toHaveLength(1);
    expect(page.pageInfo.hasMore).toBe(true);
    expect(GET).toHaveBeenCalledWith(
      '/api/tenants/{tenantId}/projects/{projectId}/tasks',
      expect.objectContaining({
        params: expect.objectContaining({
          query: { limit: 30, cursor: 'cursor-1', status: 'todo', priority: 'P1' },
        }),
      }),
    );
  });
  it('sends unlinked instead of a requirement id for the no-requirement filter', async () => {
    const mod = await import('@/lib/api/client');
    const GET = vi.fn(mod.apiClient.GET).mockResolvedValue({
      response: okResponse(),
      data: envelope({ items: [], total: 0, pageInfo: { nextCursor: null, hasMore: false } }),
    } as never);
    vi.spyOn(mod.apiClient, 'GET').mockImplementation(GET);
    await api.listTasks(
      tenantA,
      projectA,
      { unlinked: true },
      null,
      30,
      new AbortController().signal,
    );
    expect(GET).toHaveBeenCalledWith(
      '/api/tenants/{tenantId}/projects/{projectId}/tasks',
      expect.objectContaining({
        params: expect.objectContaining({ query: { limit: 30, unlinked: 'true' } }),
      }),
    );
  });
  it.each([
    { requirementId: '00000000-0000-4000-8000-000000000040', parentTaskId: undefined },
    { requirementId: '', parentTaskId: undefined },
    { requirementId: '', parentTaskId: taskA },
  ])(
    'omits the iteration when creating with $requirementId and parent $parentTaskId',
    async ({ requirementId, parentTaskId }) => {
      const mod = await import('@/lib/api/client');
      const POST = vi.fn(mod.apiClient.POST).mockResolvedValue({
        response: okResponse(201),
        data: envelope(taskDetailFixture()),
      } as never);
      vi.spyOn(mod.apiClient, 'POST').mockImplementation(POST);
      await api.createTask(
        tenantA,
        projectA,
        {
          title: ' 实现登录表单校验 ',
          descriptionMd: '   ',
          priority: 'P1',
          assigneeId: '',
          requirementId,
          estimateHours: '',
          dueDate: '',
        },
        'key-1',
        parentTaskId,
      );
      expect(POST).toHaveBeenCalledWith(
        '/api/tenants/{tenantId}/projects/{projectId}/tasks',
        expect.objectContaining({
          params: expect.objectContaining({
            header: { 'Idempotency-Key': 'key-1', 'idempotency-key': 'key-1' },
          }),
          body: expect.objectContaining({
            title: '实现登录表单校验',
            descriptionMd: null,
            assigneeId: null,
            requirementId: requirementId || null,
            ...(parentTaskId ? { parentTaskId } : {}),
            estimateHours: null,
            dueDate: null,
          }),
        }),
      );
      const body = (
        POST.mock.calls[0] as unknown as [unknown, { body: Record<string, unknown> }]
      )[1].body;
      expect(body).not.toHaveProperty('iterationId');
    },
  );
  it('sends the blocked reason with the transition', async () => {
    const mod = await import('@/lib/api/client');
    const POST = vi.fn(mod.apiClient.POST).mockResolvedValue({
      response: okResponse(),
      data: envelope(taskDetailFixture({ status: 'blocked', blockedReason: '等待第三方接口' })),
    } as never);
    vi.spyOn(mod.apiClient, 'POST').mockImplementation(POST);
    await api.transitionTask(tenantA, projectA, taskA, 'blocked', 2, {
      blockedReason: '等待第三方接口',
      idempotencyKey: 'key-2',
    });
    expect(POST).toHaveBeenCalledWith(
      '/api/tenants/{tenantId}/projects/{projectId}/tasks/{id}/transition',
      expect.objectContaining({
        body: { version: 2, to: 'blocked', blockedReason: '等待第三方接口' },
      }),
    );
  });
  it('sends the version query and idempotency key on task deletion', async () => {
    const mod = await import('@/lib/api/client');
    const DELETE = vi
      .fn(mod.apiClient.DELETE)
      .mockResolvedValue({ response: { ok: true, status: 204 } as Response } as never);
    vi.spyOn(mod.apiClient, 'DELETE').mockImplementation(DELETE);
    await api.deleteTask(tenantA, projectA, taskA, 3, 'key-9');
    expect(DELETE).toHaveBeenCalledWith(
      '/api/tenants/{tenantId}/projects/{projectId}/tasks/{id}',
      expect.objectContaining({
        params: expect.objectContaining({
          query: { version: 3 },
          header: { 'Idempotency-Key': 'key-9', 'idempotency-key': 'key-9' },
        }),
      }),
    );
  });
  it('rejects a failed deletion without an envelope', async () => {
    const mod = await import('@/lib/api/client');
    const DELETE = vi.fn(mod.apiClient.DELETE).mockResolvedValue({
      response: { ok: false, status: 409 } as Response,
      data: envelope(null),
    } as never);
    vi.spyOn(mod.apiClient, 'DELETE').mockImplementation(DELETE);
    await expect(api.deleteTask(tenantA, projectA, taskA, 3, 'key-9')).rejects.toMatchObject({
      status: 409,
    });
  });
});
