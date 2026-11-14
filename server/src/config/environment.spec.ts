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

  it('requires HTTPS for AI provider URLs in production without an origin registry', () => {
    const settings = validateEnvironment(productionEnvironment);
    const runtime = new AiRuntime(new ConfigService(settings));
    expect(() => runtime.assertOrigin('https://any-model.example.test/v1')).not.toThrow();
    expect(() => runtime.assertOrigin('http://model.internal.test/v1')).toThrow(BusinessError);
    expect(() => runtime.assertOrigin('https://user:secret@model.test/v1')).toThrow(BusinessError);
    expect(() => runtime.assertOrigin('https://model.test/v1?key=secret')).toThrow(BusinessError);
  });

  it('allows HTTP model URLs outside production', () => {
    const runtime = new AiRuntime(
      new ConfigService(validateEnvironment({ NODE_ENV: 'development' })),
    );
    expect(() => runtime.assertOrigin('http://model.internal.test/v1')).not.toThrow();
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

  it('accepts a same-origin preview origin and still requires HTTPS in production', () => {
    expect(
      validateEnvironment({
        ...productionEnvironment,
        REQUIREMENT_PREVIEW_ORIGIN: 'https://app.example.test',
      }).REQUIREMENT_PREVIEW_ORIGIN,
    ).toBe('https://app.example.test');
    expect(() =>
      validateEnvironment({
        ...productionEnvironment,
        REQUIREMENT_PREVIEW_ORIGIN: 'http://preview.example.test',
      }),
    ).toThrow('REQUIREMENT_PREVIEW_ORIGIN');
  });

  it('normalizes an explicit valid port and preserves safe defaults', () => {
    expect(validateEnvironment({ PORT: '3100' })).toMatchObject({
      PORT: 3100,
      HOST: '127.0.0.1',
      NODE_ENV: 'development',
    });
  });
});
