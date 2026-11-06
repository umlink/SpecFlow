import { z } from 'zod';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import type { RequirementFilters } from './api';
import {
  prioritySchema,
  requirementStatusSchema,
  type RequirementDetail,
  type RequirementList,
  type RequirementSummary,
} from './schemas';
import { requirementKeys, requirementScope } from './queries';

const cacheFiltersSchema = z
  .object({
    status: requirementStatusSchema.optional(),
    priority: prioritySchema.optional(),
    assigneeId: z.string().optional(),
    unassigned: z.boolean().optional(),
    iterationId: z.string().optional(),
    unplanned: z.boolean().optional(),
    code: z.string().optional(),
    labelId: z.string().optional(),
    q: z.string().optional(),
  })
  .strict() satisfies z.ZodType<RequirementFilters>;

function matches(requirement: RequirementSummary, filters: RequirementFilters): boolean {
  return (
    (!filters.status || requirement.status === filters.status) &&
    (!filters.priority || requirement.priority === filters.priority) &&
    (!filters.assigneeId || requirement.assignee?.id === filters.assigneeId) &&
    (!filters.unassigned || requirement.assignee === null) &&
    (!filters.iterationId || requirement.iterationId === filters.iterationId) &&
    (!filters.unplanned || requirement.iterationId === null) &&
    (!filters.code || requirement.code.toUpperCase() === filters.code.trim().toUpperCase()) &&
    (!filters.labelId || Boolean(requirement.labels?.some((label) => label.id === filters.labelId)))
  );
}

/** Commit a confirmed server result to loaded pages; never invent cursor positions for new rows. */
export function syncRequirementListWrite(
  client: QueryClient,
  tenantId: string,
  projectId: string,
  updated: RequirementDetail,
): void {
  for (const [key, data] of client.getQueriesData<InfiniteData<RequirementList, string | null>>({
    queryKey: requirementScope(tenantId, projectId),
  })) {
    if (!data || key[5] !== 'list') continue;
    const parsed = cacheFiltersSchema.safeParse(key[6]);
    if (!parsed.success) continue;
    const previous = data.pages
      .flatMap((page) => page.items)
      .find((requirement) => requirement.id === updated.id);
    if (!previous) continue;
    const next = { ...previous, ...updated, labels: updated.labels ?? previous.labels };
    const keep = matches(next, parsed.data);
    client.setQueryData<InfiniteData<RequirementList, string | null>>(key, {
      ...data,
      pages: data.pages.map((page) => ({
        ...page,
        total: Math.max(0, page.total - (keep ? 0 : 1)),
        items: page.items.flatMap((requirement) =>
          requirement.id === updated.id ? (keep ? [next] : []) : [requirement],
        ),
      })),
    });
  }
  client.setQueryData(requirementKeys.detail(tenantId, projectId, updated.id), updated);
}
