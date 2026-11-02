import { paths, safeInternalPath } from './paths';

/** Keep the source page mounted; the target project is independent of its route. */
export function taskDialogPath(
  tenantId: string,
  projectId: string,
  taskId: string,
  source: string,
): string {
  const safe = safeInternalPath(source);
  const prefix = `/organizations/${encodeURIComponent(tenantId)}/`;
  const url = new URL(
    safe?.startsWith(prefix) ? safe : paths.tasks(tenantId, projectId),
    'https://internal.invalid',
  );
  // Legacy detail routes cannot serve as a background page.
  if (/\/tasks\/[^/]+$/.test(url.pathname)) url.pathname = paths.tasks(tenantId, projectId);
  url.searchParams.set('taskId', taskId);
  url.searchParams.set('taskProjectId', projectId);
  return url.pathname + url.search + url.hash;
}

export function withoutTaskDialog(source: string): string {
  const url = new URL(source, 'https://internal.invalid');
  url.searchParams.delete('taskId');
  url.searchParams.delete('taskProjectId');
  return url.pathname + url.search + url.hash;
}

/** Old task URLs remain valid links, including bookmarks and server notifications. */
export function taskLinkInPlace(path: string, source: string): string {
  const url = new URL(path, 'https://internal.invalid');
  const match = /^\/organizations\/([^/]+)\/projects\/([^/]+)\/tasks\/([^/]+)$/.exec(url.pathname);
  if (!match) return path;
  const [, tenantId = '', projectId = '', taskId = ''] = match;
  return taskDialogPath(
    decodeURIComponent(tenantId),
    decodeURIComponent(projectId),
    decodeURIComponent(taskId),
    source,
  );
}
