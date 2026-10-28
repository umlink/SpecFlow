import type { Readable } from 'node:stream';

// This boundary intentionally contains no application authorization or business state.
export abstract class StorageProvider {
  abstract configured(): boolean;
  abstract upload(key: string, path: string, mime: string, signal: AbortSignal): Promise<void>;
  abstract read(key: string, signal: AbortSignal): Promise<Readable>;
  abstract delete(key: string, signal: AbortSignal): Promise<void>;
}
