import {
  readRawApi,
  apiClient,
  apiError,
  idempotentWriteApi,
  readApi,
  writeApi,
  writeNoContentApi,
  assertResponseScope,
} from '@/lib/api/client';
import { attachmentSchema } from '@/features/work-items/schemas';
import {
  resourceNodeSchema,
  resourceTreeSchema,
  resourceMutationSchema,
  resourceMarkdownSchema,
  resourceTicketSchema,
} from './resource-schemas';
import type {
  ResourceScope,
  ResourceCategory,
  ResourceCreate,
  ResourcePatch,
  ResourceReplace,
} from './resource-schemas';

const root = '/api/tenants/{tenantId}/projects/{projectId}/requirements/{requirementId}' as const;
const headers = (key: string) => ({ 'Idempotency-Key': key, 'idempotency-key': key });
export function getResourceTree(
  scope: ResourceScope,
  category: ResourceCategory,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET(`${root}/resources`, { params: { path: scope, query: { category } }, signal }),
    resourceTreeSchema,
  );
}
export function createResource(scope: ResourceScope, body: ResourceCreate, key: string) {
  return idempotentWriteApi(
    () =>
      apiClient.POST(`${root}/resources`, { params: { path: scope, header: headers(key) }, body }),
    resourceMutationSchema,
  );
}
export function patchResource(scope: ResourceScope, id: string, body: ResourcePatch) {
  return writeApi(
    () => apiClient.PATCH(`${root}/resources/{id}`, { params: { path: { ...scope, id } }, body }),
    resourceMutationSchema,
  );
}
export function replaceResource(
  scope: ResourceScope,
  id: string,
  body: ResourceReplace,
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST(`${root}/resources/{id}/replace`, {
        params: { path: { ...scope, id }, header: headers(key) },
        body,
      }),
    resourceMutationSchema,
  );
}
export async function deleteResource(
  scope: ResourceScope,
  id: string,
  version: number,
  treeVersion: number,
) {
  return writeNoContentApi(() =>
    apiClient.DELETE(`${root}/resources/{id}`, {
      params: { path: { ...scope, id }, query: { version, treeVersion } },
    }),
  );
}
export async function uploadResource(scope: ResourceScope, category: ResourceCategory, file: File) {
  const body = new FormData();
  body.append('file', file); // Generated multipart uses a string field; the browser sends a binary File.
  return writeApi(
    () =>
      apiClient.POST(`${root}/resource-uploads`, {
        params: { path: scope, query: { category } },
        body: body as never,
      }),
    attachmentSchema.extend({ prototypeBundle: resourceNodeSchema.shape.prototypeBundle }),
  );
}
export function getResourceMarkdown(scope: ResourceScope, id: string, signal: AbortSignal) {
  return readApi(
    () =>
      apiClient.GET(`${root}/resources/{id}/markdown`, {
        params: { path: { ...scope, id } },
        signal,
      }),
    resourceMarkdownSchema,
  );
}
const prototypeExtensions: Record<string, string> = {
  'text/html': '.html',
  'application/zip': '.zip',
  'application/x-7z-compressed': '.7z',
  'application/vnd.rar': '.rar',
  'application/gzip': '.tar.gz',
};

// A replacement preserves the node name even when its original file format changes.
function downloadName(name: string, mimeType: string | null) {
  const extension = mimeType && prototypeExtensions[mimeType];
  if (
    !extension ||
    name.toLowerCase().endsWith(extension) ||
    (extension === '.tar.gz' && /\.tgz$/iu.test(name))
  )
    return name;
  return name.replace(/\.(?:html|zip|7z|rar|tar\.gz|tgz)$/iu, '') + extension;
}
export async function downloadResource(
  scope: ResourceScope,
  node: { id: string; name: string; mimeType: string | null },
) {
  const result = await readRawApi(() =>
    apiClient.GET(`${root}/resources/{id}/download`, {
      params: { path: { ...scope, id: node.id } },
      parseAs: 'blob',
    }),
  );
  if (!result.response.ok) throw apiError(result.response.status, result.error);
  assertResponseScope(result.response);
  if (!(result.data instanceof Blob)) throw new Error('文件内容无效');
  const url = URL.createObjectURL(result.data);
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    const responseType = result.response.headers
      .get('Content-Type')
      ?.split(';')[0]
      ?.trim()
      .toLowerCase();
    const mime = responseType && prototypeExtensions[responseType] ? responseType : node.mimeType;
    anchor.download = downloadName(node.name, mime);
    anchor.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
export function createPreviewTicket(
  scope: ResourceScope,
  id: string,
  contentRevision: number,
  entryPath?: string,
) {
  return writeApi(
    () =>
      apiClient.POST(`${root}/resources/{id}/preview-tickets`, {
        params: { path: { ...scope, id } },
        body: { contentRevision, ...(entryPath ? { entryPath } : {}) },
      }),
    resourceTicketSchema,
  );
}
