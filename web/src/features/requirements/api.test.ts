/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unnecessary-type-assertion -- vi.fn 无法精确类型化 openapi-fetch 的泛型方法签名；mock 值均为本文件内联字面量。 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as api from './api';
import {
  iterationA,
  iterationOption,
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
      { status: 'confirmed', priority: 'P1', unplanned: false },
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
          query: { limit: 30, cursor: 'cursor-1', status: 'confirmed', priority: 'P1' },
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
          assigneeId: null,
          iterationId: iterationA,
        }),
      }),
    );
  });
  it('loads iteration options for pickers', async () => {
    const mod = await import('@/lib/api/client');
    const GET = vi.fn(mod.apiClient.GET).mockResolvedValue({
      response: okResponse(),
      data: envelope({ items: [iterationOption()], total: 1, offset: 0, limit: 100 }),
    } as never);
    vi.spyOn(mod.apiClient, 'GET').mockImplementation(GET);
    const iterations = await api.listProjectIterations(
      tenantA,
      projectA,
      new AbortController().signal,
    );
    expect(iterations.items[0]?.name).toBe('迭代一');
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
  it('lists requirement comments for a document scope', async () => {
    const mod = await import('@/lib/api/client');
    const GET = vi.fn(mod.apiClient.GET).mockResolvedValue({
      response: okResponse(),
      data: envelope({
        items: [
          {
            id: '00000000-0000-4000-8000-000000000060',
            projectId: projectA,
            documentType: 'requirement',
            documentId: requirementA,
            author: { id: '00000000-0000-4000-8000-000000000003', displayName: '林沐' },
            bodyMd: '正文',
            mentions: [],
            attachments: { mountIds: [] },
            version: 0,
            createdAt: '2026-10-29T01:00:00Z',
            updatedAt: '2026-10-29T01:00:00Z',
          },
        ],
        total: 1,
        pageInfo: { nextCursor: null, hasMore: false },
      }),
    } as never);
    vi.spyOn(mod.apiClient, 'GET').mockImplementation(GET);
    const comments = await api.listRequirementComments(
      tenantA,
      projectA,
      requirementA,
      null,
      new AbortController().signal,
    );
    expect(comments.items).toHaveLength(1);
    expect(GET).toHaveBeenCalledWith(
      '/api/tenants/{tenantId}/projects/{projectId}/comments',
      expect.objectContaining({
        params: expect.objectContaining({
          query: expect.objectContaining({ documentType: 'requirement', documentId: requirementA }),
        }),
      }),
    );
  });
});
