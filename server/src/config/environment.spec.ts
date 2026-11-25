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

  it.each(['http', 'https'])('accepts %s public origins in production', (protocol) => {
    const publicOrigin = `${protocol}://app.example.test`;
    expect(
      validateEnvironment({
        ...productionEnvironment,
        APP_ORIGIN: publicOrigin,
        REQUIREMENT_PREVIEW_ORIGIN: publicOrigin,
        QINIU_PRIVATE_DOMAIN: `${protocol}://files.example.test`,
      }),
    ).toMatchObject({
      APP_ORIGIN: publicOrigin,
      REQUIREMENT_PREVIEW_ORIGIN: publicOrigin,
      QINIU_PRIVATE_DOMAIN: `${protocol}://files.example.test`,
    });
  });

  it('requires HTTP(S) origins and preserves production credential requirements', () => {
    expect(() =>
      validateEnvironment({
        ...productionEnvironment,
        APP_ORIGIN: 'ftp://app.example.test',
      }),
    ).toThrow('APP_ORIGIN');
    expect(() =>
      validateEnvironment({ NODE_ENV: 'production', APP_ORIGIN: 'http://app.example.test' }),
    ).toThrow('DATABASE_URL');
  });

  it.each(['APP_ORIGIN', 'REQUIREMENT_PREVIEW_ORIGIN', 'QINIU_PRIVATE_DOMAIN'])(
    'reports invalid %s without exposing its value',
    (field) => {
      const input = { ...productionEnvironment, [field]: 'private-invalid-url' };
      expect(() => validateEnvironment(input)).toThrow(
        `Invalid environment configuration: ${field}`,
      );
      expect(() => validateEnvironment(input)).not.toThrow('private-invalid-url');
    },
  );

  it('normalizes an explicit valid port and preserves safe defaults', () => {
    expect(validateEnvironment({ PORT: '3100' })).toMatchObject({
      PORT: 3100,
      HOST: '127.0.0.1',
      NODE_ENV: 'development',
    });
  });
});
