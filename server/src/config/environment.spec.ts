import { describe, expect, it } from 'vitest';
import { validateEnvironment } from './environment.js';

describe('environment configuration', () => {
  it('rejects invalid ports without disclosing configuration values', () => {
    expect(() => validateEnvironment({ PORT: 'private-invalid-value' })).toThrow(
      'Invalid environment configuration: PORT',
    );
    expect(() => validateEnvironment({ PORT: 0 })).toThrow('PORT');
  });

  it('normalizes an explicit valid port and preserves safe defaults', () => {
    expect(validateEnvironment({ PORT: '3100' })).toMatchObject({
      PORT: 3100,
      HOST: '127.0.0.1',
      NODE_ENV: 'development',
    });
  });
});
