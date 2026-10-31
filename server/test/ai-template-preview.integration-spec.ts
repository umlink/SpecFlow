import { newId } from '../src/common/utils/id.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AiProvider } from '../src/infrastructure/ai/ai-provider.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import type { Actor } from '../src/modules/identity/actor.js';
import { previewResponseSchema } from '../src/modules/ai/dto/ai.dto.js';
import { builtInTemplates, features } from '../src/modules/ai/templates.js';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
let f: ScopedFixture;
beforeAll(async () => {
  f = await scopedFixture();
});
afterAll(async () => {
  vi.restoreAllMocks();
  await f?.cleanup();
});
async function preview(
  actor: Actor,
  feature: string,
  promptTemplate: string,
  tenantId = f.tenantId,
) {
  const token = await f.app.get(AuthService).issueAccess(actor, actor.tenantId);
  return f.app.inject({
    method: 'POST',
    url: `/api/tenants/${tenantId}/ai/features/${feature}/preview`,
    headers: { authorization: `Bearer ${token.accessToken}` },
    payload: { promptTemplate },
  });
}
async function persisted() {
  const where = { tenantId: f.tenantId };
  return {
    configs: await f.db.aiFeatureConfigs.findMany({ where }),
    requests: await f.db.aiRequests.count({ where }),
    attempts: await f.db.aiAttempts.count({ where }),
    usage: await f.db.aiUsageMonthly.findMany({ where }),
    settings: await f.db.tenantSettings.findUnique({ where: { tenantId: f.tenantId } }),
  };
}
describe('virtual prompt expansion, real HTTP and dedicated MySQL', () => {
  it('expands all four features with AI disabled and zero quota, without provider calls or persisted effects', async () => {
    await f.db.tenantSettings.update({
      where: { tenantId: f.tenantId },
      data: { aiEnabled: false, aiMonthlyQuota: 0 },
    });
    const before = await persisted();
    const provider = vi.spyOn(f.app.get(AiProvider), 'complete');
    for (const feature of features) {
      const response = await preview(f.leader, feature, builtInTemplates[feature]);
      expect(response.statusCode, response.body).toBe(200);
      const result = previewResponseSchema.parse(response.json<unknown>());
      expect(result).toMatchObject({ usesVirtualData: true, callsProvider: false });
      expect(result.preview).toContain('虚拟');
      expect(result.preview).not.toContain('{{');
    }
    expect(provider).not.toHaveBeenCalled();
    expect(await persisted()).toEqual(before);
  });
  it('rejects unknown placeholders, empty/oversized templates and unknown features without falling back', async () => {
    const before = await persisted();
    for (const text of ['{{unknown}}', '{{requirement', '', 'x'.repeat(20001)])
      expect((await preview(f.leader, 'breakdown', text)).statusCode).toBe(400);
    expect((await preview(f.leader, 'unknown', 'test')).statusCode).toBe(400);
    expect(await persisted()).toEqual(before);
  });
  it('revalidates organization management permission and disabled tenant state', async () => {
    expect((await preview(f.leader, 'breakdown', '{{requirement}}', newId())).statusCode).toBe(403);
    expect((await preview(f.member, 'breakdown', '{{requirement}}')).statusCode).toBe(403);
    await f.db.tenantMembers.updateMany({
      where: { tenantId: f.tenantId, userId: f.leader.userId },
      data: { role: 'member' },
    });
    expect((await preview(f.leader, 'breakdown', '{{requirement}}')).statusCode).toBe(403);
    await f.db.tenants.update({ where: { id: f.tenantId }, data: { status: 'disabled' } });
    expect((await preview(f.leader, 'breakdown', '{{requirement}}')).statusCode).toBe(403);
  });
});
