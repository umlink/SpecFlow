import { z } from 'zod';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import type { RequirementFilters } from './api';
import {
  prioritySchema,
  requirementStatusSchema,
  type RequirementDetail,
  type RequirementList,
  type RequirementSummary,
  type RequirementWriteResult,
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
  updated: RequirementWriteResult,
): void {
  const { documents: patch, ...fields } =
    'documents' in updated ? updated : { ...updated, documents: undefined };
  for (const [key, data] of client.getQueriesData<InfiniteData<RequirementList, string | null>>({
    queryKey: requirementScope(tenantId, projectId),
  })) {
    if (!data || key[5] !== 'list') continue;
    const parsed = cacheFiltersSchema.safeParse(key[6]);
    if (!parsed.success) continue;
    const previous = data.pages
      .flatMap((page) => page.items)
      .find((requirement) => requirement.id === updated.id);
    if (!previous || previous.version > updated.version) continue;
    const next = { ...previous, ...fields };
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
  client.setQueryData<RequirementDetail>(
    requirementKeys.detail(tenantId, projectId, updated.id),
    (previous) => {
      if (previous && previous.version > updated.version) return previous;
      if ('createdAt' in updated) return updated;
      // A command acknowledgement cannot populate an unloaded full detail.
      if (!previous) return undefined;
      const documents = { ...previous.documents };
      for (const [field, document] of Object.entries(patch ?? {})) {
        if (document === null) delete documents[field];
        else documents[field] = document;
      }
      return { ...previous, ...fields, ...(patch ? { documents } : {}) };
    },
  );
}
