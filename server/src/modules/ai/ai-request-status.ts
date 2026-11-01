import { z } from 'zod';

export const aiRequestStatusValues = {
  processing: 'processing',
  success: 'success',
  failed: 'failed',
  invalid: 'invalid',
} as const;
export const aiRequestStatus = z.enum([
  aiRequestStatusValues.processing,
  aiRequestStatusValues.success,
  aiRequestStatusValues.failed,
  aiRequestStatusValues.invalid,
]);
export type AiRequestStatus = z.infer<typeof aiRequestStatus>;
