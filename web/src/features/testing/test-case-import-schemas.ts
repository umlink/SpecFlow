import { z } from 'zod';

export const testCaseImportFormatSchema = z.enum(['xlsx', 'xmind']);
export const testCaseImportResultSchema = z.object({
  importedCount: z.number().int().nonnegative(),
  duplicateCount: z.number().int().nonnegative(),
  invalidCount: z.number().int().nonnegative(),
  skippedCount: z.number().int().nonnegative(),
  errors: z.array(
    z.object({
      row: z.number().int().positive(),
      title: z.string().nullable(),
      reason: z.string(),
    }),
  ),
});

export type TestCaseImportFormat = z.infer<typeof testCaseImportFormatSchema>;
export type TestCaseImportResult = z.infer<typeof testCaseImportResultSchema>;
