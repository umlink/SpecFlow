import { z } from 'zod';
import type { operations } from '@/lib/api/schema';

const count = z.number().int().nonnegative();
export const searchTypeSchema = z.enum(['requirement', 'task', 'comment']);
export const searchHitSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  type: searchTypeSchema,
  project: z.object({ id: z.uuid(), name: z.string() }),
  title: z.string(),
  status: z.string(),
  excerpt: z.string().max(300),
  updatedAt: z.string(),
  documentType: z.enum(['task', 'requirement']),
  documentId: z.uuid(),
}) satisfies z.ZodType<
  operations['searchWorkspace']['responses'][200]['content']['application/json']['data']['items'][number]
>;
export const searchResultSchema = z.object({
  items: z.array(searchHitSchema),
  total: count,
  pageInfo: z.object({ hasMore: z.boolean(), nextCursor: z.string().nullable() }),
  mode: z.enum(['fulltext', 'like', 'code']),
  ngramTokenSize: z.number().int(),
}) satisfies z.ZodType<
  operations['searchWorkspace']['responses'][200]['content']['application/json']['data']
>;
export type SearchType = z.infer<typeof searchTypeSchema>;
export type SearchHit = z.infer<typeof searchHitSchema>;
export type SearchResult = z.infer<typeof searchResultSchema>;
export const searchTypeLabels: Record<SearchType, string> = {
  requirement: '需求',
  task: '任务',
  comment: '评论',
};
