import { z } from 'zod';
export const auditQuerySchema = z
  .strictObject({
    startAt: z.iso.datetime().optional(),
    endAt: z.iso.datetime().optional(),
    action: z
      .string()
      .regex(/^[A-Za-z0-9_.-]{1,64}$/)
      .optional(),
    actorId: z.uuid().optional(),
    cursor: z.string().max(2048).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .refine((q) => !q.startAt || !q.endAt || q.startAt <= q.endAt, 'Start cannot follow end');
export const auditItemSchema = z.strictObject({
  id: z.uuid(),
  actorId: z.uuid().nullable(),
  actorName: z.string().nullable().optional(),
  action: z.string(),
  objectType: z.string(),
  objectId: z.string().nullable(),
  objectProjectId: z.uuid().nullable().optional(),
  result: z.enum(['success', 'failure']),
  metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  createdAt: z.string(),
});
export const auditResponseSchema = z.strictObject({
  items: z.array(auditItemSchema),
  total: z.number().int(),
  pageInfo: z.strictObject({ hasMore: z.boolean(), nextCursor: z.string().nullable() }),
});
export type AuditQuery = z.infer<typeof auditQuerySchema>;
