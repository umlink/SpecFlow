import { z } from 'zod';
import { iterationStatus } from '../iteration-status.js';

const count = z.number().int().nonnegative();
export const executionCommand = z.strictObject({
  version: count,
  to: iterationStatus,
  reasonMd: z.string().trim().max(10000).optional(),
  riskHash: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  confirmRisk: z.literal(true).optional(),
});
const riskItem = z.strictObject({
  id: z.uuid(),
  code: z.string(),
  title: z.string(),
  status: z.string(),
});
export const iterationRisks = z.strictObject({
  tasks: z.array(riskItem),
  testCases: z.array(riskItem),
  defects: z.array(riskItem),
});
export const releasePreview = z.strictObject({
  version: count,
  riskHash: z.string(),
  risks: iterationRisks,
});
export const iterationHistory = z.strictObject({
  items: z.array(
    z.strictObject({
      id: z.uuid(),
      from: iterationStatus,
      to: iterationStatus,
      actor: z.strictObject({ id: z.uuid(), displayName: z.string() }),
      reasonMd: z.string().nullable(),
      risks: iterationRisks.nullable(),
      createdAt: z.iso.datetime(),
    }),
  ),
  total: count,
});
export const historyQuery = z.strictObject({
  recordId: z.uuid().optional(),
  summary: z.enum(['true', 'false']).optional(),
  offset: z.coerce.number().int().nonnegative().default(0),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export const burndownResponse = z.strictObject({
  unit: z.literal('tasks'),
  historyInsufficient: z.boolean(),
  plannedOverdue: z.boolean(),
  points: z.array(z.strictObject({ date: z.string(), remaining: z.number().nullable() })),
  idealPoints: z.array(z.strictObject({ date: z.string(), remaining: z.number() })),
});
