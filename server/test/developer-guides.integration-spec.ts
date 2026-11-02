import { afterAll, beforeAll, expect, it } from 'vitest';
import { scopedFixture, type ScopedFixture } from './support/scoped-fixture.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import type { Actor } from '../src/modules/identity/actor.js';
import { newId } from '../src/common/utils/id.js';

let f: ScopedFixture;
const created: string[] = [];
const type = 'trae-' + newId();
const input = {
  type,
  name: 'Trae 测试教程',
  markdown: '# 接入\n```json\n{"url":"{{mcpUrl}}","auth":"${AIFLOW_TOKEN}"}\n```',
  enabled: true,
  sortOrder: 0,
};
const root = '/api/platform/developer-client-guides';
async function request(
  actor: Actor,
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  payload?: object,
) {
  const token = await f.app.get(AuthService).issueAccess(actor, actor.tenantId);
  return f.app.inject({
    method,
    url: path,
    headers: { authorization: 'Bearer ' + token.accessToken },
    ...(payload ? { payload } : {}),
  });
}
beforeAll(async () => {
  f = await scopedFixture();
  await f.db.users.update({
    where: { id: f.member.userId },
    data: { platformRole: 'platform_admin' },
  });
});
afterAll(async () => {
  if (!f) return;
  await f.db.developerClientGuides.deleteMany({ where: { id: { in: created } } });
  await f.db.auditLogs.deleteMany({
    where: { actorUserId: f.member.userId, objectType: 'developer_client_guide' },
  });
  await f.cleanup();
});
it('rejects ordinary organization owners even if the supplied actor claims platform status', async () => {
  const response = await request(
    { ...f.leader, platformRole: 'platform_admin' },
    'POST',
    root,
    input,
  );
  expect(response.statusCode, response.body).toBe(403);
  expect((await request(f.leader, 'GET', root)).statusCode).toBe(403);
});
it('persists an arbitrary client type and exposes enabled metadata without the body', async () => {
  const response = await request(f.member, 'POST', root, input);
  expect(response.statusCode, response.body).toBe(200);
  const body = response.json<{ id: string; markdown: string; updatedAt: string }>();
  created.push(body.id);
  expect(body.markdown).toBe(input.markdown);
  expect(body.updatedAt).toMatch(/^\d{4}-/);
  expect(body).not.toHaveProperty('version');
  const listing = await request(
    f.leader,
    'GET',
    `/api/tenants/${f.tenantId}/developer-client-guides?limit=100`,
  );
  expect(listing.statusCode, listing.body).toBe(200);
  const row = listing.json<{ items: { id: string }[] }>().items.find((item) => item.id === body.id);
  expect(row).toBeDefined();
  expect(row).not.toHaveProperty('markdown');
  expect(
    (
      await request(
        f.leader,
        'GET',
        `/api/tenants/${f.tenantId}/developer-client-guides/${body.id}`,
      )
    ).json(),
  ).toMatchObject(input);
});
it('rejects duplicate types, unknown template variables, empty content and version fields', async () => {
  expect((await request(f.member, 'POST', root, input)).statusCode).toBe(409);
  for (const body of [
    { ...input, type: type + '-unknown', markdown: '{{unknownToken}}' },
    { ...input, type: type + '-blank', markdown: '  ' },
    { ...input, type: type + '-versioned', version: 1 },
  ])
    expect((await request(f.member, 'POST', root, body)).statusCode).toBe(400);
  // {{token}} is allowlisted: it renders the owner's own token in their browser.
  const accepted = await request(f.member, 'POST', root, {
    ...input,
    type: type + '-token',
    markdown: 'Bearer {{token}}',
  });
  expect(accepted.statusCode, accepted.body).toBe(200);
  created.push(accepted.json<{ id: string }>().id);
});
it('updates the current record without history and hides disabled detail from members', async () => {
  const id = created[0];
  if (!id) throw new Error('Missing created guide');
  const response = await request(f.member, 'PATCH', `${root}/${id}`, {
    ...input,
    markdown: '已更新正文',
    enabled: false,
    sortOrder: 15,
  });
  expect(response.statusCode, response.body).toBe(200);
  expect(response.json()).toMatchObject({ markdown: '已更新正文', enabled: false, sortOrder: 15 });
  expect(
    (await request(f.leader, 'GET', `/api/tenants/${f.tenantId}/developer-client-guides/${id}`))
      .statusCode,
  ).toBe(404);
  expect((await request(f.member, 'GET', `${root}/${id}`)).statusCode).toBe(200);
  const log = await f.db.auditLogs.findFirstOrThrow({
    where: { objectId: id, action: 'developer_guide.update' },
  });
  expect(log.tenantId).toBeNull();
  expect(JSON.stringify(log.metadata)).not.toContain('已更新正文');
});
it('revalidates platform role and organization membership from the database', async () => {
  await f.db.users.update({ where: { id: f.member.userId }, data: { platformRole: 'none' } });
  expect((await request(f.member, 'GET', root)).statusCode).toBe(403);
  await f.db.tenantMembers.updateMany({
    where: { tenantId: f.tenantId, userId: f.leader.userId },
    data: { status: 'inactive' },
  });
  expect(
    (await request(f.leader, 'GET', `/api/tenants/${f.tenantId}/developer-client-guides`))
      .statusCode,
  ).toBe(403);
});
