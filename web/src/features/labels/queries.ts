import { queryOptions } from '@tanstack/react-query';
import { listLabels } from './api';
export const labelKey = (tenantId: string, projectId: string) =>
  ['tenant', tenantId, 'project', projectId, 'labels'] as const;
export const labelsQuery = (tenantId: string, projectId: string) =>
  queryOptions({
    queryKey: labelKey(tenantId, projectId),
    queryFn: ({ signal }) => listLabels(tenantId, projectId, signal),
    gcTime: 0,
  });
