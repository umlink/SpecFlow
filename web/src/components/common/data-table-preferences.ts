import { z } from 'zod';

const preferencesSchema = z.object({
  columnSizing: z.record(z.string(), z.number().finite().min(48).max(1200)),
  columnVisibility: z.record(z.string(), z.boolean()),
});

export type DataTablePreferences = z.infer<typeof preferencesSchema>;

export function readTablePreferences(storageKey: string | undefined): DataTablePreferences {
  const empty = { columnSizing: {}, columnVisibility: {} };
  if (!storageKey) return empty;
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return empty;
    const input: unknown = JSON.parse(raw);
    const parsed = preferencesSchema.safeParse(input);
    return parsed.success ? parsed.data : empty;
  } catch {
    return empty;
  }
}
