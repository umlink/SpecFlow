import { paths, safeInternalPath } from './paths';

/** Keep the source page mounted; the defect's project is independent of its route. */
export function defectDialogPath(
  tenantId: string,
  projectId: string,
  defectId: string,
  source: string,
): string {
  const safe = safeInternalPath(source);
  const prefix = `/organizations/${encodeURIComponent(tenantId)}/`;
  const url = new URL(
    safe?.startsWith(prefix) ? safe : paths.defects(tenantId, projectId),
    'https://internal.invalid',
  );
  // Legacy detail routes cannot serve as a background page.
  if (/\/defects\/[^/]+$/.test(url.pathname)) url.pathname = paths.defects(tenantId, projectId);
  url.searchParams.set('defectId', defectId);
  url.searchParams.set('defectProjectId', projectId);
  return url.pathname + url.search + url.hash;
}

export function withoutDefectDialog(source: string): string {
  const url = new URL(source, 'https://internal.invalid');
  url.searchParams.delete('defectId');
  url.searchParams.delete('defectProjectId');
  return url.pathname + url.search + url.hash;
}

/** Old defect URLs remain valid links, including bookmarks, audit rows and notifications. */
export function defectLinkInPlace(path: string, source: string): string {
  const url = new URL(path, 'https://internal.invalid');
  const match = /^\/organizations\/([^/]+)\/projects\/([^/]+)\/defects\/([^/]+)$/.exec(
    url.pathname,
  );
  if (!match) return path;
  const [, tenantId = '', projectId = '', defectId = ''] = match;
  return defectDialogPath(
    decodeURIComponent(tenantId),
    decodeURIComponent(projectId),
    decodeURIComponent(defectId),
    source,
  );
}
