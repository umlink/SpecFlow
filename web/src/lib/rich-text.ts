import { z } from 'zod';
export const richDocumentSchema = z
  .object({ version: z.literal(1), content: z.record(z.string(), z.unknown()) })
  .strict();
export const documentsSchema = z.record(z.string(), richDocumentSchema).optional();
export type RichDocument = z.infer<typeof richDocumentSchema>;
export type RichDocuments = Record<string, RichDocument>;
