import { afterEach, expect, it, vi } from 'vitest';
import { downloadResource } from './resource-api';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  ['application/vnd.rar', '交互稿.rar'],
  ['application/gzip', '交互稿.tar.gz'],
  ['text/html; charset=utf-8', '交互稿.html'],
])('uses the downloaded %s even when the cached file is still ZIP', async (type, name) => {
  const response = new Response('file', { headers: { 'Content-Type': type } });
  vi.spyOn(response, 'blob').mockResolvedValue(new Blob(['file']));
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:resource');
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  await downloadResource(
    { tenantId: 'tenant', projectId: 'project', requirementId: 'requirement' },
    { id: 'file', name: '交互稿.zip', mimeType: 'application/zip' },
  );
  expect(click.mock.contexts[0]).toHaveProperty('download', name);
});
