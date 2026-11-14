import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { configureApiAuth, streamWriteApi, streamOperationError } from './client';

const event = z.object({ text: z.string(), done: z.boolean().optional() });
const encoder = new TextEncoder();
let scopeVersion = 1;
const denied = vi.fn(),
  expired = vi.fn();
function response(chunks: Uint8Array[]) {
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const part of chunks) controller.enqueue(part);
        controller.close();
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  scopeVersion = 1;
  configureApiAuth({
    context: () => ({ token: 'token', tenantId: 'tenant', scopeVersion }),
    refresh: () => Promise.resolve(),
    denied,
    expired,
  });
});
describe('authenticated POST SSE reader', () => {
  it('cancels a body still waiting for its terminal event at 180 seconds', async () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ cancel });
    try {
      let settled = false;
      const result = streamWriteApi(
        () =>
          Promise.resolve({
            response: new Response(body, {
              headers: { 'content-type': 'text/event-stream' },
            }),
          }),
        event,
        new AbortController().signal,
        () => false,
      ).then(
        () => {
          settled = true;
          return null;
        },
        (error: unknown) => {
          settled = true;
          return error;
        },
      );
      await vi.advanceTimersByTimeAsync(179_999);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await result).toMatchObject({
        code: 'NETWORK_ERROR',
        message: '回答连接超时，请先回查原请求。',
      });
      expect(cancel).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
  it('delivers incremental events while the HTTP body remains open', async () => {
    let streamController: ReadableStreamDefaultController<Uint8Array> | undefined;
    const received: string[] = [];
    const body = new ReadableStream<Uint8Array>({
      start: (c) => {
        streamController = c;
      },
    });
    const done = streamWriteApi(
      () =>
        Promise.resolve({
          response: new Response(body, { headers: { 'content-type': 'text/event-stream' } }),
        }),
      event,
      new AbortController().signal,
      (value) => {
        received.push(value.text);
        return Boolean(value.done);
      },
    );
    streamController?.enqueue(encoder.encode('data: {"text":"first"}\n\n'));
    await vi.waitFor(() => expect(received).toEqual(['first']));
    streamController?.enqueue(encoder.encode('data: {"text":"first second"}\n\n'));
    await vi.waitFor(() => expect(received).toEqual(['first', 'first second']));
    streamController?.enqueue(encoder.encode('data: {"text":"done","done":true}\n\n'));
    streamController?.close();
    await done;
    expect(received).toEqual(['first', 'first second', 'done']);
  });
  it('decodes split UTF-8 and CRLF frames and ignores heartbeat comments', async () => {
    const bytes = encoder.encode(
      ': heartbeat\r\n\r\ndata: {"text":"你好"}\r\n\r\ndata: {"text":"done","done":true}\r\n\r\n',
    );
    const received: string[] = [];
    await streamWriteApi(
      () =>
        Promise.resolve({
          response: response(Array.from(bytes, (byte) => new Uint8Array([byte]))),
        }),
      event,
      new AbortController().signal,
      (value) => {
        received.push(value.text);
        return Boolean(value.done);
      },
    );
    expect(received).toEqual(['你好', 'done']);
  });
  it('treats an EOF before a terminal event as unknown and never auto-retries', async () => {
    const operation = vi.fn(() =>
      Promise.resolve({
        response: response([encoder.encode('data: {"text":"partial"}\n\n')]),
      }),
    );
    await expect(
      streamWriteApi(operation, event, new AbortController().signal, () => false),
    ).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    expect(operation).toHaveBeenCalledTimes(1);
  });
  it('rejects malformed events and clears the reader on cancellation', async () => {
    await expect(
      streamWriteApi(
        () => Promise.resolve({ response: response([encoder.encode('data: {"text":123}\n\n')]) }),
        event,
        new AbortController().signal,
        () => false,
      ),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    const controller = new AbortController();
    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(encoder.encode('data: {"text":"before"}\n\n'));
      },
      cancel,
    });
    const values: string[] = [];
    await expect(
      streamWriteApi(
        () =>
          Promise.resolve({
            response: new Response(stream, { headers: { 'content-type': 'text/event-stream' } }),
          }),
        event,
        controller.signal,
        (value) => {
          values.push(value.text);
          controller.abort();
          return false;
        },
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(values).toEqual(['before']);
    expect(cancel).toHaveBeenCalled();
  });
  it('discards the next frame after a session scope switch', async () => {
    const values: string[] = [];
    await expect(
      streamWriteApi(
        () =>
          Promise.resolve({
            response: response([
              encoder.encode('data: {"text":"old"}\n\ndata: {"text":"stale"}\n\n'),
            ]),
          }),
        event,
        new AbortController().signal,
        (value) => {
          values.push(value.text);
          scopeVersion++;
          return false;
        },
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(values).toEqual(['old']);
  });
  it('refreshes only an initial 401 and does not log out on provider failures', async () => {
    let token = 'old';
    const refresh = vi.fn(() => {
      token = 'new';
      return Promise.resolve();
    });
    configureApiAuth({
      context: () => ({ token, tenantId: 'tenant', scopeVersion }),
      refresh,
      denied,
      expired,
    });
    const operation = vi
      .fn()
      .mockResolvedValueOnce({ response: new Response(null, { status: 401 }) })
      .mockResolvedValueOnce({
        response: response([encoder.encode('data: {"text":"done","done":true}\n\n')]),
      });
    await streamWriteApi(operation, event, new AbortController().signal, (value) =>
      Boolean(value.done),
    );
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(operation).toHaveBeenCalledTimes(2);
    expect(streamOperationError(502, 1600, null).status).toBe(502);
    expect(expired).not.toHaveBeenCalled();
    streamOperationError(403, 1003, null);
    expect(denied).toHaveBeenCalledTimes(1);
  });
});
