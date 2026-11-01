import { describe, expect, it } from 'vitest';
import { aiAvailabilitySchema } from './availability';
import { aiProviderSchema } from './schemas';

describe('AI capability contract', () => {
  it('accepts the test case generation capability added by the server contract', () => {
    expect(
      aiAvailabilitySchema.parse({
        features: [{ feature: 'test_case_generation', available: false, reason: 'AI_DISABLED' }],
      }),
    ).toEqual({
      features: [{ feature: 'test_case_generation', available: false, reason: 'AI_DISABLED' }],
    });
  });

  it('accepts providers affected by the test case generation capability', () => {
    expect(
      aiProviderSchema.parse({
        id: '01900000-0000-7000-8000-000000000001',
        name: '开发模型',
        baseUrl: 'https://api.example.com',
        hasApiKey: true,
        enabled: true,
        timeoutSeconds: 60,
        version: 1,
        insecureConnection: false,
        affectedFeatures: ['test_case_generation'],
      }).affectedFeatures,
    ).toEqual(['test_case_generation']);
  });
});
