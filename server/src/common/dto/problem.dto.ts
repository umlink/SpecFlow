import { commonErrorCodes } from '../errors/error-codes.js';
import { z } from 'zod';

export const validationIssuesSchema = z.array(
  z.strictObject({ path: z.string(), code: z.string(), message: z.string() }),
);
export const fieldValidationSchema = z.strictObject({
  code: z.literal(commonErrorCodes.FIELD_VALIDATION),
  errors: validationIssuesSchema,
});

export const problemSchema = z.strictObject({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  detail: z.string(),
  instance: z.string(),
  code: z.string(),
  requestId: z.string(),
  aiRequestId: z.uuid().optional(),
  errors: validationIssuesSchema.optional(),
});

export type Problem = z.infer<typeof problemSchema>;
