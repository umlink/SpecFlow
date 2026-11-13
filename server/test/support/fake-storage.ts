import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { StorageProvider } from '../../src/infrastructure/storage/storage.provider.js';
import { BusinessError } from '../../src/common/errors/business-error.js';

// Replaces only the external object-store boundary; application and database stay real.
export class FakeStorage extends StorageProvider {
  enabled = true;
  failDelete = false;
  failUpload = false;
  failRead = false;
  pause: Promise<void> | undefined;
  started: ((key: string) => void) | undefined;
  objects = new Map<string, Buffer>();
  deletes: string[] = [];
  configured() {
    return this.enabled;
  }
  async upload(key: string, path: string, _mime: string, _signal: AbortSignal) {
    this.started?.(key);
    await this.pause;
    if (this.failUpload) throw new BusinessError(503, 'STORAGE_UNAVAILABLE');
    this.objects.set(key, await readFile(path));
  }
  read(key: string, _signal: AbortSignal): Promise<Readable> {
    const value = this.objects.get(key);
    if (!value) throw new BusinessError(404, 'ATTACHMENT_UNAVAILABLE');
    const stream = Readable.from([value]);
    if (this.failRead) queueMicrotask(() => stream.destroy(new Error('Upstream read failed')));
    return Promise.resolve(stream);
  }
  async delete(key: string, _signal: AbortSignal) {
    await Promise.resolve();
    this.deletes.push(key);
    if (this.failDelete) throw new BusinessError(503, 'STORAGE_UNAVAILABLE');
    this.objects.delete(key);
  }
}
