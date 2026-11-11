import type { AiGenerationStream } from './ai.service.js';

/** Keep reading the provider while a permission/source check is in flight.
 * Only the latest snapshot is queued; every publication still awaits validation.
 */
export function streamProgress(stream: AiGenerationStream, validate: () => Promise<void>) {
  let latest = '';
  let published = '';
  let lastPublishedAt = -Infinity;
  let running: Promise<void> | undefined;
  let failure: unknown;
  let failed = false;
  const check = () => {
    stream.signal.throwIfAborted();
    if (failed) throw failure;
  };
  const useful = () => latest !== published && (stream.hasPreview?.(latest) ?? true);
  const publish = async () => {
    await validate();
    check();
    const content = latest;
    await stream.content(content);
    published = content;
    lastPublishedAt = Date.now();
  };
  const content = (value: string): Promise<void> => {
    check();
    latest = value;
    if (!running && useful() && Date.now() - lastPublishedAt >= 100) {
      running = publish()
        .catch((error: unknown) => {
          failed = true;
          failure = error;
        })
        .finally(() => {
          running = undefined;
        });
    }
    return Promise.resolve();
  };
  const flush = async () => {
    await running;
    check();
    if (useful()) await publish();
  };
  return { content, flush };
}
