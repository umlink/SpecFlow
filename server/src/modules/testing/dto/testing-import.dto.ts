import { z } from 'zod';

export const testCaseImportFormat = z.enum(['xlsx', 'xmind']);
export const testCaseImportQuery = z.strictObject({ format: testCaseImportFormat });

export const testCaseImportError = z.strictObject({
  row: z.number().int().positive(),
  title: z.string().nullable(),
  reason: z.string().min(1).max(500),
});

export const testCaseImportResponse = z.strictObject({
  importedCount: z.number().int().nonnegative(),
  skippedCount: z.number().int().nonnegative(),
  duplicateCount: z.number().int().nonnegative(),
  invalidCount: z.number().int().nonnegative(),
  errors: z.array(testCaseImportError).max(500),
});
