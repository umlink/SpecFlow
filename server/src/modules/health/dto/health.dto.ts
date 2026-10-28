import { z } from 'zod';

export const healthResponseSchema = z.strictObject({ status: z.literal('ok') });

export const healthQuerySchema = z.strictObject({});
export type HealthResponse = z.infer<typeof healthResponseSchema>;
export type HealthQuery = z.infer<typeof healthQuerySchema>;

export const readinessResponseSchema = z.strictObject({
  status: z.literal('ok'),
  database: z.literal('ok'),
});
