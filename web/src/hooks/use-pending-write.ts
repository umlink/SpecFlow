import { useState } from 'react';
import type { ZodType } from 'zod';

const receiptLifetime = 7 * 24 * 60 * 60 * 1000;

function restore<T>(key: string, schema: ZodType<T>): T | null {
  try {
    const item = sessionStorage.getItem(key);
    if (!item) return null;
    const saved: unknown = JSON.parse(item);
    if (
      !saved ||
      typeof saved !== 'object' ||
      !('at' in saved) ||
      typeof saved.at !== 'number' ||
      Date.now() - saved.at >= receiptLifetime ||
      !('request' in saved)
    )
      return null;
    return schema.safeParse(saved.request).data ?? null;
  } catch {
    return null;
  }
}

/** Keep the original request available after closing the dialog or reloading this tab. */
export function usePendingWrite<T>(scope: string, schema: ZodType<T>) {
  const key = 'specflow:pending:' + scope;
  const [entry, setEntry] = useState(() => ({ key, request: restore(key, schema) }));
  if (entry.key !== key) setEntry({ key, request: restore(key, schema) });
  function save(request: T | null) {
    setEntry({ key, request });
    try {
      if (request) sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), request }));
      else sessionStorage.removeItem(key);
    } catch {
      /* The current page can still recover when session storage is unavailable. */
    }
  }
  return [entry.key === key ? entry.request : null, save] as const;
}
