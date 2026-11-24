import { z } from 'zod';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import type { TaskFilters } from './api';
import {
  taskPrioritySchema,
  taskStatusSchema,
  type TaskDetail,
  type TaskList,
  type TaskSummary,
  type TaskWriteResult,
} from './schemas';
import { taskKeys, taskScope } from './queries';

const cacheFiltersSchema = z
  .object({
    status: taskStatusSchema.optional(),
    priority: taskPrioritySchema.optional(),
    assigneeId: z.string().optional(),
    unassigned: z.boolean().optional(),
    requirementId: z.string().optional(),
    unlinked: z.boolean().optional(),
    iterationId: z.string().optional(),
    unplanned: z.boolean().optional(),
    code: z.string().optional(),
    labelId: z.string().optional(),
  })
  .strict() satisfies z.ZodType<TaskFilters>;

function matches(task: TaskSummary, filters: TaskFilters): boolean {
  return (
    (!filters.status || task.status === filters.status) &&
    (!filters.priority || task.priority === filters.priority) &&
    (!filters.assigneeId || task.assignee?.id === filters.assigneeId) &&
    (!filters.unassigned || task.assignee === null) &&
    (!filters.requirementId || task.requirementId === filters.requirementId) &&
    (!filters.unlinked || task.requirementId === null) &&
    (!filters.iterationId || task.iterationId === filters.iterationId) &&
    (!filters.unplanned || task.iterationId === null) &&
    (!filters.code || task.code.toUpperCase() === filters.code.trim().toUpperCase()) &&
    (!filters.labelId || Boolean(task.labels?.some((label) => label.id === filters.labelId)))
  );
}

/** Commit a confirmed server result. Board moves can also add the card to the loaded target column. */
export function syncTaskListWrite(
  client: QueryClient,
  tenantId: string,
  projectId: string,
  updated: TaskWriteResult,
  movedTask?: TaskSummary,
): boolean {
  const moved =
    movedTask && movedTask.id === updated.id && movedTask.version + 1 === updated.version
      ? { ...movedTask, ...updated }
      : undefined;
  for (const [key, data] of client.getQueriesData<InfiniteData<TaskList, string | null>>({
    queryKey: taskScope(tenantId, projectId),
  })) {
    if (!data || (key[5] !== 'list' && key[5] !== 'board')) continue;
    const parsed = cacheFiltersSchema.safeParse(key[6]);
    if (!parsed.success) continue;
    const previous = data.pages
      .flatMap((page) => page.items)
      .find((task) => task.id === updated.id);
    if (!previous) {
      if (
        key[5] === 'board' &&
        moved &&
        parsed.data.status === moved.status &&
        matches(moved, parsed.data)
      )
        client.setQueryData<InfiniteData<TaskList, string | null>>(key, {
          ...data,
          pages: data.pages.map((page, index) => ({
            ...page,
            total: page.total + 1,
            items: index === 0 ? [moved, ...page.items] : page.items,
          })),
        });
      continue;
    }
    if (previous.version > updated.version || previous.version < updated.version - 1) continue;
    const requirementChanged =
      updated.requirementId !== undefined && updated.requirementId !== previous.requirementId;
    const next = {
      ...previous,
      ...updated,
      labels: updated.labels ?? previous.labels,
      ...(requirementChanged && { requirement: undefined }),
    };
    const keep = matches(next, parsed.data);
    client.setQueryData<InfiniteData<TaskList, string | null>>(key, {
      ...data,
      pages: data.pages.map((page) => ({
        ...page,
        total: Math.max(0, page.total - (keep ? 0 : 1)),
        items: page.items.flatMap((task) =>
          task.id === updated.id ? (keep ? [next] : []) : [task],
        ),
      })),
    });
  }
  let detailIsCurrent = false;
  client.setQueryData<TaskDetail>(taskKeys.detail(tenantId, projectId, updated.id), (previous) => {
    if (!previous || previous.version < updated.version - 1) return previous;
    detailIsCurrent = true;
    if (previous.version > updated.version) return previous;
    return { ...previous, ...updated };
  });
  return detailIsCurrent;
}
