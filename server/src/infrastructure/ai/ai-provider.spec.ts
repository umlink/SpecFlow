import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import type { Server, RequestListener } from 'node:http';
import { ConfigService } from '@nestjs/config';
import { AiRuntime } from './ai-runtime.js';
import { AiProvider } from './ai-provider.js';
import type { ProviderCall } from './ai-provider.js';
const servers: Server[] = [];
async function local(handler: RequestListener) {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing local address');
  const origin = 'http://127.0.0.1:' + address.port;
  const provider = new AiProvider(new AiRuntime(new ConfigService()));
  const call: ProviderCall = {
    baseUrl: origin + '/v1',
    apiKey: 'fixture-only-key',
    model: 'fixture-model',
    temperature: 0.2,
    maxOutputTokens: 32,
    timeoutMs: 1000,
    system: 'No tools.',
    input: 'Return JSON.',
    signal: AbortSignal.timeout(1000),
  };
  return { provider, call };
}
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.closeAllConnections();
          server.close((error) => {
            if (error) reject(error);
            else resolve();
          });
        }),
    ),
  );
});
describe('OpenAI 5 transport adapter against local HTTP server', () => {
  it.each([
    { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-flash', json: true, disabled: true },
    {
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-flash',
      json: false,
      disabled: false,
    },
    {
      baseUrl: 'https://other.example.test/v1',
      model: 'deepseek-flash',
      json: true,
      disabled: false,
    },
    {
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-reasoner',
      json: true,
      disabled: false,
    },
  ])(
    'uses direct JSON only for an explicitly requested supported DeepSeek call: $baseUrl $model $json',
    async ({ baseUrl, model, json, disabled }) => {
      let sent: unknown;
      vi.stubGlobal(
        'fetch',
        vi.fn<typeof fetch>((_input, init) => {
          if (typeof init?.body !== 'string') throw new Error('Expected JSON request body');
          sent = JSON.parse(init.body);
          return Promise.resolve(
            new Response(
              JSON.stringify({
                choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
              }),
              { headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }),
      );
      try {
        const provider = new AiProvider(new AiRuntime(new ConfigService()));
        const call = {
          baseUrl,
          model,
          apiKey: 'fixture-only-key',
          temperature: null,
          maxOutputTokens: 4096,
          timeoutMs: 1000,
          system: 'Return JSON.',
          input: 'Structured fixture.',
          signal: AbortSignal.timeout(1000),
          ...(json ? { outputMode: 'json' as const } : {}),
        };
        await provider.complete(call);
        if (disabled)
          expect(sent).toMatchObject({
            thinking: { type: 'disabled' },
            response_format: { type: 'json_object' },
          });
        else {
          expect(sent).not.toHaveProperty('thinking');
          expect(sent).not.toHaveProperty('response_format');
        }
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );
  it('streams real SSE chunks before completion and retains terminal usage', async () => {
    let body = '';
    const parts: string[] = [];
    const { provider, call } = await local((req, res) => {
      req.setEncoding('utf8');
      req.on('data', (chunk: unknown) => {
        if (typeof chunk === 'string') body += chunk;
      });
      req.on('end', () => {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write(
          'data: ' +
            JSON.stringify({
              choices: [{ index: 0, delta: { content: '{"answerMd":"你好' }, finish_reason: null }],
            }) +
            '\n\n',
        );
        setTimeout(() => {
          res.write(
            'data: ' +
              JSON.stringify({
                choices: [
                  { index: 0, delta: { content: '","citations":[]}' }, finish_reason: 'stop' },
                ],
              }) +
              '\n\n',
          );
          res.end(
            'data: ' +
              JSON.stringify({
                choices: [],
                usage: { prompt_tokens: 4, completion_tokens: 3, total_tokens: 7 },
              }) +
              '\n\ndata: [DONE]\n\n',
          );
        }, 20);
      });
    });
    const result = await provider.complete(call, (content) => {
      parts.push(content);
      return Promise.resolve();
    });
    expect(JSON.parse(body)).toMatchObject({
      stream: true,
      stream_options: { include_usage: true },
    });
    expect(parts).toEqual(['{"answerMd":"你好', '{"answerMd":"你好","citations":[]}']);
    expect(result).toMatchObject({ content: parts[1], usage: { totalTokens: 7 } });
  });
  it('never treats a truncated stream as a valid answer and cancels promptly', async () => {
    const truncated = await local((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(
        'data: {"choices":[{"index":0,"delta":{"content":"{}"},"finish_reason":"length"}]}\n\ndata: [DONE]\n\n',
      );
    });
    expect(
      await truncated.provider.complete(truncated.call, () => Promise.resolve()),
    ).toMatchObject({ content: '' });
    const controller = new AbortController();
    const pending = await local((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(
        'data: {"choices":[{"index":0,"delta":{"content":"partial"},"finish_reason":null}]}\n\n',
      );
    });
    await expect(
      pending.provider.complete({ ...pending.call, signal: controller.signal }, () => {
        controller.abort();
        return Promise.resolve();
      }),
    ).rejects.toMatchObject({ code: 'AI_TIMEOUT' });
  });
  it('sends a bounded non-streaming Chat Completions request and parses actual usage', async () => {
    let path = '',
      body = '';
    const { provider, call } = await local((req, res) => {
      path = req.url ?? '';
      req.setEncoding('utf8');
      req.on('data', (chunk: unknown) => {
        if (typeof chunk === 'string') body += chunk;
      });
      req.on('end', () => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 },
          }),
        );
      });
    });
    const result = await provider.complete(call);
    expect(path).toBe('/v1/chat/completions');
    expect(JSON.parse(body)).toMatchObject({
      model: 'fixture-model',
      stream: false,
      max_tokens: 32,
      temperature: 0.2,
    });
    expect(result).toMatchObject({
      content: '{"ok":true}',
      usage: { promptTokens: 4, completionTokens: 2, totalTokens: 6 },
    });
  });
  it('does not allow SDK retries on authentication failure or follow redirects', async () => {
    let requests = 0;
    const auth = await local((_req, res) => {
      requests++;
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end('{"error":{"message":"fixture error"}}');
    });
    await expect(auth.provider.complete(auth.call)).rejects.toMatchObject({
      code: 'AI_PROVIDER_AUTH_FAILED',
      retryable: false,
      httpStatus: 401,
    });
    expect(requests).toBe(1);
    const redirect = await local((_req, res) => {
      res.writeHead(302, { location: 'http://127.0.0.1:1/forbidden' });
      res.end();
    });
    await expect(redirect.provider.complete(redirect.call)).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
    });
  });
  it('preserves actual usage for truncated/empty content so failed outputs are still charged accurately', async () => {
    const { provider, call } = await local((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [{ message: { content: '{"incomplete":' }, finish_reason: 'length' }],
          usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 },
        }),
      );
    });
    expect(await provider.complete(call)).toMatchObject({
      content: '',
      usage: { totalTokens: 20 },
    });
  });
  it('rejects overlarge provider responses without SDK retries', async () => {
    const { provider, call } = await local((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('x'.repeat(2 * 1024 * 1024 + 1));
    });
    await expect(provider.complete(call)).rejects.toMatchObject({
      code: 'AI_RESPONSE_TOO_LARGE',
      retryable: false,
    });
  });
});
