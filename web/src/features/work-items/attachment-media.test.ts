import { expect, it, vi } from 'vitest';
import { fetchAttachmentObjectUrl } from './attachment-media';
import { fetchAttachmentContent } from './api';
vi.mock('./api', () => ({ fetchAttachmentContent: vi.fn() }));
it('allows a new load after an attachment request fails', async () => {
  vi.mocked(fetchAttachmentContent)
    .mockRejectedValueOnce(new Error('temporary failure'))
    .mockResolvedValueOnce(new Blob(['ok']));
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = vi.fn(() => 'blob:recovered');
    },
  );
  try {
    const args = ['tenant', 'project', 'attachment', new AbortController().signal] as const;
    await expect(fetchAttachmentObjectUrl(...args)).rejects.toThrow('temporary failure');
    await expect(fetchAttachmentObjectUrl(...args)).resolves.toBe('blob:recovered');
    expect(fetchAttachmentContent).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllGlobals();
  }
});
