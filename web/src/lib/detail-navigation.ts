import { paths } from './paths';
import { taskLinkInPlace } from './task-navigation';

/** Return destinations are navigation hints, never an authorization decision. */
export function detailReturnPath(
  value: string | null,
  tenantId: string,
  projectId: string,
): string | null {
  if (
    !value ||
    value.length > 2048 ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    /[\\\r\n]/.test(value)
  )
    return null;
  try {
    const url = new URL(value, 'https://internal.invalid');
    if (url.origin !== 'https://internal.invalid' || /%2f|%5c/i.test(url.pathname)) return null;
    const project = paths.project(tenantId, projectId);
    const isWorkbench = url.pathname === paths.workbench(tenantId);
    const isSearch = url.pathname === paths.search(tenantId);
    const isRequirements = url.pathname === `${project}/requirements`;
    const iterationList = `${project}/iterations`;
    const isIterations = url.pathname === iterationList;
    const iterationPrefix = `${iterationList}/`;
    if (
      url.pathname.startsWith(iterationPrefix) &&
      /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(url.pathname.slice(iterationPrefix.length))
    )
      return url.pathname;
    const isTasks = url.pathname === `${project}/tasks`;
    const requirementPrefix = `${project}/requirements/`;
    const isRequirement =
      url.pathname.startsWith(requirementPrefix) &&
      /^[\da-f-]{36}$/i.test(url.pathname.slice(requirementPrefix.length));
    if (!isWorkbench && !isSearch && !isRequirements && !isIterations && !isTasks && !isRequirement)
      return null;
    const allowed = isWorkbench
      ? ['view', 'wbGroup', 'wbCursor', 'wbLimit']
      : isSearch
        ? ['q', 'type']
        : isRequirements
          ? ['status', 'priority', 'assignee', 'iteration', 'code', 'labelId']
          : isIterations
            ? ['status', 'code']
            : isTasks
              ? [
                  'view',
                  'status',
                  'priority',
                  'iteration',
                  'assignee',
                  'code',
                  'labelId',
                  'requirement',
                  'requirementId',
                ]
              : ['tab', 'resourceId', 'heading'];
    for (const key of [...url.searchParams.keys()])
      if (!allowed.includes(key)) url.searchParams.delete(key);
    if (url.hash !== '#related-tasks') url.hash = '';
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

export function withDetailReturn(path: string, source: string): string {
  const taskPath = taskLinkInPlace(path, source);
  if (taskPath !== path) return taskPath;
  const url = new URL(path, 'https://internal.invalid');
  url.searchParams.set('returnTo', source);
  return url.pathname + url.search + url.hash;
}

export function requirementTasksPath(
  tenantId: string,
  projectId: string,
  requirementId: string,
  status?: 'blocked',
): string {
  const query = new URLSearchParams({ requirementId });
  if (status) query.set('status', status);
  return `${paths.project(tenantId, projectId)}/tasks?${query}`;
}
