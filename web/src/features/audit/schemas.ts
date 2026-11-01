import { z } from 'zod';
import type { operations } from '@/lib/api/schema';

const count = z.number().int().nonnegative();
export const auditItemSchema = z.object({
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
}) satisfies z.ZodType<
  operations['listTenantAuditLogs']['responses'][200]['content']['application/json']['data']['items'][number]
>;
export const auditListSchema = z.object({
  items: z.array(auditItemSchema),
  total: count,
  pageInfo: z.object({ hasMore: z.boolean(), nextCursor: z.string().nullable() }),
}) satisfies z.ZodType<
  operations['listTenantAuditLogs']['responses'][200]['content']['application/json']['data']
>;
export const auditFiltersSchema = z
  .object({
    action: z
      .string()
      .trim()
      .max(64)
      .regex(/^[A-Za-z0-9_.-]*$/, '只能包含字母、数字、下划线、点与短横线'),
    startAt: z.string(),
    endAt: z.string(),
  })
  .refine((value) => !value.startAt || !value.endAt || value.startAt <= value.endAt, {
    path: ['endAt'],
    message: '结束时间不能早于开始时间',
  });
export type AuditItem = z.infer<typeof auditItemSchema>;
export type AuditList = z.infer<typeof auditListSchema>;
export type AuditFilters = z.infer<typeof auditFiltersSchema>;
