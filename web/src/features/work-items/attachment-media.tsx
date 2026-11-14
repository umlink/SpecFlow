import { useCallback } from 'react';
import { AttachmentMediaProvider } from '@/components/business/attachment-image';
import { fetchAttachmentContent } from './api';
import { paths } from '@/lib/paths';

const CACHE_LIMIT = 60;
/** Object URLs live for the whole session; attachment bytes are immutable. */
const cache = new Map<string, string>();
const pending = new Map<string, Promise<string>>();
function remember(key: string, make: () => Promise<string>): Promise<string> {
  const existing = cache.get(key) ?? pending.get(key);
  if (existing) return Promise.resolve(existing);
  const promise = make()
    .then((url) => {
      cache.set(key, url);
      if (cache.size > CACHE_LIMIT) {
        const oldest = cache.keys().next().value;
        if (oldest) {
          const stale = cache.get(oldest);
          if (stale) URL.revokeObjectURL(stale);
          cache.delete(oldest);
        }
      }
      return url;
    })
    .finally(() => pending.delete(key));
  pending.set(key, promise);
  return promise;
}

/** Shared object URL for panel thumbnails and preview dialogs. */
export function fetchAttachmentObjectUrl(
  tenantId: string,
  projectId: string,
  attachmentId: string,
  signal: AbortSignal,
): Promise<string> {
  return remember(`${projectId}/${attachmentId}`, () =>
    fetchAttachmentContent(tenantId, projectId, attachmentId, signal).then((blob) =>
      URL.createObjectURL(blob),
    ),
  );
}

/**
 * Wires the work-item content endpoint into the shared image layer so body
 * images and panel thumbnails render through one permission-checked loader.
 */
export function WorkItemAttachmentMedia({
  tenantId,
  projectId,
  children,
}: {
  tenantId: string;
  projectId: string;
  children: React.ReactNode;
}) {
  const loader = useCallback(
    (attachmentId: string) =>
      fetchAttachmentObjectUrl(tenantId, projectId, attachmentId, new AbortController().signal),
    [tenantId, projectId],
  );
  const fileHref = useCallback(
    (id: string, name: string) => paths.attachment(tenantId, projectId, id, name),
    [tenantId, projectId],
  );
  return (
    <AttachmentMediaProvider
      tenantId={tenantId}
      projectId={projectId}
      loader={loader}
      fileHref={fileHref}
    >
      {children}
    </AttachmentMediaProvider>
  );
}
