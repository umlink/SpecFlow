import { randomBytes } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { newId } from '../src/common/utils/id.js';
import { AiRuntime } from '../src/infrastructure/ai/ai-runtime.js';
import { AiProvider } from '../src/infrastructure/ai/ai-provider.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import type { Actor } from '../src/modules/identity/actor.js';
import { featureResponseSchema } from '../src/modules/ai/dto/ai.dto.js';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
let f: ScopedFixture;
let providerId: string;
beforeAll(async () => {
  f = await scopedFixture();
  const config = f.app.get(ConfigService);
  config.set('AI_ALLOWED_ORIGINS', '["https://model.example.test"]');
  config.set('AI_MODEL_LIMITS_JSON', '[]');
  config.set('AI_ENCRYPTION_KEY', randomBytes(32).toString('base64'));
  providerId = newId();
  await f.db.aiProviders.create({
    data: {
      id: providerId,
      tenantId: f.tenantId,
      name: 'Missing budget fixture',
      baseUrl: 'https://model.example.test/v1',
      enabled: true,
      ...f.app.get(AiRuntime).encrypt('test-only-key', f.tenantId, providerId),
    },
  });
  await f.db.aiFeatureConfigs.create({
    data: {
      id: newId(),
      tenantId: f.tenantId,
      feature: 'breakdown',
      enabled: true,
      providerId,
      model: 'unregistered-model',
      maxOutputTokens: 4096,
    },
  });
});
afterAll(async () => {
  vi.restoreAllMocks();
  await f?.cleanup();
});
async function patch(body: object, actor: Actor = f.leader) {
  const token = await f.app.get(AuthService).issueAccess(actor, actor.tenantId);
  return f.app.inject({
    method: 'PATCH',
    url: `/api/tenants/${f.tenantId}/ai/features/breakdown`,
    headers: { authorization: `Bearer ${token.accessToken}` },
    payload: body,
  });
}
describe('AI feature partial updates with an unavailable model budget', () => {
  it('saves only prompt policy and temperature without querying model limits or invoking a provider', async () => {
    const modelLimit = vi.spyOn(f.app.get(AiRuntime), 'modelLimit');
    const provider = vi.spyOn(f.app.get(AiProvider), 'complete');
    const prompt = await patch({ version: 0, promptTemplate: '策略 {{requirement}}' });
    expect(prompt.statusCode, prompt.body).toBe(200);
    expect(featureResponseSchema.parse(prompt.json<unknown>())).toMatchObject({
      version: 1,
      enabled: true,
      model: 'unregistered-model',
      providerId,
      maxOutputTokens: 4096,
      promptTemplate: '策略 {{requirement}}',
    });
    const temperature = await patch({ version: 1, temperature: 1 });
    expect(temperature.statusCode, temperature.body).toBe(200);
    expect(featureResponseSchema.parse(temperature.json<unknown>())).toMatchObject({
      version: 2,
      temperature: 1,
      promptTemplate: '策略 {{requirement}}',
      enabled: true,
      providerId,
      model: 'unregistered-model',
      maxOutputTokens: 4096,
    });
    expect(modelLimit).not.toHaveBeenCalled();
    expect(provider).not.toHaveBeenCalled();
  });
  it('still rejects budget, model-binding and enabling updates when their runtime limits are missing', async () => {
    for (const fields of [
      { maxOutputTokens: 8192 },
      { model: 'another-unregistered-model' },
      { providerId },
      { enabled: true },
    ]) {
      const response = await patch({ version: 2, ...fields });
      expect(response.statusCode, response.body).toBe(503);
    }
    const row = await f.db.aiFeatureConfigs.findUniqueOrThrow({
      where: { tenantId_feature: { tenantId: f.tenantId, feature: 'breakdown' } },
    });
    expect(row.version).toBe(2);
    expect(row.maxOutputTokens).toBe(4096);
    expect(row.model).toBe('unregistered-model');
  });
  it('retains authorization, template validation and optimistic concurrency', async () => {
    expect((await patch({ version: 2, promptTemplate: 'forbidden' }, f.member)).statusCode).toBe(
      403,
    );
    expect((await patch({ version: 1, promptTemplate: 'stale' })).statusCode).toBe(409);
    expect((await patch({ version: 2, promptTemplate: '{{unknown}}' })).statusCode).toBe(400);
    expect((await patch({ version: 2, temperature: 3 })).statusCode).toBe(400);
  });
  it('can disable a broken configuration and restore the default prompt without requiring the model', async () => {
    const disabled = await patch({ version: 2, enabled: false, confirmAffected: true });
    expect(disabled.statusCode, disabled.body).toBe(200);
    const restored = await patch({ version: 3, promptTemplate: null });
    expect(restored.statusCode, restored.body).toBe(200);
    expect(featureResponseSchema.parse(restored.json<unknown>())).toMatchObject({
      version: 4,
      enabled: false,
      promptTemplate: null,
      providerId,
      model: 'unregistered-model',
      temperature: 1,
      maxOutputTokens: 4096,
    });
  });
});
