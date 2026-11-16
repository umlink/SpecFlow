/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unnecessary-type-assertion -- vi.fn 无法精确类型化 openapi-fetch 的泛型方法签名；mock 值均为本文件内联字面量。 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as api from './api';
import {
  iterationA,
  projectA,
  requirementA,
  requirementDetailFixture,
  tenantA,
} from './requirement-fixtures.test-support';

function envelope(data: unknown) {
  return { code: 0, data, message: 'OK', success: true, requestId: 'test' };
}
function okResponse(status = 200) {
  return { ok: true, status } as Response;
}
afterEach(() => {
  vi.restoreAllMocks();
});
describe('requirements api', () => {
  it('accepts a sparse field update result without requiring full requirement details', async () => {
    const mod = await import('@/lib/api/client');
    const result = {
      id: requirementA,
      version: 4,
      updatedAt: '2026-11-16T00:00:00.000Z',
      priority: 'P0',
    };
    vi.spyOn(mod.apiClient, 'PATCH').mockResolvedValue({
      response: okResponse(),
      data: envelope(result),
    } as never);
    expect(
      await api.updateRequirementFields(tenantA, projectA, requirementA, { priority: 'P0' }, 3),
    ).toEqual(result);
  });
  it('sends only the selected content field and its rich document on a partial update', async () => {
    const mod = await import('@/lib/api/client');
    const PATCH = vi.fn(mod.apiClient.PATCH).mockResolvedValue({
      response: okResponse(),
      data: envelope(requirementDetailFixture()),
    } as never);
    vi.spyOn(mod.apiClient, 'PATCH').mockImplementation(PATCH);
    const documents = {
      descriptionMd: { version: 1 as const, content: { type: 'doc', content: [] } },
    };
    await api.updateRequirementFields(
      tenantA,
      projectA,
      requirementA,
      { descriptionMd: null, documents },
      3,
    );
    expect(PATCH).toHaveBeenCalledWith(
      '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}',
      {
        params: { path: { tenantId: tenantA, projectId: projectA, id: requirementA } },
        body: { version: 3, descriptionMd: null, documents },
      },
    );
  });
  it('serializes the unassigned filter for both lists and Excel exports', () => {
    expect(
      api.requirementFilterQuery({
        unassigned: true,
        assigneeId: '00000000-0000-4000-8000-000000000003',
      }),
    ).toEqual({ unassigned: 'true' });
  });

  it('lists requirements with filters and validates the page shape', async () => {
    const mod = await import('@/lib/api/client');
    const GET = vi.fn(mod.apiClient.GET).mockResolvedValue({
      response: okResponse(),
      data: envelope({
        items: [requirementDetailFixture()],
        total: 1,
        pageInfo: { nextCursor: 'next', hasMore: true },
      }),
    } as never);
    vi.spyOn(mod.apiClient, 'GET').mockImplementation(GET);
    const page = await api.listRequirements(
      tenantA,
      projectA,
      { q: '  登录  ', status: 'confirmed', priority: 'P1', unplanned: false },
      'cursor-1',
      30,
      new AbortController().signal,
    );
    expect(page.items).toHaveLength(1);
    expect(page.pageInfo.hasMore).toBe(true);
    expect(GET).toHaveBeenCalledWith(
      '/api/tenants/{tenantId}/projects/{projectId}/requirements',
      expect.objectContaining({
        params: expect.objectContaining({
          query: { q: '登录', limit: 30, cursor: 'cursor-1', status: 'confirmed', priority: 'P1' },
        }),
      }),
    );
  });
  it('normalizes create payloads and carries the idempotency key', async () => {
    const mod = await import('@/lib/api/client');
    const POST = vi.fn(mod.apiClient.POST).mockResolvedValue({
      response: okResponse(201),
      data: envelope(requirementDetailFixture()),
    } as never);
    vi.spyOn(mod.apiClient, 'POST').mockImplementation(POST);
    const created = await api.createRequirement(
      tenantA,
      projectA,
      {
        title: ' 统一登录体验 ',
        descriptionMd: '   ',
        acceptanceCriteriaMd: '- 合法账号可以登录',
        priority: 'P1',
        assigneeId: '',
        iterationId: iterationA,
      },
      'key-1',
    );
    expect(created.title).toBe('统一登录体验');
    expect(POST).toHaveBeenCalledWith(
      '/api/tenants/{tenantId}/projects/{projectId}/requirements',
      expect.objectContaining({
        params: expect.objectContaining({
          header: { 'Idempotency-Key': 'key-1', 'idempotency-key': 'key-1' },
        }),
        body: expect.objectContaining({
          title: '统一登录体验',
          descriptionMd: null,
          acceptanceCriteriaMd: '- 合法账号可以登录',
          assigneeId: null,
          iterationId: iterationA,
        }),
      }),
    );
  });
  it('sends the version query and idempotency key on requirement deletion', async () => {
    const mod = await import('@/lib/api/client');
    const DELETE = vi
      .fn(mod.apiClient.DELETE)
      .mockResolvedValue({ response: { ok: true, status: 204 } as Response } as never);
    vi.spyOn(mod.apiClient, 'DELETE').mockImplementation(DELETE);
    await api.deleteRequirement(tenantA, projectA, requirementA, 3, 'key-9');
    expect(DELETE).toHaveBeenCalledWith(
      '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}',
      expect.objectContaining({
        params: expect.objectContaining({
          query: { version: 3 },
          header: { 'Idempotency-Key': 'key-9', 'idempotency-key': 'key-9' },
        }),
      }),
    );
  });
});
