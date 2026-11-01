import { describe, expect, it } from 'vitest';
import { validateEnvironment } from './environment.js';
import { ConfigService } from '@nestjs/config';
import { AiRuntime } from '../infrastructure/ai/ai-runtime.js';
import { BusinessError } from '../common/errors/business-error.js';

describe('environment configuration', () => {
  const productionEnvironment = {
    NODE_ENV: 'production',
    DATABASE_URL: 'mysql://user:password@localhost:3306/app',
    JWT_ACCESS_SECRET: 'j'.repeat(32),
    CSRF_SECRET: 'c'.repeat(32),
    APP_ORIGIN: 'https://app.example.test',
  } as const;

  it.each([
    { contextTokens: 10000001, maxOutputTokens: 4096 },
    { contextTokens: 128000, maxOutputTokens: 1000001 },
  ])('rejects model limits that would fail at runtime: %j', (limits) => {
    const valid = {
      origin: 'https://models.example.test',
      model: 'valid',
      contextTokens: 128000,
      maxOutputTokens: 4096,
    };
    expect(() =>
      validateEnvironment({
        AI_MODEL_LIMITS_JSON: JSON.stringify([valid, { ...valid, model: 'invalid', ...limits }]),
      }),
    ).toThrow('Invalid environment configuration: AI_MODEL_LIMITS_JSON');
  });

  it('accepts the same boundary limits during startup and runtime', () => {
    const origin = 'https://models.example.test';
    const limit = { origin, model: 'test', contextTokens: 10000000, maxOutputTokens: 1000000 };
    const settings = validateEnvironment({
      AI_ALLOWED_ORIGINS: JSON.stringify([origin]),
      AI_MODEL_LIMITS_JSON: JSON.stringify([limit]),
    });
    const runtime = new AiRuntime(new ConfigService(settings));
    expect(runtime.modelLimit(origin + '/v1', 'test')).toEqual(limit);
  });

  it('requires HTTPS AI origins in production at startup and runtime', () => {
    const insecureOrigin = 'http://model.internal.test';
    expect(() =>
      validateEnvironment({
        ...productionEnvironment,
        AI_ALLOWED_ORIGINS: JSON.stringify([insecureOrigin]),
      }),
    ).toThrow('Invalid environment configuration: AI_ALLOWED_ORIGINS');

    const runtime = new AiRuntime(
      new ConfigService({
        NODE_ENV: 'production',
        AI_ALLOWED_ORIGINS: JSON.stringify([insecureOrigin]),
      }),
    );
    let thrown: unknown;
    try {
      runtime.assertOrigin(insecureOrigin + '/v1');
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(BusinessError);
    if (!(thrown instanceof BusinessError)) throw thrown;
    expect(thrown.getResponse()).toMatchObject({ code: 'INVALID_PROVIDER_URL' });
  });

  it('keeps explicit HTTP model origins available outside production', () => {
    const origin = 'http://model.internal.test';
    const settings = validateEnvironment({
      NODE_ENV: 'development',
      AI_ALLOWED_ORIGINS: JSON.stringify([origin]),
    });
    expect(() =>
      new AiRuntime(new ConfigService(settings)).assertOrigin(origin + '/v1'),
    ).not.toThrow();
  });

  it('rejects invalid ports without disclosing configuration values', () => {
    expect(() => validateEnvironment({ PORT: 'private-invalid-value' })).toThrow(
      'Invalid environment configuration: PORT',
    );
    expect(() => validateEnvironment({ PORT: 0 })).toThrow('PORT');
  });

  it('rejects invalid database URLs without disclosing credentials', () => {
    const secret = 'postgresql://private-user:private-password@localhost/db';
    expect(() => validateEnvironment({ DATABASE_URL: secret })).toThrow(
      'Invalid environment configuration: DATABASE_URL',
    );
    expect(() => validateEnvironment({ DATABASE_URL: secret })).not.toThrow('private-password');
    expect(
      validateEnvironment({ DATABASE_URL: 'mysql://user:password@localhost:3306/dev' }),
    ).toHaveProperty('DATABASE_URL');
  });

  it('normalizes an explicit valid port and preserves safe defaults', () => {
    expect(validateEnvironment({ PORT: '3100' })).toMatchObject({
      PORT: 3100,
      HOST: '127.0.0.1',
      NODE_ENV: 'development',
    });
  });
});
