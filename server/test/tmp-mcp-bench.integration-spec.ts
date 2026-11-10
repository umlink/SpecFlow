import { FakeStorage } from './support/fake-storage.js';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { DeveloperTokensService } from '../src/modules/developer-access/developer-tokens.service.js';

// TEMPORARY benchmark; not part of the delivered test suite.
let f: ScopedFixture;
let bearer: string;
async function call(name: string, args: object) {
  return f.app.inject({
    method: 'POST',
    url: '/api/mcp',
    headers: {
      authorization: 'Bearer ' + bearer,
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-11-25',
    },
    payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
  });
}
async function bench(name: string, args: object, rounds = 15) {
  const samples: number[] = [];
  for (let i = 0; i < rounds; i++) {
    const start = performance.now();
    const r = await call(name, args);
    samples.push(performance.now() - start);
    if (r.statusCode !== 200) throw new Error(name + ' failed: ' + r.body);
  }
  samples.sort((a, b) => a - b);
  const median = samples[Math.floor(samples.length / 2)]!;
  const min = samples[0]!;
  console.log(
    `[bench] ${name}: median=${median.toFixed(1)}ms min=${min.toFixed(1)}ms max=${samples.at(-1)!.toFixed(1)}ms`,
  );
}
beforeAll(async () => {
  f = await scopedFixture(new FakeStorage(), { legacyMcp: true });
  await f.db.tenantSettings.update({
    where: { tenantId: f.tenantId },
    data: { developerAccessEnabled: true },
  });
  bearer = (await f.app.get(DeveloperTokensService).create(f.member, f.tenantId, { name: 'bench' }))
    .token;
});
afterAll(async () => {
  await f.db.personalAccessTokens.deleteMany({ where: { tenantId: f.tenantId } });
  await f.cleanup();
});
describe('temporary MCP benchmark', () => {
  it('records baseline latency', async () => {
    await bench('get_tenant_context', {});
    await bench('list_my_projects', {});
    await bench('get_project_context', { projectId: f.projectId });
    await bench('list_my_tasks', { projectId: f.projectId });
  }, 120000);
});
