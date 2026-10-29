import { commonErrorCodes } from '../errors/error-codes.js';
import { z } from 'zod';

export const validationIssuesSchema = z.array(
  z.strictObject({ path: z.string(), code: z.string(), message: z.string() }),
);
export const fieldValidationSchema = z.strictObject({
  code: z.literal(commonErrorCodes.FIELD_VALIDATION),
  errors: validationIssuesSchema,
});

/** Every successful JSON response is wrapped in this envelope. */
export const successEnvelopeSchema = <T extends z.ZodType>(data: T) =>
  z.strictObject({
    code: z.literal(0),
    data,
    message: z.string(),
    success: z.literal(true),
    requestId: z.string(),
  });

/** Failed responses keep the real HTTP status and add the numeric business code. */
export const problemSchema = z.strictObject({
  code: z.number().int(),
  data: z.null(),
  message: z.string(),
  success: z.literal(false),
  requestId: z.string(),
  errors: validationIssuesSchema.optional(),
  aiRequestId: z.uuid().optional(),
});

export type Problem = z.infer<typeof problemSchema>;
