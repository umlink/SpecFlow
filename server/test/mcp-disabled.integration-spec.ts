import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { rawJson } from './support/envelope.js';
import { DeveloperTokensService } from '../src/modules/developer-access/developer-tokens.service.js';
import { sessionResponse } from '../src/modules/developer-access/developer-rest.dto.js';
let f: ScopedFixture, pat: string;
beforeAll(async () => {
  f = await scopedFixture();
  await f.db.tenantSettings.update({
    where: { tenantId: f.tenantId },
    data: { developerAccessEnabled: true },
  });
  pat = (
    await f.app.get(DeveloperTokensService).create(f.member, f.tenantId, { name: 'SpecFlow only' })
  ).token;
});
afterAll(async () => {
  if (f) {
    await f.db.personalAccessTokens.deleteMany({ where: { tenantId: f.tenantId } });
    await f.cleanup();
  }
});
describe('MCP disabled in the default application', () => {
  it('rejects requests before PAT authentication even with the organization enabled', async () => {
    const auth = vi.spyOn(f.app.get(DeveloperTokensService), 'authenticate');
    try {
      for (const method of ['GET', 'POST', 'DELETE', 'PUT', 'PATCH'] as const) {
        const response = await f.app.inject({
          method,
          url: '/api/mcp',
          headers: { authorization: 'Bearer ' + pat },
          ...(method === 'POST'
            ? { payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' } }
            : {}),
        });
        expect(response.statusCode, response.body).toBe(410);
        expect(response.json<unknown>()).toEqual({
          code: 'MCP_DISABLED',
          message: 'MCP service is disabled. Use the SpecFlow REST Skill.',
        });
        expect(response.headers['cache-control']).toBe('no-store');
      }
      const anonymous = await f.app.inject({ method: 'POST', url: '/api/mcp', payload: {} });
      expect(anonymous.statusCode).toBe(410);
      expect(auth).not.toHaveBeenCalled();
    } finally {
      auth.mockRestore();
    }
  });
  it('keeps the PAT exchange and SpecFlow context REST available', async () => {
    const session = await f.app.inject({
      method: 'POST',
      url: '/api/developer/token',
      headers: { authorization: 'Bearer ' + pat },
      payload: {},
    });
    expect(session.statusCode, session.body).toBe(200);
    const access = z.object({ data: sessionResponse }).parse(rawJson<unknown>(session))
      .data.accessToken;
    const context = await f.app.inject({
      method: 'POST',
      url: '/api/developer/context',
      headers: { authorization: 'Bearer ' + access },
      payload: {},
    });
    expect(context.statusCode, context.body).toBe(200);
    expect(context.json<{ tenant: { id: string } }>().tenant.id).toBe(f.tenantId);
  });
});
