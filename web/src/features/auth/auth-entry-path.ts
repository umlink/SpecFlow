import { paths, safeInternalPath } from '@/lib/paths';

/** Keep the entire return destination in the fragment, including invitation credentials. */
export function authEntryPath(entry: 'login' | 'register', next: string | null): string {
  const target = safeInternalPath(next);
  return paths[entry] + (target ? '#next=' + encodeURIComponent(target) : '');
}
export function authNext(search: string, hash: string): string | null {
  return (
    safeInternalPath(new URLSearchParams(hash.replace(/^#/, '')).get('next')) ??
    safeInternalPath(new URLSearchParams(search).get('next'))
  );
}
