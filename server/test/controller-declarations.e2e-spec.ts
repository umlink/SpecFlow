import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Readable } from 'node:stream';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { createOpenApiDocument } from '../src/bootstrap/openapi.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import type { Actor } from '../src/modules/identity/actor.js';
import { WorkspaceService } from '../src/modules/workspace/workspace.service.js';
import { NotificationReadsService } from '../src/modules/notifications/notification-reads.service.js';
import { ExportsService } from '../src/modules/exports/exports.service.js';
import { XLSX_MIME } from '../src/modules/exports/xlsx.js';
import { problemSchema, successEnvelopeSchema } from '../src/common/dto/problem.dto.js';
import { tenantSummarySchema } from '../src/modules/identity/dto/auth.dto.js';
import { errorCodeNumbers } from '../src/common/errors/error-code-numbers.js';
import { z } from 'zod';

const tid = '01900000-0000-7000-8000-000000000001';
const pid = '01900000-0000-7000-8000-000000000002';
const rid = '01900000-0000-7000-8000-000000000003';
const actor: Actor = {
  userId: rid,
  sessionId: rid,
  tokenVersion: 0,
  tenantId: tid,
  platformRole: 'none',
};
const headers = { authorization: 'Bearer fixture', 'idempotency-key': 'fixture-key' };
const tenant = {
  id: tid,
  name: 'Fixture',
  status: 'active',
  role: 'owner',
  membershipStatus: 'active',
  version: 0,
};
const workspace = { myTenants: vi.fn(() => Promise.resolve([tenant])) };
const notifications = {
  unreadCount: vi.fn(() => Promise.resolve({ count: 2 })),
  read: vi.fn(() => Promise.resolve()),
};
const bytes = Buffer.from([0x50, 0x4b, 3, 4, 0, 255]);
const exports = { open: vi.fn(() => Promise.resolve(Readable.from([bytes]))) };

// Actual controllers and global HTTP pipeline; only identity lookup/business results are stubbed.
// MySQL authorization, persistence and full stream behavior are covered by integration suites.
describe('controller rollout protocol regressions', () => {
  let app: NestFastifyApplication;
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AuthService)
      .useValue({ authenticate: () => Promise.resolve(actor) })
      .overrideProvider(WorkspaceService)
      .useValue(workspace)
      .overrideProvider(NotificationReadsService)
      .useValue(notifications)
      .overrideProvider(ExportsService)
      .useValue(exports)
      .compile();
    app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
      logger: false,
    });
    await setupApp(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterAll(async () => {
    await app?.close();
  });

  it('requires authentication before path/body validation on every bearer-only operation', async () => {
    const document = createOpenApiDocument(app);
    let checked = 0;
    for (const [path, item] of Object.entries(document.paths)) {
      for (const method of ['get', 'post', 'patch', 'put', 'delete'] as const) {
        const operation = item?.[method];
        if (!operation?.security?.some((security) => 'bearer' in security)) continue;
        // Cookie-write routes intentionally check Origin/CSRF in Fastify before guards.
        if (operation.parameters?.some((p) => !('$ref' in p) && p.name === 'Origin')) continue;
        const response = await app.inject({
          method,
          url: path.replace(/\{[^}]+\}/g, 'invalid'),
          ...(['post', 'patch', 'put'].includes(method) ? { payload: {} } : {}),
        });
        expect(response.statusCode, operation.operationId).toBe(401);
        expect(problemSchema.parse(response.json<unknown>()).code).toBe(
          errorCodeNumbers.AUTH_REQUIRED,
        );
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(130);
  });

  it('serializes the top-level tenant array item by item and wraps the array once', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/me/tenants', headers });
    expect(response.statusCode).toBe(200);
    expect(
      successEnvelopeSchema(z.array(tenantSummarySchema)).parse(response.json<unknown>()).data,
    ).toEqual([tenant]);
    expect(workspace.myTenants).toHaveBeenCalledWith(actor);
  });

  it('keeps generic UUID routes accepting v4, Nil and mixed-case Max without normalization', async () => {
    for (const tenantId of [
      'abcdef01-abcd-4abc-8abc-abcdef012345',
      '00000000-0000-0000-0000-000000000000',
      'fFfFfFfF-fFfF-fFfF-fFfF-fFfFfFfFfFfF',
    ]) {
      const response = await app.inject({
        method: 'GET',
        url: `/api/tenants/${tenantId}/notifications/unread-count`,
        headers,
      });
      expect(response.statusCode).toBe(200);
      expect(notifications.unreadCount).toHaveBeenLastCalledWith(actor, tenantId);
    }
    const invalid = await app.inject({
      method: 'GET',
      url: '/api/tenants/invalid/notifications/unread-count',
      headers,
    });
    expect(invalid.statusCode).toBe(400);
    expect(problemSchema.parse(invalid.json<unknown>()).code).toBe(
      errorCodeNumbers.FIELD_VALIDATION,
    );
    expect(notifications.unreadCount).toHaveBeenCalledTimes(3);
  });

  it('keeps 204 actions empty while forwarding the complete scope', async () => {
    const response = await app.inject({
      method: 'POST',
      url: `/api/tenants/${tid}/notifications/${rid}/read`,
      headers,
    });
    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    expect(notifications.read).toHaveBeenCalledWith(actor, tid, rid);
  });

  it('keeps binary exports and protective headers outside JSON serialization', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/api/tenants/${tid}/projects/${pid}/exports/tasks.xlsx`,
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe(XLSX_MIME);
    expect(response.headers['content-disposition']).toContain('attachment');
    expect(response.headers['x-export-max-bytes']).toBe('5242880');
    expect(response.headers['x-export-consistency']).toBe('live-batched');
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.rawPayload).toEqual(bytes);
    expect(exports.open).toHaveBeenCalledWith(actor, tid, pid, {
      kind: 'tasks',
      query: { limit: 100 },
    });
  });
});
