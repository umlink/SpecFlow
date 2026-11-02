import { expect, it } from 'vitest';
import { authEntryPath, authNext } from './auth-entry-path';
it('preserves an invitation through login and registration without putting it into either request query', () => {
  const destination = '/invitations/accept#token=secret-invitation';
  for (const entry of ['login', 'register'] as const) {
    const url = new URL(authEntryPath(entry, destination), 'https://app.invalid');
    expect(url.search).toBe('');
    expect(url.pathname).toBe('/' + entry);
    expect(authNext(url.search, url.hash)).toBe(destination);
    expect(
      authNext(
        '',
        new URL(
          authEntryPath(entry === 'login' ? 'register' : 'login', authNext(url.search, url.hash)),
          url,
        ).hash,
      ),
    ).toBe(destination);
  }
});
it('retains safe legacy deep links and rejects outside destinations', () => {
  expect(authNext('?next=%2Forganizations%2Fexample%3Ftab%3Dprd', '')).toBe(
    '/organizations/example?tab=prd',
  );
  expect(authNext('?next=https%3A%2F%2Fother.invalid', '#next=%2F%2Fevil.invalid')).toBeNull();
  expect(authEntryPath('login', '//evil.invalid')).toBe('/login');
});
