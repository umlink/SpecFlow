import { documentsSchema } from '@/lib/rich-text';
import { z } from 'zod';
import { apiClient, expectApi, readApi, retryReadFailure } from '@/lib/api/client';
import { queryOptions } from '@tanstack/react-query';

export const guideSummarySchema = z.object({
  id: z.uuid(),
  type: z.string(),
  name: z.string(),
  enabled: z.boolean(),
  sortOrder: z.number().int(),
  updatedAt: z.iso.datetime(),
});
export const guideDetailSchema = guideSummarySchema.extend({
  documents: documentsSchema,
  markdown: z.string(),
});
const guideListSchema = z.object({
  items: z.array(guideSummarySchema),
  total: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
});
export const guideFormSchema = z.object({
  documents: documentsSchema,
  type: z
    .string()
    .trim()
    .min(1, '请输入类型标识')
    .max(64)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, '使用小写字母、数字和中间连字符'),
  name: z.string().trim().min(1, '请输入显示名称').max(100),
  markdown: z.string().min(1, '请输入教程正文').max(64000, '正文最多64000字符'),
  enabled: z.boolean(),
  sortOrder: z.number().int().min(0).max(100000),
});
export type GuideDetail = z.infer<typeof guideDetailSchema>;
export type GuideForm = z.infer<typeof guideFormSchema>;
export const platformGuidesKey = ['platform', 'developer-guides'] as const;
export function platformGuidesQuery(page: number) {
  return queryOptions({
    queryKey: [...platformGuidesKey, 'list', page],
    retry: retryReadFailure,
    queryFn: ({ signal }) =>
      readApi(
        () =>
          apiClient.GET('/api/platform/developer-client-guides', {
            params: { query: { offset: page * 20, limit: 20 } },
            signal,
          }),
        guideListSchema,
      ),
  });
}
export function platformGuideQuery(id: string | null) {
  return queryOptions({
    queryKey: [...platformGuidesKey, 'detail', id],
    enabled: Boolean(id),
    retry: retryReadFailure,
    queryFn: ({ signal }) =>
      readApi(
        () =>
          apiClient.GET('/api/platform/developer-client-guides/{id}', {
            params: { path: { id: id ?? '' } },
            signal,
          }),
        guideDetailSchema,
      ),
  });
}
export async function savePlatformGuide(id: string | null, body: GuideForm) {
  return expectApi(
    id
      ? await apiClient.PATCH('/api/platform/developer-client-guides/{id}', {
          params: { path: { id } },
          body,
        })
      : await apiClient.POST('/api/platform/developer-client-guides', { body }),
    guideDetailSchema,
  );
}
export function tenantGuidesQuery(tenantId: string, page: number) {
  return queryOptions({
    queryKey: ['tenant', tenantId, 'developer-guides', 'list', page],
    retry: retryReadFailure,
    queryFn: ({ signal }) =>
      readApi(
        () =>
          apiClient.GET('/api/tenants/{tenantId}/developer-client-guides', {
            params: { path: { tenantId }, query: { offset: page * 20, limit: 20 } },
            signal,
          }),
        guideListSchema,
      ),
  });
}
export function tenantGuideQuery(tenantId: string, id: string) {
  return queryOptions({
    queryKey: ['tenant', tenantId, 'developer-guides', 'detail', id],
    enabled: Boolean(id),
    retry: retryReadFailure,
    queryFn: ({ signal }) =>
      readApi(
        () =>
          apiClient.GET('/api/tenants/{tenantId}/developer-client-guides/{id}', {
            params: { path: { tenantId, id } },
            signal,
          }),
        guideDetailSchema,
      ),
  });
}
