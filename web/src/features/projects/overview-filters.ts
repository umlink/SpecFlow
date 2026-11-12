import { z } from 'zod';

const iteration = z.union([z.uuid(), z.literal('unplanned')]);
const assignee = z.union([z.uuid(), z.literal('unassigned'), z.literal('me')]);
export const overviewPeriod = z.enum(['all', 'week', 'month', 'last30', 'custom']);
export type OverviewFilters = {
  period?: z.infer<typeof overviewPeriod>;
  startDate?: string;
  endDate?: string;
  iteration?: string;
  assignee?: string;
};
export function readOverviewScope(params: URLSearchParams) {
  return {
    ...(iteration.safeParse(params.get('iteration')).success
      ? { iteration: params.get('iteration') ?? undefined }
      : {}),
    ...(assignee.safeParse(params.get('assignee')).success
      ? { assignee: params.get('assignee') ?? undefined }
      : {}),
  };
}
export function readOverviewFilters(params: URLSearchParams): OverviewFilters {
  const period = overviewPeriod.safeParse(params.get('period')).data;
  const startDate = z.iso.date().safeParse(params.get('startDate')).data;
  const endDate = z.iso.date().safeParse(params.get('endDate')).data;
  return {
    ...readOverviewScope(params),
    ...(period ? { period } : {}),
    ...(period === 'custom' && startDate ? { startDate } : {}),
    ...(period === 'custom' && endDate ? { endDate } : {}),
  };
}

/** Task/risk lists understand the same scope; 'me' must resolve to the server-confirmed ID for tasks. */
export function overviewScopeParams(scope: {
  iteration: { id: string } | null;
  unplanned: boolean;
  assignee: { id: string } | null;
  unassigned: boolean;
}): URLSearchParams {
  const params = new URLSearchParams();
  if (scope.iteration) params.set('iteration', scope.iteration.id);
  else if (scope.unplanned) params.set('iteration', 'unplanned');
  if (scope.assignee) params.set('assignee', scope.assignee.id);
  else if (scope.unassigned) params.set('assignee', 'unassigned');
  return params;
}
export function scopedOverviewLink(
  path: string,
  params: URLSearchParams,
  extra: Record<string, string> = {},
) {
  const next = new URLSearchParams(params);
  for (const [key, value] of Object.entries(extra)) next.set(key, value);
  return next.size ? `${path}?${next}` : path;
}
