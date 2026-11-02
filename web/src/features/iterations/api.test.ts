/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unnecessary-type-assertion -- vi.fn 无法精确类型化 openapi-fetch 的泛型方法签名；mock 值均为本文件内联字面量。 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as api from './api';
import {
  burndownFixture,
  closePreviewFixture,
  iterationA,
  iterationDetailFixture,
  projectA,
  tenantA,
} from './iteration-fixtures.test-support';

function envelope(data: unknown) {
  return { code: 0, data, message: 'OK', success: true, requestId: 'test' };
}
function okResponse(status = 200) {
  return { ok: true, status } as Response;
}
afterEach(() => {
  vi.restoreAllMocks();
});
describe('iterations api', () => {
  it('lists iterations with status/code filters and offset pagination', async () => {
    const mod = await import('@/lib/api/client');
    const GET = vi.fn(mod.apiClient.GET).mockResolvedValue({
      response: okResponse(),
      data: envelope({ items: [iterationDetailFixture()], total: 1, offset: 20, limit: 20 }),
    } as never);
    vi.spyOn(mod.apiClient, 'GET').mockImplementation(GET);
    const page = await api.listIterations(
      tenantA,
      projectA,
      { status: 'active', code: 'FLOW-I-1' },
      20,
      20,
      new AbortController().signal,
    );
    expect(page.items[0]?.name).toBe('迭代一');
    expect(GET).toHaveBeenCalledWith(
      '/api/tenants/{tenantId}/projects/{projectId}/iterations',
      expect.objectContaining({
        params: expect.objectContaining({
          query: { offset: 20, limit: 20, status: 'active', code: 'FLOW-I-1' },
        }),
      }),
    );
  });
  it('normalizes create payloads and carries the idempotency key', async () => {
    const mod = await import('@/lib/api/client');
    const POST = vi.fn(mod.apiClient.POST).mockResolvedValue({
      response: okResponse(201),
      data: envelope(iterationDetailFixture({ name: 'Sprint 12' })),
    } as never);
    vi.spyOn(mod.apiClient, 'POST').mockImplementation(POST);
    const created = await api.createIteration(
      tenantA,
      projectA,
      {
        name: ' Sprint 12 ',
        goalMd: '   ',
        plannedStartDate: '2026-11-01',
        plannedEndDate: '2026-11-30',
      },
      'key-1',
    );
    expect(created.name).toBe('Sprint 12');
    expect(POST).toHaveBeenCalledWith(
      '/api/tenants/{tenantId}/projects/{projectId}/iterations',
      expect.objectContaining({
        params: expect.objectContaining({
          header: { 'Idempotency-Key': 'key-1', 'idempotency-key': 'key-1' },
        }),
        body: {
          name: 'Sprint 12',
          goalMd: null,
          plannedStartDate: '2026-11-01',
          plannedEndDate: '2026-11-30',
        },
      }),
    );
  });
  it('sends version, summary hash and carry-over confirmation on close', async () => {
    const mod = await import('@/lib/api/client');
    const POST = vi.fn(mod.apiClient.POST).mockResolvedValue({
      response: okResponse(),
      data: envelope({
        ...iterationDetailFixture({
          status: 'completed',
          actualEndedAt: '2026-10-29T03:00:00Z',
        }),
        closeSnapshotId: '00000000-0000-4000-8000-000000000090',
      }),
    } as never);
    vi.spyOn(mod.apiClient, 'POST').mockImplementation(POST);
    await api.closeIteration(
      tenantA,
      projectA,
      iterationA,
      { version: 3, summaryHash: 'a'.repeat(64) },
      'key-2',
    );
    expect(POST).toHaveBeenCalledWith(
      '/api/tenants/{tenantId}/projects/{projectId}/iterations/{id}/close',
      expect.objectContaining({
        body: { version: 3, summaryHash: 'a'.repeat(64), confirmCarryOver: true },
      }),
    );
  });
  it('sends the version query and idempotency key on deletion', async () => {
    const mod = await import('@/lib/api/client');
    const DELETE = vi
      .fn(mod.apiClient.DELETE)
      .mockResolvedValue({ response: { ok: true, status: 204 } as Response } as never);
    vi.spyOn(mod.apiClient, 'DELETE').mockImplementation(DELETE);
    await api.deleteIteration(tenantA, projectA, iterationA, 0, 'key-3');
    expect(DELETE).toHaveBeenCalledWith(
      '/api/tenants/{tenantId}/projects/{projectId}/iterations/{id}',
      expect.objectContaining({
        params: expect.objectContaining({
          query: { version: 0 },
          header: { 'Idempotency-Key': 'key-3', 'idempotency-key': 'key-3' },
        }),
      }),
    );
  });
  it('loads the close preview, burndown and validates shapes', async () => {
    const mod = await import('@/lib/api/client');
    const GET = vi.fn(mod.apiClient.GET).mockImplementation(((path: string) => {
      if (path.endsWith('/close-preview'))
        return Promise.resolve({
          response: okResponse(),
          data: envelope(closePreviewFixture()),
        } as never);
      return Promise.resolve({
        response: okResponse(),
        data: envelope(burndownFixture()),
      } as never);
    }) as typeof mod.apiClient.GET);
    vi.spyOn(mod.apiClient, 'GET').mockImplementation(GET);
    const preview = await api.previewIterationClose(
      tenantA,
      projectA,
      iterationA,
      new AbortController().signal,
    );
    expect(preview.summary.remainingCount).toBe(2);
    const burndown = await api.getIterationBurndown(
      tenantA,
      projectA,
      iterationA,
      new AbortController().signal,
    );
    expect(burndown.unit).toBe('tasks');
    expect(burndown.points).toHaveLength(4);
  });
});

it('accepts summary-less responses from every iteration write endpoint', async () => {
  const mod = await import('@/lib/api/client');
  const response = { ...iterationDetailFixture(), summary: undefined };
  const ok = { response: okResponse(), data: envelope(response) };
  vi.spyOn(mod.apiClient, 'POST').mockResolvedValue(ok as never);
  vi.spyOn(mod.apiClient, 'PATCH').mockResolvedValue(ok as never);
  const form = {
    name: 'Sprint',
    goalMd: '',
    plannedStartDate: '2026-11-01',
    plannedEndDate: '2026-11-07',
  };
  expect((await api.createIteration(tenantA, projectA, form, 'create')).summary).toBeNull();
  expect((await api.updateIteration(tenantA, projectA, iterationA, form, 0)).summary).toBeNull();
  expect((await api.startIteration(tenantA, projectA, iterationA, 0, 'start')).summary).toBeNull();
  expect(
    (await api.reopenIteration(tenantA, projectA, iterationA, 0, 'reopen')).summary,
  ).toBeNull();
  expect((await api.attachIterationFiles(tenantA, projectA, iterationA, [], 0)).summary).toBeNull();
  vi.spyOn(mod.apiClient, 'POST').mockResolvedValue({
    response: okResponse(),
    data: envelope({ ...response, closeSnapshotId: iterationA }),
  } as never);
  expect(
    (
      await api.closeIteration(
        tenantA,
        projectA,
        iterationA,
        { version: 0, summaryHash: 'a'.repeat(64) },
        'close',
      )
    ).summary,
  ).toBeNull();
});
