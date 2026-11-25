import { afterEach, expect, it, vi } from 'vitest';
import { installBrowserCrypto } from './browser-crypto';

const getRandomValues = crypto.getRandomValues.bind(crypto);
afterEach(() => vi.unstubAllGlobals());

it('generates distinct RFC 4122 version 4 UUIDs when HTTP omits randomUUID', () => {
  vi.stubGlobal('crypto', { getRandomValues });
  installBrowserCrypto();
  const ids = Array.from({ length: 100 }, () => crypto.randomUUID());
  expect(new Set(ids).size).toBe(100);
  for (const id of ids)
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

it('retains the native randomUUID implementation when available', () => {
  const randomUUID = vi.fn();
  vi.stubGlobal('crypto', { getRandomValues, randomUUID });
  installBrowserCrypto();
  expect(crypto).toHaveProperty('randomUUID', randomUUID);
});
