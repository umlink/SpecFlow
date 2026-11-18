/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unnecessary-type-assertion -- vi.fn 无法精确类型化 openapi-fetch 的泛型方法签名；mock 值均为本文件内联字面量。 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as api from './api';
import {
  burndownFixture,
  releasePreviewFixture,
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
      { status: 'in_development', code: 'FLOW-I-1' },
      20,
      20,
      new AbortController().signal,
    );
    expect(page.items[0]?.name).toBe('迭代一');
    expect(GET).toHaveBeenCalledWith(
      '/api/tenants/{tenantId}/projects/{projectId}/iterations',
      expect.objectContaining({
        params: expect.objectContaining({
          query: { offset: 20, limit: 20, status: 'in_development', code: 'FLOW-I-1' },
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
  it('sends version, risk hash and confirmation when publishing', async () => {
    const mod = await import('@/lib/api/client');
    const POST = vi.fn(mod.apiClient.POST).mockResolvedValue({
      response: okResponse(),
      data: envelope({
        ...iterationDetailFixture({
          status: 'published',
          actualEndedAt: '2026-10-29T03:00:00Z',
        }),
      }),
    } as never);
    vi.spyOn(mod.apiClient, 'POST').mockImplementation(POST);
    await api.transitionIteration(
      tenantA,
      projectA,
      iterationA,
      {
        version: 3,
        to: 'published',
        riskHash: 'a'.repeat(64),
        confirmRisk: true,
        reasonMd: 'Accepted',
      },
      'key-2',
    );
    expect(POST).toHaveBeenCalledWith(
      '/api/tenants/{tenantId}/projects/{projectId}/iterations/{id}/transition',
      expect.objectContaining({
        body: {
          version: 3,
          to: 'published',
          riskHash: 'a'.repeat(64),
          confirmRisk: true,
          reasonMd: 'Accepted',
        },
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
  it('loads the release preview, burndown and validates shapes', async () => {
    const mod = await import('@/lib/api/client');
    const GET = vi.fn(mod.apiClient.GET).mockImplementation(((path: string) => {
      if (path.endsWith('/release-preview'))
        return Promise.resolve({
          response: okResponse(),
          data: envelope(releasePreviewFixture()),
        } as never);
      return Promise.resolve({
        response: okResponse(),
        data: envelope(burndownFixture()),
      } as never);
    }) as typeof mod.apiClient.GET);
    vi.spyOn(mod.apiClient, 'GET').mockImplementation(GET);
    const preview = await api.previewIterationRelease(
      tenantA,
      projectA,
      iterationA,
      new AbortController().signal,
    );
    expect(preview.risks.tasks).toHaveLength(1);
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
  expect(
    (
      await api.transitionIteration(
        tenantA,
        projectA,
        iterationA,
        { version: 0, to: 'in_testing' },
        'phase',
      )
    ).summary,
  ).toBeNull();
});
