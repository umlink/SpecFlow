import { useState } from 'react';
import type { ZodType } from 'zod';

const receiptLifetime = 7 * 24 * 60 * 60 * 1000;

export type PendingWrite<T> = { at: number; request: T };

export function createPendingWrite<T>(request: T): PendingWrite<T> {
  return { at: Date.now(), request };
}

export function isPendingWriteExpired(pending: PendingWrite<unknown>): boolean {
  return Date.now() - pending.at >= receiptLifetime;
}

function restore<T>(key: string, schema: ZodType<T>): PendingWrite<T> | null {
  try {
    const item = sessionStorage.getItem(key);
    if (!item) return null;
    const saved: unknown = JSON.parse(item);
    if (
      !saved ||
      typeof saved !== 'object' ||
      !('at' in saved) ||
      typeof saved.at !== 'number' ||
      !Number.isFinite(saved.at) ||
      !('request' in saved)
    )
      return null;
    const parsed = schema.safeParse(saved.request);
    return parsed.success ? { at: saved.at, request: parsed.data } : null;
  } catch {
    return null;
  }
}

/** Keep the original request available after closing the dialog or reloading this tab. */
export function usePendingWrite<T>(scope: string, schema: ZodType<T>) {
  const key = 'specflow:pending:' + scope;
  const [entry, setEntry] = useState(() => ({ key, request: restore(key, schema) }));
  if (entry.key !== key) setEntry({ key, request: restore(key, schema) });
  function save(request: PendingWrite<T> | null) {
    setEntry({ key, request });
    try {
      if (request) sessionStorage.setItem(key, JSON.stringify(request));
      else sessionStorage.removeItem(key);
    } catch {
      /* The current page can still recover when session storage is unavailable. */
    }
  }
  return [entry.key === key ? entry.request : null, save] as const;
}
