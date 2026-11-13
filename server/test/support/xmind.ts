import { fromBuffer } from 'yauzl';
import type { Entry } from 'yauzl';
import { z } from 'zod';
export async function xmindEntries(bytes: Buffer): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    fromBuffer(bytes, { lazyEntries: true }, (error, zip) => {
      if (error || !zip) {
        reject(error ?? new Error('Invalid ZIP'));
        return;
      }
      const entries: Record<string, unknown> = {};
      zip.on('error', reject);
      zip.on('end', () => resolve(entries));
      zip.on('entry', (entry: Entry) => {
        if (!entry.fileName.endsWith('.json')) {
          zip.readEntry();
          return;
        }
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) {
            reject(streamError ?? new Error('Missing entry stream'));
            return;
          }
          const chunks: Buffer[] = [];
          stream.on('data', (chunk: unknown) => {
            if (Buffer.isBuffer(chunk)) chunks.push(chunk);
          });
          stream.on('error', reject);
          stream.on('end', () => {
            try {
              entries[entry.fileName] = JSON.parse(
                Buffer.concat(chunks).toString('utf8'),
              ) as unknown;
              zip.readEntry();
            } catch (cause) {
              zip.close();
              reject(cause instanceof Error ? cause : new Error('Invalid JSON entry'));
            }
          });
        });
      });
      zip.readEntry();
    });
  });
}
type Topic = {
  title: string;
  labels?: string[];
  structureClass?: string;
  children?: { attached?: Topic[] };
};
export const xmindTopic: z.ZodType<Topic> = z.lazy(() =>
  z.object({
    title: z.string(),
    labels: z.array(z.string()).optional(),
    structureClass: z.string().optional(),
    children: z.object({ attached: z.array(xmindTopic).optional() }).optional(),
  }),
);
export const xmindContent = z.array(z.object({ rootTopic: xmindTopic }));
