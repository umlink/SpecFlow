import { describe, expect, it } from 'vitest';
import { validateEnvironment } from './environment.js';

describe('environment configuration', () => {
  const productionEnvironment = {
    NODE_ENV: 'production',
    DATABASE_URL: 'mysql://user:password@localhost:3306/app',
    JWT_ACCESS_SECRET: 'j'.repeat(32),
    CSRF_SECRET: 'c'.repeat(32),
    APP_ORIGIN: 'https://app.example.test',
  } as const;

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
