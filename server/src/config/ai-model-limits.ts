import { z } from 'zod';

export const aiModelLimitSchema = z.strictObject({
  origin: z
    .string()
    .url()
    .refine((value) => {
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol) && url.origin === value;
    }),
  model: z.string().min(1),
  contextTokens: z.number().int().positive().max(10000000),
  maxOutputTokens: z.number().int().positive().max(1000000),
});
