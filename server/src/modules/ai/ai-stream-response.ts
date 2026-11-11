import { HttpException, StreamableFile } from '@nestjs/common';
import { PassThrough } from 'node:stream';
import { once } from 'node:events';
import { z } from 'zod';
import type { AiGenerationStream } from './ai.service.js';
import { errorCodeNumber } from '../../common/errors/error-code-numbers.js';

/** One POST owns one bounded stream. Durable request state remains in MySQL. */
export function aiStreamResponse<T>(
  schema: z.ZodType,
  run: (stream: AiGenerationStream) => Promise<T>,
  preview: (content: string) => unknown,
  options: { durable?: boolean } = {},
) {
  const output = new PassThrough({ highWaterMark: 32768 });
  const controller = new AbortController();
  const disconnected = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 140000);
  const heartbeat = setInterval(() => {
    if (!controller.signal.aborted && output.writableLength < 32768)
      output.write(': heartbeat\n\n');
  }, 15000);
  const clear = () => {
    clearTimeout(timeout);
    clearInterval(heartbeat);
  };
  output.once('close', () => {
    disconnected.abort();
    clearInterval(heartbeat);
    if (!options.durable) {
      clearTimeout(timeout);
      if (!output.writableEnded) controller.abort();
    }
  });
  let requestId: string | null = null;
  let lastPreview = '';
  const previewEvent = (content: string) => {
    const event = preview(content);
    return event === null || JSON.stringify(event) === lastPreview ? null : event;
  };
  const emit = async (event: unknown) => {
    controller.signal.throwIfAborted();
    if (disconnected.signal.aborted) return;
    if (!output.write('data: ' + JSON.stringify(schema.parse(event)) + '\n\n')) {
      try {
        await once(output, 'drain', {
          signal: AbortSignal.any([controller.signal, disconnected.signal]),
        });
      } catch (error) {
        if (!options.durable || !disconnected.signal.aborted || controller.signal.aborted)
          throw error;
      }
    }
  };
  output.write(': connected\n\n');
  void run({
    signal: controller.signal,
    started: async (id) => {
      requestId = id;
      await emit({ type: 'started', requestId: id });
    },
    content: async (content) => {
      const event = previewEvent(content);
      if (event !== null) {
        await emit(event);
        lastPreview = JSON.stringify(event);
      }
    },
    hasPreview: (content) => previewEvent(content) !== null,
    reset: () => {
      lastPreview = '';
      return emit({ type: 'reset' });
    },
  })
    .then((result) => emit({ type: 'completed', result }))
    .catch(async (error: unknown) => {
      if (controller.signal.aborted) return;
      const business = z
        .object({ code: z.string() })
        .safeParse(error instanceof HttpException ? error.getResponse() : null);
      await emit({
        type: 'error',
        status: error instanceof HttpException ? error.getStatus() : 500,
        code: errorCodeNumber(business.success ? business.data.code : 'INTERNAL_ERROR'),
        requestId,
      });
    })
    .catch(() => controller.abort())
    .finally(() => {
      clear();
      output.end();
    });
  return new StreamableFile(output, { type: 'text/event-stream; charset=utf-8' });
}
