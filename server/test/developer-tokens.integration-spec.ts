import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { scopedFixture, type ScopedFixture } from './support/scoped-fixture.js';
import { DeveloperTokensService } from '../src/modules/developer-access/developer-tokens.service.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import type { Actor } from '../src/modules/identity/actor.js';

let f: ScopedFixture, other: ScopedFixture, tokens: DeveloperTokensService;
async function web(
  actor: Actor,
  method: 'GET' | 'POST' | 'DELETE',
  suffix = '',
  body?: object,
  tenantId = f.tenantId,
) {
  const jwt = await f.app.get(AuthService).issueAccess(actor, actor.tenantId);
  return f.app.inject({
    method,
    url: `/api/tenants/${tenantId}/developer-tokens${suffix}`,
    headers: { authorization: 'Bearer ' + jwt.accessToken },
    ...(body ? { payload: body } : {}),
  });
}
beforeAll(async () => {
  f = await scopedFixture();
  other = await scopedFixture();
  tokens = f.app.get(DeveloperTokensService);
  await f.db.tenantSettings.update({
    where: { tenantId: f.tenantId },
    data: { developerAccessEnabled: true },
  });
  await other.db.tenantSettings.update({
    where: { tenantId: other.tenantId },
    data: { developerAccessEnabled: true },
  });
});
afterEach(async () => {
  await f.db.personalAccessTokens.updateMany({
    where: { tenantId: f.tenantId },
    data: { revokedAt: new Date(), tokenValue: null },
  });
});
afterAll(async () => {
  for (const fixture of [f, other])
    if (fixture) {
      await fixture.db.personalAccessTokens.deleteMany({ where: { tenantId: fixture.tenantId } });
      await fixture.cleanup();
    }
});
describe('one active developer token per organization member', () => {
  it('rejects a second active token through the HTTP endpoint and returns only usable records', async () => {
    const created = await web(f.member, 'POST', '', { name: 'First' });
    expect(created.statusCode).toBe(200);
    const duplicate = await web(f.member, 'POST', '', { name: 'Second' });
    expect(duplicate.statusCode).toBe(409);
    const listed = await tokens.list(f.member, f.tenantId, { offset: 0, limit: 20 });
    expect(listed.total).toBe(1);
    expect(listed.items[0]?.name).toBe('First');
  });
  it('serializes concurrent creates without issuing two active tokens', async () => {
    const results = await Promise.all([
      web(f.member, 'POST', '', { name: 'Race A' }),
      web(f.member, 'POST', '', { name: 'Race B' }),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(
      await f.db.personalAccessTokens.count({
        where: {
          tenantId: f.tenantId,
          userId: f.member.userId,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
      }),
    ).toBe(1);
  });
  it('allows different members to create concurrently without serializing the organization quota', async () => {
    const results = await Promise.all([
      web(f.member, 'POST', '', { name: 'Member' }),
      web(f.outsider, 'POST', '', { name: 'Another member' }),
    ]);
    expect(results.map((r) => r.statusCode)).toEqual([200, 200]);
  });
  it('deletes an owned token, clears its value, invalidates its developer JWT and permits replacement', async () => {
    const created = await tokens.create(f.member, f.tenantId, { name: 'Delete me' });
    const exchanged = await f.app.inject({
      method: 'POST',
      url: '/api/developer/token',
      headers: { authorization: 'Bearer ' + created.token },
      payload: {},
    });
    expect(exchanged.statusCode).toBe(200);
    const { z } = await import('zod');
    const data = z
      .object({ data: z.object({ accessToken: z.string() }) })
      .parse(JSON.parse(exchanged.body) as unknown).data;
    expect((await web(f.member, 'DELETE', '/' + created.item.id)).statusCode).toBe(204);
    expect((await web(f.member, 'DELETE', '/' + created.item.id)).statusCode).toBe(204);
    const row = await f.db.personalAccessTokens.findUniqueOrThrow({
      where: { id: created.item.id },
    });
    expect(row.revokedAt).not.toBeNull();
    expect(row.tokenValue).toBeNull();
    expect((await tokens.list(f.member, f.tenantId, { offset: 0, limit: 20 })).total).toBe(0);
    const rejected = await f.app.inject({
      method: 'POST',
      url: '/api/developer/context',
      headers: { authorization: 'Bearer ' + data.accessToken },
      payload: {},
    });
    expect(rejected.statusCode).toBe(401);
    await expect(tokens.authenticate('Bearer ' + created.token)).rejects.toThrow();
    expect((await web(f.member, 'POST', '', { name: 'Replacement' })).statusCode).toBe(200);
  });
  it('does not count expired tokens, and separates users and organizations', async () => {
    const expired = await tokens.create(f.member, f.tenantId, { name: 'Expired' });
    await f.db.personalAccessTokens.update({
      where: { id: expired.item.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect((await tokens.list(f.member, f.tenantId, { offset: 0, limit: 20 })).total).toBe(0);
    await tokens.create(f.member, f.tenantId, { name: 'Current' });
    await expect(
      tokens.create(f.outsider, f.tenantId, { name: 'Different user' }),
    ).resolves.toBeDefined();
    await expect(
      other.app
        .get(DeveloperTokensService)
        .create(other.member, other.tenantId, { name: 'Different organization' }),
    ).resolves.toBeDefined();
  });
  it('cannot delete another member token or access a foreign organization', async () => {
    const owned = await tokens.create(f.member, f.tenantId, { name: 'Owner only' });
    expect((await web(f.outsider, 'DELETE', '/' + owned.item.id)).statusCode).toBe(204);
    expect(
      (await f.db.personalAccessTokens.findUniqueOrThrow({ where: { id: owned.item.id } }))
        .revokedAt,
    ).toBeNull();
    expect((await web(f.member, 'POST', '', { name: 'Foreign' }, other.tenantId)).statusCode).toBe(
      403,
    );
  });
});
