import { z } from 'zod';
import { reportRangeSchema } from './schemas';
import type { ReportRange } from './schemas';
const pendingSchema = z.object({ key: z.string().min(1).max(64), range: reportRangeSchema });
export function readPendingReport(storageKey: string | null) {
  if (!storageKey) return null;
  try {
    const raw = sessionStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = pendingSchema.safeParse(JSON.parse(raw) as unknown);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
export function writePendingReport(
  storageKey: string | null,
  pending: { key: string; range: ReportRange } | null,
) {
  if (!storageKey) return;
  try {
    if (pending) sessionStorage.setItem(storageKey, JSON.stringify(pending));
    else sessionStorage.removeItem(storageKey);
  } catch {
    /* A blocked storage area keeps in-memory recovery available. */
  }
}
